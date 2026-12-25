import type {
  OwnerInsightsServiceDto,
  OwnerInsightsUnit,
  OwnerRecommendationDto,
  PeriodComparisonDto,
} from '@barbercue/shared';
import {
  addZonedCalendarDays,
  zonedDateToDayOfWeek,
} from '../common/timezone/timezone';
import {
  addMonths,
  daysBetween,
  firstOfMonth,
  mondayOf,
  percentChange,
} from './local-time';

/** Pure arithmetic behind the Insights tab: no database, no clock, so every rule is unit-tested. */

export type VisitFact = {
  /** Booking id or queue entry id. */
  id: string;
  channel: 'BOOKING' | 'LIVE_QUEUE';
  customerId: string | null;
  /** When the visit was completed. */
  at: Date;
  /** Appointment time, or the moment the customer joined the queue. */
  arrivedAt: Date;
  staffId: string | null;
  viaFastQue: boolean;
  billed: boolean;
  services: { id: string | null; name: string; pricePaise: number }[];
};

export type InsightsWindow = {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
};

/** The same number of whole days immediately before [from, to]. */
export function previousPeriod(from: string, to: string): InsightsWindow {
  const days = daysBetween(from, to) + 1;
  return {
    from,
    to,
    previousFrom: addZonedCalendarDays(from, -days),
    previousTo: addZonedCalendarDays(from, -1),
  };
}

export function unitFor(from: string, to: string): OwnerInsightsUnit {
  const days = daysBetween(from, to) + 1;
  if (days <= 1) return 'hour';
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}

/** The bucket a shop-local date/hour belongs to. The first week or month starts at `from`, not before it. */
export function bucketKey(
  date: string,
  hour: number,
  unit: OwnerInsightsUnit,
  from: string,
): string {
  if (unit === 'hour') return `${date}T${String(hour).padStart(2, '0')}`;
  if (unit === 'day') return date;
  const start = unit === 'week' ? mondayOf(date) : firstOfMonth(date);
  return start < from ? from : start;
}

/** Every bucket from `from` to `to`, so empty hours and days are drawn as zero rather than skipped. */
export function bucketKeys(
  from: string,
  to: string,
  unit: OwnerInsightsUnit,
): string[] {
  if (unit === 'hour')
    return Array.from({ length: 24 }, (_, hour) =>
      bucketKey(from, hour, 'hour', from),
    );
  const keys: string[] = [];
  let cursor =
    unit === 'day'
      ? from
      : unit === 'week'
        ? mondayOf(from)
        : firstOfMonth(from);
  while (cursor <= to) {
    keys.push(cursor < from ? from : cursor);
    cursor =
      unit === 'month'
        ? addMonths(cursor, 1)
        : addZonedCalendarDays(cursor, unit === 'week' ? 7 : 1);
  }
  return keys;
}

export function compare(
  current: number,
  previous: number,
): PeriodComparisonDto {
  return { current, previous, changePercent: percentChange(current, previous) };
}

export function percentOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

export function serviceCount(visits: VisitFact[]): number {
  return visits.reduce((sum, visit) => sum + visit.services.length, 0);
}

export function topServices(
  visits: VisitFact[],
  limit: number,
): OwnerInsightsServiceDto[] {
  const total = serviceCount(visits);
  const byKey = new Map<string, OwnerInsightsServiceDto>();
  for (const visit of visits)
    for (const service of visit.services) {
      const key = service.id ?? `name:${service.name.toLowerCase()}`;
      const row = byKey.get(key) ?? {
        serviceId: service.id,
        name: service.name,
        completedCount: 0,
        sharePercent: 0,
      };
      row.completedCount += 1;
      byKey.set(key, row);
    }
  return [...byKey.values()]
    .sort(
      (a, b) =>
        b.completedCount - a.completedCount || a.name.localeCompare(b.name),
    )
    .slice(0, limit)
    .map((row) => ({
      ...row,
      sharePercent: percentOf(row.completedCount, total) ?? 0,
    }));
}

/**
 * New and returning never overlap: a FastQue account seen here before the period is returning, any
 * other account is new (even if it came twice inside the period). Visits without an account are
 * counted apart, because nothing proves who they were.
 */
export function classifyCustomers(
  visits: VisitFact[],
  seenBefore: ReadonlySet<string>,
) {
  const firstVisit = new Map<string, VisitFact>();
  let guestVisits = 0;
  for (const visit of visits) {
    if (!visit.customerId) {
      guestVisits += 1;
      continue;
    }
    const known = firstVisit.get(visit.customerId);
    if (!known || visit.at < known.at) firstVisit.set(visit.customerId, visit);
  }
  let newCustomers = 0;
  let returningCustomers = 0;
  let acquiredThroughFastQue = 0;
  for (const [customerId, first] of firstVisit) {
    if (seenBefore.has(customerId)) {
      returningCustomers += 1;
      continue;
    }
    newCustomers += 1;
    if (first.viaFastQue) acquiredThroughFastQue += 1;
  }
  return {
    newCustomers,
    returningCustomers,
    returningPercent: percentOf(
      returningCustomers,
      newCustomers + returningCustomers,
    ),
    guestVisits,
    acquiredThroughFastQue,
  };
}

