import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BookingErrorCode,
  BookingSource,
  BookingStatus,
  InvoiceStatus,
  QueueEntryStatus,
  ServiceSessionStatus,
  decimalStringToPaise,
  paiseToRupees,
  type OwnerInsightsDto,
  type OwnerInsightsQuery,
  type OwnerInsightsStaffDto,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { resolveEffectiveBookingServices } from '../bookings/effective-booking-services';
import {
  addZonedCalendarDays,
  resolveSalonTimeZone,
  utcToZonedDateStr,
  zonedDateToDayOfWeek,
  zonedHourOf,
} from '../common/timezone/timezone';
import { CancellationAnalyticsService } from './cancellation-analytics.service';
import { OwnerOverviewService } from './owner-overview.service';
import { RevenueReportService } from './revenue-report.service';
import { daysBetween, localDayWindow, localRange, todayLocal } from './local-time';
import {
  bucketKey,
  bucketKeys,
  classifyCustomers,
  compare,
  percentOf,
  previousPeriod,
  recommend,
  serviceCount,
  topServices,
  unitFor,
  weekdayOccurrences,
  type VisitFact,
} from './owner-insights.calc';

const TOP_SERVICES = 8;
const MAX_VISITS = 25_000;

type Window = { start: Date; end: Date };
const within = (date: Date, window: Window) =>
  date >= window.start && date < window.end;

/**
 * Read model of the mobile dashboard's Insights tab. One completed visit is one fact here: a
 * completed booking, or a completed Live Queue entry that has no booking. A checked-in appointment
 * has both rows, so it is read through its booking only and can never be counted twice.
 *  - customers served = visits; services completed = the services of those visits (multi-service
 *    bookings and extras added at the chair included), so the two numbers differ on purpose;
 *  - money is only what the shop recorded (payments minus refunds); listed prices are returned
 *    separately as an estimate;
 *  - days are the shop's own calendar, and an unfinished period is compared with the same elapsed
 *    part of the previous one.
 */
