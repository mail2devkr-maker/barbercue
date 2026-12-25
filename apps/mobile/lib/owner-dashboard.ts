import {
  type CapacitySummaryDto,
  type OwnerInsightAction,
  type OwnerInsightsDto,
  type OwnerInsightsPointDto,
  type OwnerInsightsUnit,
  type OwnerOverviewDto,
  type OwnerRecommendationDto,
  type PeriodComparisonDto,
} from '@barbercue/shared';
import { presetRange, todayInZone } from './revenue-report';

/** Picks the English or the Hindi wording (see hiText for Hinglish). */
export type Say = (en: string, hi: string) => string;

export function money(value: number, currency: string | null | undefined): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency ?? 'INR', maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${currency ?? ''} ${Math.round(value)}`.trim();
  }
}

export function compactMoney(value: number, currency: string | null | undefined): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency ?? 'INR', notation: 'compact', maximumFractionDigits: 1 }).format(value);
  } catch {
    return String(Math.round(value));
  }
}

export function clockTime(iso: string, timeZone: string, locale: string): string {
  try {
    return new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone }).replace(/\b[ap]m\b/, (part) => part.toUpperCase());
  } catch {
    return '';
  }
}

/** Whole percent of the target recorded so far. Rounded down, so 100% only shows once it is reached. */
export function targetProgress(recorded: number, target: number | null | undefined): { percent: number; fill: number } | null {
  if (!target || target <= 0) return null;
  const share = Math.max(0, recorded) / target;
  return { percent: Math.floor(share * 100 + 1e-9), fill: Math.min(1, share) };
}

export type PeriodId = 'daily' | 'weekly' | 'monthly' | 'custom';

/** Daily = today, Weekly = the last 7 days, Monthly = the last 30 days, all on the shop's calendar. */
export function periodRange(period: PeriodId, timeZone: string, custom: { from: string; to: string } | null, now = new Date()): { from: string; to: string } {
  const today = todayInZone(timeZone, now);
  if (period === 'custom' && custom) return custom;
  return presetRange(period === 'weekly' ? 'last7' : period === 'monthly' ? 'last30' : 'today', today);
}

export function dayLabel(date: string, locale: string, withYear = false): string {
  return new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' as const } : {}), timeZone: 'UTC' });
}

export function rangeLabel(from: string, to: string, locale: string): string {
  if (from === to) return dayLabel(from, locale);
  const years = from.slice(0, 4) !== to.slice(0, 4);
  return `${dayLabel(from, locale, years)} – ${dayLabel(to, locale, years)}`;
}

const hour12 = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour % 24 < 12 ? 'am' : 'pm'}`;

/** 18 -> "6–7 pm" */
export function hourSpan(hour: number): string {
  const [start, startHalf] = hour12(hour).split(' ');
  const [end, endHalf] = hour12(hour + 1).split(' ');
  return startHalf === endHalf ? `${start}–${end} ${endHalf}` : `${start} ${startHalf}–${end} ${endHalf}`;
}

