import type { CapacitySummaryDto, OwnerInsightsDto, OwnerOverviewDto } from '@barbercue/shared';
import {
  attentionItems, capacityTone, chairSplit, changeLabel, elapsedSeries, hourSpan, liveCounts, niceMax, periodRange, pointLabel, rangeLabel, shopStatus, smoothLine, staffSplit, suggestionText, targetProgress, topPerformer, versusLabel,
} from '../owner-dashboard';

const say = (en: string) => en;
const capacity = (over: Partial<CapacitySummaryDto> = {}): CapacitySummaryDto => ({
  chairs: { active: 9, busy: 4, available: 5, maintenance: 0, inactive: 1 },
  staff: { active: 10, busy: 2, available: 8, offDuty: 0 },
  currentServices: 2, waitingCustomers: 3, queueSize: 6, averageEstimatedWaitMinutes: 12, todaysBookings: 0, upcomingBookings: 0, ...over,
});
const queue = (over = {}) => ({ queueSummary: { waiting: 2, called: 1, assigned: 2, inService: 4, completedToday: 9, cancelledToday: 0, expiredToday: 0, noShowToday: 0, ...over } }) as unknown as OwnerOverviewDto;

describe('daily target', () => {
  it('never shows 100% before the target is reached, and caps the bar after it', () => {
    expect(targetProgress(19_999, 20_000)).toEqual({ percent: 99, fill: 0.99995 });
    expect(targetProgress(20_000, 20_000)).toEqual({ percent: 100, fill: 1 });
    expect(targetProgress(25_000, 20_000)).toEqual({ percent: 125, fill: 1 });
  });
  it('is absent without a target and starts at zero when refunds outweigh payments', () => {
    expect(targetProgress(500, null)).toBeNull();
    expect(targetProgress(500, undefined)).toBeNull();
    expect(targetProgress(-300, 1000)).toEqual({ percent: 0, fill: 0 });
  });
});

describe('live salon', () => {
  it('puts every person in exactly one of waiting, assigned and in service', () => {
    expect(liveCounts(queue(), capacity())).toEqual({ waiting: 3, assigned: 2, inService: 4 });
  });
  it('falls back to the capacity numbers and does not invent an assigned count', () => {
    expect(liveCounts(null, capacity())).toEqual({ waiting: 3, assigned: null, inService: 2 });
    expect(liveCounts(null, null)).toBeNull();
  });
});

describe('capacity', () => {
  it('keeps chairs and staff separate', () => {
    expect(chairSplit(capacity())).toEqual({ total: 9, available: 5, busy: 4 });
    expect(staffSplit(capacity())).toEqual({ total: 10, available: 8, busy: 2 });
    expect(staffSplit(null)).toBeNull();
  });
  it('is green with places free, amber when nearly full and red when full', () => {
    const at = (available: number) => capacityTone({ total: 10, available, busy: 10 - available });
    expect([at(3), at(2), at(0)]).toEqual(['good', 'warning', 'critical']);
  });
});

it('lists only the alerts that apply', () => {
  const overview = (unpaidInvoiceCount: number, lowStockCount?: number) => ({ revenue: { unpaidInvoiceCount }, lowStockCount }) as unknown as OwnerOverviewDto;
  expect(attentionItems(overview(0, 0), null)).toEqual([]);
  expect(attentionItems(overview(1, 2), 'pending')).toEqual(['unpaid', 'location', 'stock']);
  expect(attentionItems(overview(0, undefined), 'missing')).toEqual(['location']);
  expect(attentionItems(null, null)).toEqual([]);
});

