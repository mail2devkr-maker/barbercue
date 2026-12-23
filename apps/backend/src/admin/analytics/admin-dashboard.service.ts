import { Injectable } from '@nestjs/common';
import {
  type AdminAnalyticsRangeQuery,
  type AdminDashboardDto,
  type AdminTodayDto,
  type AdminTodayEvent,
} from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  addZonedCalendarDays,
  utcToZonedDateStr,
} from '../../common/timezone/timezone';
import { localRange } from '../../owner-ops/local-time';
import { ADMIN_SHOP_ACTIVITY_TIME_ZONE } from '../admin-shop-activity.service';
import { previousRange, ratePercent } from './executive-metrics';

const TZ = ADMIN_SHOP_ACTIVITY_TIME_ZONE;
export const DASHBOARD_TOP_SERVICES = 20;

function period(from: string, toInclusive: string): { start: Date; end: Date } {
  const range = localRange(from, addZonedCalendarDays(toInclusive, 1), TZ);
  if (!range) throw new Error('Could not resolve the IST date range');
  return range;
}

type CityRow = {
  cityId: string;
  city: string;
  salons: number;
  completed: number;
  open: number;
  cancelled: number;
  noShow: number;
};

/**
 * Home dashboard figures the executive overview does not carry. Read-only counts, no customer data.
 * Definitions match the other admin reports: appointments by appointment date, walk-ins by join date.
 */
