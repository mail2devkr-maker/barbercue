import { QUEUE_CLOSED_TODAY_MESSAGE, QUEUE_PAUSED_MESSAGE } from '@barbercue/shared';
import {
  scheduleStatusAt,
  type WeeklyHours,
} from '../admin/analytics/shop-schedule';
import { utcToZonedDateStr, zonedDayBounds } from './timezone/timezone';

/**
 * Whether a shop takes NEW customer joins in its live queue. Two owner switches, one answer:
 *  - queuePaused: closed until the owner opens it again;
 *  - queueClosedUntil: closed for today. It is a moment in time, so nothing has to run at midnight:
 *    once it has passed the queue is simply open again.
 * People already in the queue, appointment check-ins and entries the shop adds itself never ask this.
 */
export interface QueueClosureFields {
  queuePaused?: boolean;
  queueClosedUntil?: Date | null;
}

export function isQueueClosedToday(
  salon: QueueClosureFields,
  now = new Date(),
): boolean {
  return !!salon.queueClosedUntil && now < salon.queueClosedUntil;
}

/** The customer-facing reason new joins are refused right now, or null when the queue takes them. */
export function queueClosureMessage(
  salon: QueueClosureFields,
  now = new Date(),
): string | null {
  if (salon.queuePaused) return QUEUE_PAUSED_MESSAGE;
  return isQueueClosedToday(salon, now) ? QUEUE_CLOSED_TODAY_MESSAGE : null;
}

/**
 * When "today" ends for the shop: midnight on its own clock, or closing time for a shop whose working
 * day runs past midnight (18:00-02:00), so closing at 23:00 does not reopen the queue at 00:00.
 */
export function endOfBusinessDay(
  hours: readonly WeeklyHours[],
  timeZone: string,
  now = new Date(),
): Date | null {
  const midnight = zonedDayBounds(now, timeZone)?.end ?? null;
  const { state, openedAt, closesAt } = scheduleStatusAt(hours, timeZone, now);
  if (!midnight || state !== 'OPEN' || !openedAt || !closesAt) return midnight;
  // Still in the working day that began yesterday: it ends at its closing time, not tonight.
  if (utcToZonedDateStr(openedAt, timeZone) !== utcToZonedDateStr(now, timeZone))
    return closesAt;
  return closesAt > midnight ? closesAt : midnight;
}