export type RecommendationFacts = {
  days: number;
  unbilledVisits: number;
  outstandingCount: number;
  outstandingAmount: number;
  lowStockCount: number;
  noShows: number;
  noShowRatePercent: number | null;
  cancelled: number;
  cancellationRatePercent: number | null;
  revenue: PeriodComparisonDto;
  visits: PeriodComparisonDto;
  averageBill: number | null;
  previousAverageBill: number | null;
  byHour: { hour: number; visits: number }[];
  byWeekday: { dayOfWeek: number; visits: number }[];
  weekdayOccurrences: number[];
  newCustomers: number;
  returningCustomers: number;
  returningPercent: number | null;
};

const MAX_RECOMMENDATIONS = 6;

/**
 * Fixed rules with minimum sample sizes, most urgent first. A rule that has too little data says
 * nothing: a suggestion from three visits would be a guess.
 */
export function recommend(f: RecommendationFacts): OwnerRecommendationDto[] {
  const out: OwnerRecommendationDto[] = [];
  if (f.outstandingCount > 0)
    out.push({
      code: 'OUTSTANDING_PAYMENTS',
      action: 'INVOICES',
      facts: { count: f.outstandingCount, amount: f.outstandingAmount },
    });
  if (f.unbilledVisits > 0)
    out.push({
      code: 'UNBILLED_VISITS',
      action: 'INVOICES',
      facts: { visits: f.unbilledVisits, served: f.visits.current },
    });
  if (f.lowStockCount > 0)
    out.push({
      code: 'LOW_STOCK',
      action: 'INVENTORY',
      facts: { count: f.lowStockCount },
    });
  if (f.noShows >= 3 && (f.noShowRatePercent ?? 0) >= 10)
    out.push({
      code: 'NO_SHOWS',
      action: 'BOOKINGS',
      facts: { count: f.noShows, percent: f.noShowRatePercent ?? 0 },
    });
  if (f.cancelled >= 3 && (f.cancellationRatePercent ?? 0) >= 15)
    out.push({
      code: 'CANCELLATIONS',
      action: 'CANCELLATIONS',
      facts: { count: f.cancelled, percent: f.cancellationRatePercent ?? 0 },
    });
  if (
    f.visits.previous >= 5 &&
    f.revenue.changePercent !== null &&
    f.revenue.changePercent <= -10
  )
    out.push({
      code: 'REVENUE_DOWN',
      action: 'ANALYTICS',
      facts: {
        percent: Math.abs(f.revenue.changePercent),
        current: f.revenue.current,
        previous: f.revenue.previous,
        visits: f.visits.current,
        previousVisits: f.visits.previous,
      },
    });
  const total = f.byHour.reduce((sum, row) => sum + row.visits, 0);
  const peak = [...f.byHour].sort(
    (a, b) => b.visits - a.visits || a.hour - b.hour,
  )[0];
  if (peak && total >= 20 && peak.visits / total >= 0.15)
    out.push({
      code: 'PEAK_HOUR',
      action: 'TEAM',
      facts: {
        hour: peak.hour,
        visits: peak.visits,
        percent: percentOf(peak.visits, total) ?? 0,
      },
    });
  if (f.days >= 14 && total >= 30 && f.byWeekday.length >= 4) {
    // Only days the shop had visits on: a weekly closed day is not a "quiet" day.
    const averages = f.byWeekday.map((row) => ({
      dayOfWeek: row.dayOfWeek,
      average: row.visits / Math.max(1, f.weekdayOccurrences[row.dayOfWeek]),
    }));
    const mean =
      averages.reduce((sum, row) => sum + row.average, 0) / averages.length;
    const quiet = [...averages].sort(
      (a, b) => a.average - b.average || a.dayOfWeek - b.dayOfWeek,
    )[0];
    if (quiet.average <= mean * 0.6)
      out.push({
        code: 'QUIET_WEEKDAY',
        action: 'OFFERS',
        facts: {
          dayOfWeek: quiet.dayOfWeek,
          average: Math.round(quiet.average * 10) / 10,
          usual: Math.round(mean * 10) / 10,
        },
      });
  }
  if (
    f.days >= 28 &&
    f.newCustomers + f.returningCustomers >= 10 &&
    (f.returningPercent ?? 100) < 30
  )
    out.push({
      code: 'FEW_RETURNING',
      action: 'OFFERS',
      facts: {
        percent: f.returningPercent ?? 0,
        returning: f.returningCustomers,
        customers: f.newCustomers + f.returningCustomers,
      },
    });
  return out.slice(0, MAX_RECOMMENDATIONS);
}

/** How many times each weekday (0 = Sunday) occurs in [from, to]. */
export function weekdayOccurrences(from: string, to: string): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (let day = from; day <= to; day = addZonedCalendarDays(day, 1))
    counts[zonedDateToDayOfWeek(day)] += 1;
  return counts;
}

export type TodayBooking = {
  status: string;
  slotStart: Date;
  checkedIn: boolean;
};

export function bookingsTodayFrom(rows: TodayBooking[], now: Date) {
  const result = {
    total: 0,
    upcoming: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
    noShow: 0,
  };
  for (const row of rows) {
    if (row.status === 'COMPLETED') result.completed += 1;
    else if (row.status === 'CANCELLED') result.cancelled += 1;
    else if (row.status === 'NO_SHOW') result.noShow += 1;
    else if (row.status === 'CONFIRMED' || row.status === 'PENDING_PAYMENT') {
      if (!row.checkedIn && row.slotStart >= now) result.upcoming += 1;
      else result.inProgress += 1;
    } else continue; // an expired unpaid hold never became an appointment
    result.total += 1;
  }
  return result;
}