export function pointLabel(key: string, unit: OwnerInsightsUnit, locale: string): string {
  if (unit === 'hour') return hour12(Number(key.slice(11, 13)));
  if (unit === 'month') return new Date(`${key.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale, { month: 'short', year: '2-digit', timeZone: 'UTC' });
  return dayLabel(key, locale);
}

/** The hours of today that have not come yet are not "zero revenue": leave them off the chart. */
export function elapsedSeries(data: Pick<OwnerInsightsDto, 'series' | 'unit' | 'to' | 'timeZone' | 'generatedAt'>): OwnerInsightsPointDto[] {
  const now = new Date(data.generatedAt);
  if (data.unit !== 'hour' || data.to !== todayInZone(data.timeZone, now)) return data.series;
  const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: data.timeZone }).format(now).slice(0, 2);
  return data.series.filter((point) => point.key <= `${data.to}T${hour}`);
}

/** Largest axis value: 1, 2, 2.5 or 5 times a power of ten, at or above the highest point. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value - 1e-9) ?? 10;
  return step * power;
}

export type Trend = 'up' | 'down' | 'same' | 'none';

export function trendOf(change: number | null): Trend {
  if (change === null) return 'none';
  return change > 0 ? 'up' : change < 0 ? 'down' : 'same';
}

/** "+12%" / "-4%" / "0%"; null when there is nothing earlier to compare with. */
export function changeLabel(change: number | null): string | null {
  if (change === null) return null;
  return `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}%`;
}

export function versusLabel(data: Pick<OwnerInsightsDto, 'from' | 'to' | 'previousCutAtSameTime'>, say: Say): string {
  return data.from === data.to && data.previousCutAtSameTime ? say('vs yesterday by this time', 'कल इसी समय तक से') : say('vs prior period', 'पिछली अवधि से');
}

/** A colour between two `#rrggbb` ones. */
export function mixColor(a: string, b: string, t: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(part(a, i) + (part(b, i) - part(a, i)) * t)).join(',')})`;
}

/**
 * Points along a smooth line through the given heights (evenly spaced), `steps` per gap. Monotone cubic: the curve
 * passes through every real value and never rises above or dips below its neighbours.
 */
export function smoothLine(ys: number[], steps: number): { at: number; y: number }[] {
  const n = ys.length;
  if (n < 3 || steps < 2) return ys.map((y, i) => ({ at: i, y }));
  const d = ys.slice(1).map((y, i) => y - ys[i]);
  const m = ys.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  const out: { at: number; y: number }[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps; const t2 = t * t; const t3 = t2 * t;
      out.push({ at: i + t, y: (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * m[i + 1] });
    }
  }
  out.push({ at: n - 1, y: ys[n - 1] });
  return out;
}

// ---------- Overview ----------

export type AttentionId = 'unpaid' | 'location' | 'stock';

export function attentionItems(
  overview: Pick<OwnerOverviewDto, 'revenue' | 'lowStockCount'> | null,
  location: 'missing' | 'rejected' | 'pending' | null,
): AttentionId[] {
  const items: AttentionId[] = [];
  if (overview && overview.revenue.unpaidInvoiceCount > 0) items.push('unpaid');
  if (location) items.push('location');
  if ((overview?.lowStockCount ?? 0) > 0) items.push('stock');
  return items;
}

export interface LiveCounts { waiting: number; assigned: number | null; inService: number }

/** Every person is in exactly one of the three; "called" people have no barber yet, so they still wait. */
export function liveCounts(overview: Pick<OwnerOverviewDto, 'queueSummary'> | null, capacity: CapacitySummaryDto | null): LiveCounts | null {
  if (overview) {
    const queue = overview.queueSummary;
    return { waiting: queue.waiting + queue.called, assigned: queue.assigned ?? 0, inService: queue.inService };
  }
  if (!capacity) return null;
  return { waiting: capacity.waitingCustomers, assigned: null, inService: capacity.currentServices };
}

export interface Split { total: number; available: number; busy: number }

/**
 * Chairs and staff stay two separate numbers. "Active" staff are the ones on duty (the duty switch); busy means
 * serving, assigned to a waiting customer, or in a booked slot right now, so available + busy = total.
 */
export function chairSplit(capacity: CapacitySummaryDto | null): Split | null {
  return capacity && { total: capacity.chairs.active, available: capacity.chairs.available, busy: capacity.chairs.busy };
}

export function staffSplit(capacity: CapacitySummaryDto | null): Split | null {
  return capacity && { total: capacity.staff.active, available: capacity.staff.available, busy: capacity.staff.busy };
}

export type Tone = 'good' | 'warning' | 'critical';

/** Green while places are free, amber when nearly full, red when nothing is free. */
export function capacityTone(split: Split): Tone {
  if (split.available <= 0) return 'critical';
  return split.available / Math.max(1, split.total) <= 0.2 ? 'warning' : 'good';
}

// ---------- Suggestions ----------

const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_HI = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];

export function weekdayName(day: number, say: Say): string {
  return say(DAYS_EN[day] ?? '', DAYS_HI[day] ?? '');
}

export interface Suggestion { code: string; title: string; reason: string; button: string; action: OwnerInsightAction }

/**
 * Words for a suggestion the server worked out from this shop's own rows. The reason always repeats the
 * numbers behind it. A code this app does not know yet (newer server) is left out.
 */
export function suggestionText(item: OwnerRecommendationDto, currency: string | null, say: Say): Suggestion | null {
  const f = item.facts;
  const n = (key: string) => Math.round((f[key] ?? 0) * 10) / 10;
  const words = ((): [string, string, string] | null => {
    switch (item.code) {
      case 'UNBILLED_VISITS':
        return [
          say('Make bills for finished visits', 'पूरी हुई विज़िट के बिल बनाएँ'),
          say(`${n('visits')} of ${n('served')} finished visits in this period have no bill, so their money is not in your revenue.`, `इस अवधि की ${n('served')} पूरी विज़िट में से ${n('visits')} का बिल नहीं बना, इसलिए उनका पैसा आय में नहीं दिखता।`),
          say('Open invoices', 'इनवॉइस खोलें'),
        ];
      case 'OUTSTANDING_PAYMENTS':
        return [
          say('Collect pending payments', 'बाकी भुगतान लें'),
          say(`${money(f.amount ?? 0, currency)} is still due on ${n('count')} ${n('count') === 1 ? 'invoice' : 'invoices'}.`, `${n('count')} इनवॉइस पर ${money(f.amount ?? 0, currency)} बाकी है।`),
          say('Open invoices', 'इनवॉइस खोलें'),
        ];
      case 'LOW_STOCK':
        return [
          say('Refill low stock', 'कम स्टॉक भरें'),
          say(`${n('count')} ${n('count') === 1 ? 'product is' : 'products are'} at or below the limit you set.`, `${n('count')} उत्पाद आपकी तय सीमा पर या उससे नीचे हैं।`),
          say('Open inventory', 'इन्वेंटरी खोलें'),
        ];
      case 'NO_SHOWS':
        return [
          say('Reduce no-shows', 'नो-शो कम करें'),
          say(`${n('count')} customers did not come (${n('percent')}% of appointments). A reminder call before the slot can help.`, `${n('count')} ग्राहक नहीं आए (अपॉइंटमेंट का ${n('percent')}%)। समय से पहले याद दिलाने वाला कॉल मदद कर सकता है।`),
          say('See the details', 'विवरण देखें'),
        ];
      case 'CANCELLATIONS':
        return [
          say('Look into cancellations', 'रद्द बुकिंग पर ध्यान दें'),
          say(`${n('count')} bookings were cancelled (${n('percent')}% of bookings). Check the reasons customers gave.`, `${n('count')} बुकिंग रद्द हुईं (बुकिंग का ${n('percent')}%)। ग्राहकों के बताए कारण देखें।`),
          say('See the reasons', 'कारण देखें'),
        ];
      case 'REVENUE_DOWN':
        return [
          say('Revenue is lower than before', 'आय पहले से कम है'),
          say(`${money(f.current ?? 0, currency)} recorded against ${money(f.previous ?? 0, currency)} in the period before (${n('percent')}% less). Visits: ${n('visits')} against ${n('previousVisits')}.`, `${money(f.current ?? 0, currency)} दर्ज हुआ, पिछली अवधि में ${money(f.previous ?? 0, currency)} था (${n('percent')}% कम)। विज़िट: ${n('visits')}, पहले ${n('previousVisits')}।`),
          item.action === 'OFFERS' ? say('Make an offer', 'ऑफ़र बनाएँ') : say('Open analytics', 'विश्लेषण खोलें'),
        ];
      case 'PEAK_HOUR':
        return [
          say(`Keep more staff free at ${hourSpan(f.hour ?? 0)}`, `${hourSpan(f.hour ?? 0)} पर ज़्यादा स्टाफ़ रखें`),
          say(`It is your busiest hour: ${n('visits')} visits, ${n('percent')}% of all visits in this period.`, `यह सबसे व्यस्त घंटा है: ${n('visits')} विज़िट, इस अवधि की कुल विज़िट का ${n('percent')}%।`),
          say('Check staff schedule', 'टीम का शेड्यूल देखें'),
        ];
      case 'QUIET_WEEKDAY': {
        const day = weekdayName(f.dayOfWeek ?? 0, say);
        return [
          say(`Fill quiet ${day}s`, `खाली ${day} भरें`),
          say(`${day}s bring about ${n('average')} visits; your other days average ${n('usual')}. An offer for that day can bring people in.`, `${day} को करीब ${n('average')} विज़िट आती हैं; बाकी दिनों का औसत ${n('usual')} है। उस दिन का ऑफ़र ग्राहक ला सकता है।`),
          say('Make an offer', 'ऑफ़र बनाएँ'),
        ];
      }
      case 'FEW_RETURNING':
        return [
          say('Bring customers back', 'ग्राहकों को वापस लाएँ'),
          say(`Only ${n('returning')} of ${n('customers')} FastQue customers had visited before (${n('percent')}%). An offer for past customers can help.`, `FastQue के ${n('customers')} ग्राहकों में से सिर्फ़ ${n('returning')} पहले आ चुके थे (${n('percent')}%)। पुराने ग्राहकों के लिए ऑफ़र मदद कर सकता है।`),
          say('Make an offer', 'ऑफ़र बनाएँ'),
        ];
      default:
        return null;
    }
  })();
  if (!words) return null;
  return { code: item.code, title: words[0], reason: words[1], button: words[2], action: item.action };
}

/** The person with the most recorded revenue, else the most services; nobody when neither exists. */
export function topPerformer(staff: OwnerInsightsDto['staff']): OwnerInsightsDto['staff'][number] | null {
  const first = staff.find((s) => s.staffId !== null);
  return first && (first.recordedRevenue > 0 || first.servicesInPeriod > 0) ? first : null;
}

/** The shop can be switched on and still take nobody: customers are refused outside its opening hours. */
export function shopStatus(salon: { status: string; isClosedForToday?: boolean }, withinHours: boolean | null): 'open' | 'outsideHours' | 'closedToday' | 'closed' {
  if (salon.isClosedForToday) return 'closedToday';
  if (salon.status !== 'ACTIVE') return 'closed';
  return withinHours === false ? 'outsideHours' : 'open';
}