@Injectable()
export class OwnerInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
    private readonly cancellations: CancellationAnalyticsService,
    private readonly overview: OwnerOverviewService,
    private readonly revenueReports: RevenueReportService,
  ) {}

  async getInsights(
    userId: string,
    salonId: string,
    query: OwnerInsightsQuery,
  ): Promise<OwnerInsightsDto> {
    await this.salonAccess.assertOwnerOrAdminAccess(userId, salonId);
    const salon = await this.loadSalon(salonId);
    const { timeZone } = salon;
    const now = new Date();
    const today = todayLocal(timeZone, now);
    const period = previousPeriod(query.from, query.to);
    const current = this.require(
      localRange(period.from, addZonedCalendarDays(period.to, 1), timeZone),
    );
    const previousFull = this.require(
      localRange(period.previousFrom, period.from, timeZone),
    );
    const unfinished = now >= current.start && now < current.end;
    const previous: Window = unfinished
      ? {
          start: previousFull.start,
          end: new Date(
            Math.min(
              previousFull.end.getTime(),
              previousFull.start.getTime() +
                (now.getTime() - current.start.getTime()),
            ),
          ),
        }
      : previousFull;
    const todayWindow = this.require(localDayWindow(today, timeZone));
    const both: Window = { start: previousFull.start, end: current.end };
    const todayIncluded =
      todayWindow.start >= both.start && todayWindow.end <= both.end;

    const [
      visits,
      visitsToday,
      payments,
      bills,
      cancelledRows,
      noShowRows,
      cancellation,
      revenue,
      report,
      staffRows,
      allTime,
      lowStockCount,
    ] = await Promise.all([
      this.loadVisits(salonId, both),
      todayIncluded ? null : this.loadVisits(salonId, todayWindow),
      this.prisma.invoicePayment.findMany({
        where: { salonId, recordedAt: { gte: both.start, lt: both.end } },
        select: { kind: true, amount: true, recordedAt: true },
      }),
      this.prisma.invoice.findMany({
        where: {
          salonId,
          status: InvoiceStatus.ISSUED,
          serviceDate: { gte: both.start, lt: both.end },
        },
        select: { total: true, serviceDate: true },
      }),
      this.prisma.booking.findMany({
        where: {
          salonId,
          status: BookingStatus.CANCELLED,
          cancelledAt: { gte: both.start, lt: both.end },
        },
        select: { cancelledAt: true },
      }),
      this.prisma.booking.findMany({
        where: {
          salonId,
          status: BookingStatus.NO_SHOW,
          slotStart: { gte: both.start, lt: both.end },
        },
        select: { slotStart: true },
      }),
      this.cancellations.getAnalytics(userId, salonId, {
        range: '30d',
        from: current.start.toISOString(),
        to: current.end.toISOString(),
      }),
      this.overview.getRevenue(userId, salonId),
      this.revenueReports.getReport(userId, salonId, {
        from: period.from,
        to: period.to,
        groupBy: 'month',
      }),
      this.prisma.salonStaff.findMany({
        where: { salonId },
        select: {
          id: true,
          displayName: true,
          photoUrl: true,
          accessRevokedAt: true,
        },
        orderBy: { displayName: 'asc' },
      }),
      this.servicesAllTimeByStaff(salonId),
      this.overview.lowStockCount(salonId),
    ]);

    const inPeriod = visits.filter((visit) => within(visit.at, current));
    const before = visits.filter((visit) => within(visit.at, previous));
    const seenBefore = await this.customersSeenBefore(
      salonId,
      inPeriod,
      current.start,
    );

    // ---------- money ----------
    const signed = (row: (typeof payments)[number]) =>
      (row.kind === 'REFUND' ? -1 : 1) *
      decimalStringToPaise(row.amount.toString());
    const recordedIn = (window: Window) =>
      payments.reduce(
        (sum, row) => (within(row.recordedAt, window) ? sum + signed(row) : sum),
        0,
      );
    const recorded = compare(
      paiseToRupees(recordedIn(current)),
      paiseToRupees(recordedIn(previous)),
    );
    const billsIn = (window: Window) => {
      const rows = bills.filter((bill) => within(bill.serviceDate, window));
      const paise = rows.reduce(
        (sum, bill) => sum + decimalStringToPaise(bill.total.toString()),
        0,
      );
      return {
        count: rows.length,
        total: paiseToRupees(paise),
        average: rows.length
          ? paiseToRupees(Math.round(paise / rows.length))
          : null,
      };
    };
    const bill = billsIn(current);
    const previousBill = billsIn(previous);

    // ---------- trend ----------
    const unit = unitFor(period.from, period.to);
    const points = new Map(
      bucketKeys(period.from, period.to, unit).map((key) => [
        key,
        { paise: 0, customersServed: 0, cancelled: 0, noShow: 0 },
      ]),
    );
    const pointAt = (date: Date) =>
      points.get(
        bucketKey(
          utcToZonedDateStr(date, timeZone),
          zonedHourOf(date, timeZone),
          unit,
          period.from,
        ),
      );
    for (const row of payments)
      if (within(row.recordedAt, current)) {
        const point = pointAt(row.recordedAt);
        if (point) point.paise += signed(row);
      }
    for (const visit of inPeriod) {
      const point = pointAt(visit.at);
      if (point) point.customersServed += 1;
    }
    const cancelledIn = (window: Window) =>
      cancelledRows.filter(
        (row) => row.cancelledAt && within(row.cancelledAt, window),
      );
    const noShowsIn = (window: Window) =>
      noShowRows.filter((row) => within(row.slotStart, window));
    for (const row of cancelledIn(current)) {
      const point = pointAt(row.cancelledAt!);
      if (point) point.cancelled += 1;
    }
    for (const row of noShowsIn(current)) {
      const point = pointAt(row.slotStart);
      if (point) point.noShow += 1;
    }

    // ---------- customers, services, hours ----------
    const customers = classifyCustomers(inPeriod, seenBefore);
    const served = compare(inPeriod.length, before.length);
    const byHour = new Map<number, number>();
    const byWeekday = new Map<number, number>();
    for (const visit of inPeriod) {
      const hour = zonedHourOf(visit.arrivedAt, timeZone);
      byHour.set(hour, (byHour.get(hour) ?? 0) + 1);
      const day = zonedDateToDayOfWeek(utcToZonedDateStr(visit.at, timeZone));
      byWeekday.set(day, (byWeekday.get(day) ?? 0) + 1);
    }
    const hours = [...byHour]
      .sort((a, b) => a[0] - b[0])
      .map(([hour, count]) => ({ hour, visits: count }));
    const weekdays = [...byWeekday]
      .sort((a, b) => a[0] - b[0])
      .map(([dayOfWeek, count]) => ({ dayOfWeek, visits: count }));
    const noShow = compare(
      noShowsIn(current).length,
      noShowsIn(previous).length,
    );
    const completedBookings = inPeriod.filter(
      (visit) => visit.channel === 'BOOKING',
    ).length;
    const noShowRatePercent = percentOf(
      noShow.current,
      noShow.current + completedBookings,
    );
    const cancelled = compare(
      cancelledIn(current).length,
      cancelledIn(previous).length,
    );

    const days = daysBetween(period.from, period.to) + 1;
    const lastElapsed = period.to < today ? period.to : today;
    return {
      salonId,
      currency: report.currency ?? salon.currency,
      timeZone,
      from: period.from,
      to: period.to,
      generatedAt: now.toISOString(),
      previousFrom: period.previousFrom,
      previousTo: period.previousTo,
      previousCutAtSameTime: unfinished,
      unit,
      series: [...points].map(([key, point]) => ({
        key,
        recordedRevenue: paiseToRupees(point.paise),
        customersServed: point.customersServed,
        cancelled: point.cancelled,
        noShow: point.noShow,
      })),
      revenue: {
        hasRecordedPayments: revenue.hasRecordedPayments,
        recorded,
        averageBill: bill.average,
        previousAverageBill: previousBill.average,
        averageBillChangePercent:
          bill.average !== null && previousBill.average !== null
            ? compare(bill.average, previousBill.average).changePercent
            : null,
        billCount: bill.count,
        invoicedAmount: bill.total,
        outstandingCount: revenue.unpaidInvoiceCount,
        outstandingAmount: revenue.unpaidInvoiceTotal,
        estimatedServiceValue: paiseToRupees(
          inPeriod.reduce(
            (sum, visit) =>
              sum + visit.services.reduce((s, item) => s + item.pricePaise, 0),
            0,
          ),
        ),
      },
      customers: { served, ...customers },
      services: {
        completed: compare(serviceCount(inPeriod), serviceCount(before)),
        liveQueue: serviceCount(
          inPeriod.filter((visit) => visit.channel === 'LIVE_QUEUE'),
        ),
        bookings: serviceCount(
          inPeriod.filter((visit) => visit.channel === 'BOOKING'),
        ),
        top: topServices(inPeriod, TOP_SERVICES),
      },
      staff: this.staffRows({
        staff: staffRows,
        visits: inPeriod,
        today: (visitsToday ?? visits).filter((visit) =>
          within(visit.at, todayWindow),
        ),
        allTime,
        revenue: report.byStaff,
      }),
      cancellations: {
        cancelled,
        noShow,
        cancellationRatePercent: cancellation.cancellationRatePercent,
        noShowRatePercent,
        byActor: cancellation.byActor,
        liveQueue: cancellation.liveQueue,
      },
      byHour: hours,
      byWeekday: weekdays,
      recommendations: recommend({
        days,
        unbilledVisits: inPeriod.filter((visit) => !visit.billed).length,
        outstandingCount: revenue.unpaidInvoiceCount,
        outstandingAmount: revenue.unpaidInvoiceTotal,
        lowStockCount,
        noShows: noShow.current,
        noShowRatePercent,
        cancelled: cancelled.current,
        cancellationRatePercent: cancellation.cancellationRatePercent,
        revenue: recorded,
        visits: served,
        averageBill: bill.average,
        previousAverageBill: previousBill.average,
        byHour: hours,
        byWeekday: weekdays,
        weekdayOccurrences: weekdayOccurrences(period.from, lastElapsed),
        newCustomers: customers.newCustomers,
        returningCustomers: customers.returningCustomers,
        returningPercent: customers.returningPercent,
      }),
    };
  }

  private staffRows(input: {
    staff: {
      id: string;
      displayName: string;
      photoUrl: string | null;
      accessRevokedAt: Date | null;
    }[];
    visits: VisitFact[];
    today: VisitFact[];
    allTime: Map<string, number>;
    revenue: { staffId: string | null; netRecordedCollections: number }[];
  }): OwnerInsightsStaffDto[] {
    // The report returns money in rupees with paise precision; add in paise so nothing drifts.
    const money = new Map<string | null, number>();
    for (const row of input.revenue)
      money.set(
        row.staffId,
        (money.get(row.staffId) ?? 0) +
          Math.round(row.netRecordedCollections * 100),
      );
    const rowFor = (
      staffId: string | null,
      profile: { displayName: string | null; photoUrl: string | null },
      current: boolean,
    ): OwnerInsightsStaffDto => {
      const mine = input.visits.filter((visit) => visit.staffId === staffId);
      return {
        staffId,
        displayName: profile.displayName,
        photoUrl: profile.photoUrl,
        current,
        servicesToday: serviceCount(
          input.today.filter((visit) => visit.staffId === staffId),
        ),
        servicesInPeriod: serviceCount(mine),
        customersInPeriod: mine.length,
        servicesAllTime: staffId ? (input.allTime.get(staffId) ?? 0) : 0,
        recordedRevenue: paiseToRupees(money.get(staffId) ?? 0),
      };
    };
    const rows = input.staff.map((member) =>
      rowFor(member.id, member, member.accessRevokedAt === null),
    );
    const unlinked = rowFor(null, { displayName: null, photoUrl: null }, false);
    const active = (row: OwnerInsightsStaffDto) =>
      row.servicesInPeriod > 0 ||
      row.servicesToday > 0 ||
      row.recordedRevenue !== 0;
    return [
      ...rows
        .filter((row) => row.current || active(row))
        .sort(
          (a, b) =>
            b.recordedRevenue - a.recordedRevenue ||
            b.servicesInPeriod - a.servicesInPeriod ||
            (a.displayName ?? '').localeCompare(b.displayName ?? ''),
        ),
      ...(active(unlinked) ? [unlinked] : []),
    ];
  }

  private async loadVisits(
    salonId: string,
    window: Window,
  ): Promise<VisitFact[]> {
    const inWindow = { gte: window.start, lt: window.end };
    const completedSession = {
      where: { status: ServiceSessionStatus.COMPLETED },
      orderBy: { endedAt: 'desc' as const },
      take: 1,
      select: {
        endedAt: true,
        staffId: true,
        service: { select: { id: true, name: true, price: true } },
      },
    };
    const addOns = { select: { serviceId: true, name: true, price: true } };
    const [bookings, entries] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          salonId,
          status: BookingStatus.COMPLETED,
          OR: [
            { slotStart: inWindow },
            { queueEntries: { some: { serviceCompletedAt: inWindow } } },
            {
              queueEntries: {
                some: {
                  serviceSessions: {
                    some: {
                      status: ServiceSessionStatus.COMPLETED,
                      endedAt: inWindow,
                    },
                  },
                },
              },
            },
          ],
        },
        select: {
          id: true,
          customerId: true,
          slotStart: true,
          source: true,
          attributionCampaignId: true,
          serviceId: true,
          service: {
            select: { name: true, durationMinutes: true, price: true },
          },
          services: {
            orderBy: { sortOrder: 'asc' },
            select: {
              serviceId: true,
              serviceName: true,
              durationMinutes: true,
              price: true,
            },
          },
          invoices: {
            where: { status: InvoiceStatus.ISSUED },
            take: 1,
            select: { id: true },
          },
          queueEntries: {
            where: { status: QueueEntryStatus.COMPLETED },
            take: 1,
            select: {
              id: true,
              serviceCompletedAt: true,
              addOns,
              serviceSessions: completedSession,
            },
          },
        },
        take: MAX_VISITS + 1,
      }),
      this.prisma.queueEntry.findMany({
        where: {
          salonId,
          bookingId: null,
          status: QueueEntryStatus.COMPLETED,
          OR: [
            { serviceCompletedAt: inWindow },
            {
              serviceCompletedAt: null,
              serviceSessions: {
                some: {
                  status: ServiceSessionStatus.COMPLETED,
                  endedAt: inWindow,
                },
              },
            },
          ],
        },
        select: {
          id: true,
          customerId: true,
          createdByUserId: true,
          joinedAt: true,
          serviceCompletedAt: true,
          service: { select: { id: true, name: true, price: true } },
          addOns,
          serviceSessions: completedSession,
        },
        take: MAX_VISITS + 1,
      }),
    ]);
    if (bookings.length > MAX_VISITS || entries.length > MAX_VISITS)
      throw new AppException(
        BookingErrorCode.INVALID_FILTER,
        'This period has too many visits to add up at once. Choose fewer days.',
        HttpStatus.PAYLOAD_TOO_LARGE,
      );

    const entryIds = [
      ...entries.map((entry) => entry.id),
      ...bookings.flatMap((booking) => booking.queueEntries.map((e) => e.id)),
    ];
    const billedEntries = new Set(
      entryIds.length
        ? (
            await this.prisma.invoice.findMany({
              where: {
                salonId,
                status: InvoiceStatus.ISSUED,
                queueEntryId: { in: entryIds },
              },
              select: { queueEntryId: true },
            })
          ).map((invoice) => invoice.queueEntryId)
        : [],
    );
    const item = (id: string | null, name: string, price: Prisma.Decimal) => ({
      id,
      name,
      pricePaise: decimalStringToPaise(price.toString()),
    });

    const facts: VisitFact[] = [];
    for (const booking of bookings) {
      const entry = booking.queueEntries[0];
      const session = entry?.serviceSessions[0];
      facts.push({
        id: booking.id,
        channel: 'BOOKING',
        customerId: booking.customerId,
        at: entry?.serviceCompletedAt ?? session?.endedAt ?? booking.slotStart,
        arrivedAt: booking.slotStart,
        staffId: session?.staffId ?? null,
        viaFastQue:
          booking.source === BookingSource.APP ||
          booking.source === BookingSource.WEB ||
          booking.attributionCampaignId !== null,
        billed:
          booking.invoices.length > 0 ||
          Boolean(entry && billedEntries.has(entry.id)),
        services: [
          ...resolveEffectiveBookingServices(booking).map((service) =>
            item(service.serviceId, service.serviceName, service.price),
          ),
          ...(entry?.addOns ?? []).map((addOn) =>
            item(addOn.serviceId, addOn.name, addOn.price),
          ),
        ],
      });
    }
    for (const entry of entries) {
      const session = entry.serviceSessions[0];
      const at = entry.serviceCompletedAt ?? session?.endedAt;
      if (!at) continue;
      const service = session?.service ?? entry.service;
      facts.push({
        id: entry.id,
        channel: 'LIVE_QUEUE',
        customerId: entry.customerId,
        at,
        arrivedAt: entry.joinedAt,
        staffId: session?.staffId ?? null,
        // An account that joined the queue by itself; the shop's own walk-in form sets createdByUserId.
        viaFastQue: entry.customerId !== null && entry.createdByUserId === null,
        billed: billedEntries.has(entry.id),
        services: [
          ...(service ? [item(service.id, service.name, service.price)] : []),
          ...entry.addOns.map((addOn) =>
            item(addOn.serviceId, addOn.name, addOn.price),
          ),
        ],
      });
    }
    // A slot can lie in the window while its service finished outside it: one date decides.
    return facts.filter((fact) => within(fact.at, window));
  }

  /** Which of these accounts already had a completed visit here before the period began. */
  private async customersSeenBefore(
    salonId: string,
    visits: VisitFact[],
    start: Date,
  ): Promise<Set<string>> {
    const ids = [
      ...new Set(
        visits
          .map((visit) => visit.customerId)
          .filter((id): id is string => id !== null),
      ),
    ];
    if (!ids.length) return new Set();
    const [bookings, entries] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          salonId,
          customerId: { in: ids },
          status: BookingStatus.COMPLETED,
          slotStart: { lt: start },
          queueEntries: { none: { serviceCompletedAt: { gte: start } } },
        },
        distinct: ['customerId'],
        select: { customerId: true },
      }),
      this.prisma.queueEntry.findMany({
        where: {
          salonId,
          customerId: { in: ids },
          bookingId: null,
          status: QueueEntryStatus.COMPLETED,
          serviceCompletedAt: { lt: start },
        },
        distinct: ['customerId'],
        select: { customerId: true },
      }),
    ]);
    return new Set(
      [...bookings, ...entries]
        .map((row) => row.customerId)
        .filter((id): id is string => id !== null),
    );
  }

  /** Same rule as the visit facts: the last completed session of a completed visit, plus its services. */
  private async servicesAllTimeByStaff(
    salonId: string,
  ): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<
      { staffId: string; services: number }[]
    >`
      SELECT s."staffId",
             SUM(GREATEST(1, COALESCE(b.cnt, 0)) + COALESCE(a.cnt, 0))::int AS services
        FROM (
          SELECT DISTINCT ON (ss."queueEntryId") ss."queueEntryId", ss."staffId"
            FROM "service_sessions" ss
            JOIN "queue_entries" q ON q."id" = ss."queueEntryId"
           WHERE q."salonId" = ${salonId} AND q."status" = 'COMPLETED' AND ss."status" = 'COMPLETED'
           ORDER BY ss."queueEntryId", ss."endedAt" DESC
        ) s
        JOIN "queue_entries" e ON e."id" = s."queueEntryId"
        LEFT JOIN "bookings" bk ON bk."id" = e."bookingId"
        LEFT JOIN LATERAL (SELECT COUNT(*) AS cnt FROM "booking_services" x WHERE x."bookingId" = e."bookingId") b ON TRUE
        LEFT JOIN LATERAL (SELECT COUNT(*) AS cnt FROM "queue_entry_add_ons" y WHERE y."queueEntryId" = e."id") a ON TRUE
       WHERE bk."id" IS NULL OR bk."status" = 'COMPLETED'
       GROUP BY 1`;
    return new Map(rows.map((row) => [row.staffId, row.services]));
  }

  private async loadSalon(salonId: string) {
    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: {
        currency: true,
        timezone: true,
        city: { select: { countryCode: true } },
      },
    });
    if (!salon)
      throw new AppException(
        BookingErrorCode.SALON_NOT_FOUND,
        'Shop not found.',
        HttpStatus.NOT_FOUND,
      );
    const timeZone = resolveSalonTimeZone({
      timezone: salon.timezone,
      countryCode: salon.city.countryCode,
    });
    return {
      currency:
        salon.currency ?? (salon.city.countryCode === 'IN' ? 'INR' : null),
      timeZone: this.require(timeZone),
    };
  }

  private require<T>(value: T | null): T {
    if (!value)
      throw new AppException(
        BookingErrorCode.SALON_TIMEZONE_REQUIRED,
        'Set your shop’s timezone before viewing insights.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    return value;
  }
}