describe('periods', () => {
  // 20:00 UTC on the 23rd is already the 24th in India.
  const now = new Date('2026-12-23T20:00:00Z');
  it('uses the shop calendar, not the phone calendar', () => {
    expect(periodRange('daily', 'Asia/Kolkata', null, now)).toEqual({ from: '2026-12-24', to: '2026-12-24' });
    expect(periodRange('weekly', 'Asia/Kolkata', null, now)).toEqual({ from: '2026-12-18', to: '2026-12-24' });
    expect(periodRange('monthly', 'Asia/Kolkata', null, now)).toEqual({ from: '2026-11-25', to: '2026-12-24' });
    expect(periodRange('custom', 'Asia/Kolkata', { from: '2026-10-01', to: '2026-10-09' }, now)).toEqual({ from: '2026-10-01', to: '2026-10-09' });
  });
  it('names ranges and hours', () => {
    expect(rangeLabel('2026-12-24', '2026-12-24', 'en-IN')).toBe('24 Dec');
    expect(rangeLabel('2026-12-28', '2027-01-03', 'en-IN')).toBe('28 Dec 2026 – 3 Jan 2027');
    expect([hourSpan(0), hourSpan(11), hourSpan(18), hourSpan(23)]).toEqual(['12–1 am', '11 am–12 pm', '6–7 pm', '11 pm–12 am']);
    expect(pointLabel('2026-12-24T09', 'hour', 'en-IN')).toBe('9 am');
  });
  it('says what the change is measured against', () => {
    const day = { from: '2026-12-24', to: '2026-12-24', previousFrom: '2026-12-23', previousTo: '2026-12-23', previousCutAtSameTime: true };
    expect(versusLabel(day, say)).toBe('vs yesterday by this time');
    expect(versusLabel({ ...day, from: '2026-12-18' }, say)).toBe('vs prior period');
    expect([changeLabel(12), changeLabel(-4), changeLabel(0), changeLabel(null)]).toEqual(['+12%', '−4%', '0%', null]);
  });
});

it('leaves the hours that have not come yet off today’s chart, but keeps a finished day whole', () => {
  const series = Array.from({ length: 24 }, (_, h) => ({ key: `2026-12-24T${String(h).padStart(2, '0')}`, recordedRevenue: 0, customersServed: 0, cancelled: 0, noShow: 0 }));
  const today = { series, unit: 'hour' as const, to: '2026-12-24', timeZone: 'Asia/Kolkata', generatedAt: '2026-12-24T05:00:00Z' };
  expect(elapsedSeries(today)).toHaveLength(11);
  expect(elapsedSeries({ ...today, generatedAt: '2026-12-25T05:00:00Z' })).toHaveLength(24);
});

it('rounds the chart axis up to a plain number', () => {
  expect([0, 7, 120, 2300, 5000, 9100].map(niceMax)).toEqual([1, 10, 200, 2500, 5000, 10_000]);
});

it('draws a smooth line that passes through every real value and never beyond them', () => {
  const values = [0, 0, 900, 200, 200, 1500];
  const line = smoothLine(values, 6);
  values.forEach((v, i) => expect(line[i * 6]).toEqual({ at: i, y: v }));
  line.forEach(({ at, y }) => {
    const [a, b] = [values[Math.floor(at)], values[Math.ceil(at)]];
    expect(y).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-9);
    expect(y).toBeLessThanOrEqual(Math.max(a, b) + 1e-9);
  });
  expect(smoothLine([5, 7], 6)).toEqual([{ at: 0, y: 5 }, { at: 1, y: 7 }]);
});

describe('suggestions', () => {
  it('always repeats the numbers behind the advice', () => {
    expect(suggestionText({ code: 'OUTSTANDING_PAYMENTS', action: 'INVOICES', facts: { count: 1, amount: 150 } }, 'INR', say)?.reason).toBe('₹150 is still due on 1 invoice.');
    expect(suggestionText({ code: 'PEAK_HOUR', action: 'TEAM', facts: { hour: 18, visits: 42, percent: 21 } }, 'INR', say)).toMatchObject({
      title: 'Keep more staff free at 6–7 pm', reason: 'It is your busiest hour: 42 visits, 21% of all visits in this period.', action: 'TEAM',
    });
  });
  it('leaves out a suggestion this app has no words for', () => {
    expect(suggestionText({ code: 'SOMETHING_NEW' as never, action: 'ANALYTICS', facts: {} }, 'INR', say)).toBeNull();
  });
});

it('names a top performer only when somebody did something, never the unlinked row', () => {
  const row = (staffId: string | null, recordedRevenue: number, servicesInPeriod: number) => ({ staffId, recordedRevenue, servicesInPeriod }) as OwnerInsightsDto['staff'][number];
  expect(topPerformer([row(null, 900, 4), row('a', 100, 1)])?.staffId).toBe('a');
  expect(topPerformer([row('a', 0, 0), row('b', 0, 0)])).toBeNull();
  expect(topPerformer([])).toBeNull();
});

it('does not call a shop open outside its opening hours', () => {
  expect(shopStatus({ status: 'ACTIVE' }, true)).toBe('open');
  expect(shopStatus({ status: 'ACTIVE' }, null)).toBe('open');
  expect(shopStatus({ status: 'ACTIVE' }, false)).toBe('outsideHours');
  expect(shopStatus({ status: 'ACTIVE', isClosedForToday: true }, true)).toBe('closedToday');
  expect(shopStatus({ status: 'SUSPENDED' }, true)).toBe('closed');
});