@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard(
    query: AdminAnalyticsRangeQuery,
    now: Date = new Date(),
  ): Promise<AdminDashboardDto> {
    const prev = previousRange(query.from, query.to, addZonedCalendarDays);
    const current = period(query.from, query.to);
    const previous = period(prev.from, prev.to);

    const [cityRows, previousRate, cur, old, services] = await Promise.all([
      this.cities(current.start, current.end),
      this.completionRate(previous.start, previous.end),
      this.people(current.start, current.end),
      this.people(previous.start, previous.end),
      this.topServices(current.start, current.end),
    ]);

    const outcomes = { completed: 0, open: 0, cancelled: 0, noShow: 0 };
    for (const c of cityRows) {
      outcomes.completed += c.completed;
      outcomes.open += c.open;
      outcomes.cancelled += c.cancelled;
      outcomes.noShow += c.noShow;
    }
    const rate = (c: typeof outcomes) =>
      ratePercent(c.completed, c.completed + c.cancelled + c.noShow);

    return {
      from: query.from,
      to: query.to,
      previousFrom: prev.from,
      previousTo: prev.to,
      generatedAt: now.toISOString(),
      outcomes,
      completionRatePercent: { current: rate(outcomes), previous: previousRate },
      averageWaitMinutes: { current: cur.wait, previous: old.wait },
      uniqueCustomers: { current: cur.unique, previous: old.unique },
      newCustomers: { current: cur.fresh, previous: old.fresh },
      activatedSalons: { current: cur.activated, previous: old.activated },
      cities: cityRows.map((c) => ({
        cityId: c.cityId,
        city: c.city,
        salons: c.salons,
        bookings: c.completed + c.open + c.cancelled + c.noShow,
        completed: c.completed,
        completionRatePercent: rate(c),
      })),
      ...services,
    };
  }

  /** Counts since midnight IST. `lastAt` is when the most recent of them happened (or was marked). */
  async getToday(now: Date = new Date()): Promise<AdminTodayDto> {
    const date = utcToZonedDateStr(now, TZ);
    const { start, end } = period(date, date);
    const rows = await this.prisma.$queryRaw<
      { event: AdminTodayEvent; count: number; lastAt: Date | null }[]
    >`
      SELECT 'completed' AS event, COUNT(*)::int AS count, MAX("updatedAt") AS "lastAt" FROM "bookings"
       WHERE "status" = 'COMPLETED' AND "slotStart" >= ${start} AND "slotStart" < ${end}
      UNION ALL
      SELECT 'noShow', COUNT(*)::int, MAX("updatedAt") FROM "bookings"
       WHERE "status" = 'NO_SHOW' AND "slotStart" >= ${start} AND "slotStart" < ${end}
      UNION ALL
      SELECT 'booked', COUNT(*)::int, MAX("createdAt") FROM "bookings"
       WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
      UNION ALL
      SELECT 'cancelled', COUNT(*)::int, MAX("cancelledAt") FROM "bookings"
       WHERE "status" = 'CANCELLED' AND "cancelledAt" >= ${start} AND "cancelledAt" < ${end}
      UNION ALL
      SELECT 'walkInsServed', COUNT(*)::int, MAX("serviceCompletedAt") FROM "queue_entries"
       WHERE "source" = 'WALK_IN' AND "status" = 'COMPLETED' AND "joinedAt" >= ${start} AND "joinedAt" < ${end}
      UNION ALL
      SELECT 'newSalons', COUNT(*)::int, MAX("createdAt") FROM "salons"
       WHERE "createdAt" >= ${start} AND "createdAt" < ${end}`;
    const events = Object.fromEntries(
      rows.map((r) => [
        r.event,
        { count: r.count, lastAt: r.lastAt?.toISOString() ?? null },
      ]),
    ) as AdminTodayDto['events'];
    return { date, generatedAt: now.toISOString(), events };
  }

  /** Every city that has a salon registered by the end of the period, busiest first. */
  private cities(start: Date, end: Date): Promise<CityRow[]> {
    return this.prisma.$queryRaw<CityRow[]>`
      WITH per_salon AS (
        SELECT "salonId",
               COUNT(*) FILTER (WHERE "status" = 'COMPLETED') AS completed,
               COUNT(*) FILTER (WHERE "status" IN ('CONFIRMED', 'PENDING_PAYMENT')) AS open,
               COUNT(*) FILTER (WHERE "status" = 'CANCELLED') AS cancelled,
               COUNT(*) FILTER (WHERE "status" = 'NO_SHOW') AS "noShow"
          FROM "bookings" WHERE "slotStart" >= ${start} AND "slotStart" < ${end}
         GROUP BY "salonId"
      )
      SELECT c."id" AS "cityId", c."name" AS city, COUNT(s."id")::int AS salons,
             COALESCE(SUM(p.completed), 0)::int AS completed, COALESCE(SUM(p.open), 0)::int AS open,
             COALESCE(SUM(p.cancelled), 0)::int AS cancelled, COALESCE(SUM(p."noShow"), 0)::int AS "noShow"
        FROM "salons" s
        JOIN "cities" c ON c."id" = s."cityId"
        LEFT JOIN per_salon p ON p."salonId" = s."id"
       WHERE s."createdAt" < ${end} OR p."salonId" IS NOT NULL
       GROUP BY c."id", c."name"
       ORDER BY COALESCE(SUM(p.completed + p.open + p.cancelled + p."noShow"), 0) DESC, COUNT(s."id") DESC, c."name"`;
  }

  private async completionRate(start: Date, end: Date) {
    const [r] = await this.prisma.$queryRaw<
      { completed: number; finished: number }[]
    >`
      SELECT COUNT(*) FILTER (WHERE "status" = 'COMPLETED')::int AS completed, COUNT(*)::int AS finished
        FROM "bookings"
       WHERE "status" IN ('COMPLETED', 'CANCELLED', 'NO_SHOW')
         AND "slotStart" >= ${start} AND "slotStart" < ${end}`;
    return ratePercent(r.completed, r.finished);
  }

  private async people(start: Date, end: Date) {
    const [r] = await this.prisma.$queryRaw<
      {
        wait: number | null;
        unique: number;
        fresh: number;
        activated: number;
      }[]
    >`
      WITH visits AS (
        SELECT "salonId", "customerId" AS c, "slotStart" AS t FROM "bookings" WHERE "status" = 'COMPLETED'
        UNION ALL
        SELECT "salonId", "customerId", "joinedAt" FROM "queue_entries"
         WHERE "source" = 'WALK_IN' AND "status" = 'COMPLETED'
      )
      SELECT (SELECT ROUND((AVG(EXTRACT(EPOCH FROM ("serviceStartedAt" - "joinedAt"))) / 60)::numeric, 1)::float8
                FROM "queue_entries"
               WHERE "serviceStartedAt" IS NOT NULL AND "joinedAt" >= ${start} AND "joinedAt" < ${end}) AS wait,
             (SELECT COUNT(DISTINCT c)::int FROM visits WHERE t >= ${start} AND t < ${end}) AS "unique",
             (SELECT COUNT(*)::int FROM (SELECT MIN(t) AS first FROM visits WHERE c IS NOT NULL GROUP BY c) f
               WHERE f.first >= ${start} AND f.first < ${end}) AS fresh,
             (SELECT COUNT(*)::int FROM (SELECT MIN(t) AS first FROM visits GROUP BY "salonId") f
               WHERE f.first >= ${start} AND f.first < ${end}) AS activated`;
    return r;
  }

  /** Services actually completed, by the name the customer booked; walk-ins count when a service was chosen. */
  private async topServices(
    start: Date,
    end: Date,
  ): Promise<Pick<AdminDashboardDto, 'topServices' | 'servicesCompleted'>> {
    const rows = await this.prisma.$queryRaw<
      { name: string; completed: number; total: number }[]
    >`
      WITH done AS (
        SELECT COALESCE(bs."serviceName", sv."name") AS name
          FROM "bookings" b
          JOIN "services" sv ON sv."id" = b."serviceId"
          LEFT JOIN "booking_services" bs ON bs."bookingId" = b."id"
         WHERE b."status" = 'COMPLETED' AND b."slotStart" >= ${start} AND b."slotStart" < ${end}
        UNION ALL
        SELECT sv."name"
          FROM "queue_entries" q JOIN "services" sv ON sv."id" = q."serviceId"
         WHERE q."source" = 'WALK_IN' AND q."status" = 'COMPLETED'
           AND q."joinedAt" >= ${start} AND q."joinedAt" < ${end}
      )
      SELECT MIN(btrim(name)) AS name, COUNT(*)::int AS completed, (SUM(COUNT(*)) OVER ())::int AS total
        FROM done GROUP BY lower(btrim(name))
       ORDER BY COUNT(*) DESC, 1 LIMIT ${DASHBOARD_TOP_SERVICES}`;
    const total = rows[0]?.total ?? 0;
    return {
      servicesCompleted: total,
      topServices: rows.map((r) => ({
        name: r.name,
        completed: r.completed,
        sharePercent: ratePercent(r.completed, total) ?? 0,
      })),
    };
  }
}
