import { QUEUE_CLOSED_TODAY_MESSAGE, QUEUE_PAUSED_MESSAGE } from '@barbercue/shared';
import { endOfBusinessDay, queueClosureMessage } from './queue-closure';

const week = (openTime: string, closeTime: string, isClosed = false) =>
  Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, openTime, closeTime, isClosed }));
const end = (hours: ReturnType<typeof week>, zone: string, at: string) =>
  endOfBusinessDay(hours, zone, new Date(at))?.toISOString();

describe('queue closure', () => {
  it('has a different customer message for "today" and "until reopened"; until-reopened wins', () => {
    const now = new Date('2026-12-22T10:00:00Z');
    const queueClosedUntil = new Date('2026-12-22T18:30:00Z');
    expect(queueClosureMessage({ queueClosedUntil }, now)).toBe(QUEUE_CLOSED_TODAY_MESSAGE);
    expect(queueClosureMessage({ queueClosedUntil, queuePaused: true }, now)).toBe(QUEUE_PAUSED_MESSAGE);
    expect(queueClosureMessage({ queueClosedUntil }, queueClosedUntil)).toBeNull();
    expect(queueClosureMessage({}, now)).toBeNull();
  });

  it("ends the day at the shop's own midnight, before opening, during and after hours", () => {
    const hours = week('09:00', '21:00');
    for (const at of ['2026-12-22T02:00:00Z', '2026-12-22T10:00:00Z', '2026-12-22T17:00:00Z'])
      expect(end(hours, 'Asia/Kolkata', at)).toBe('2026-12-22T18:30:00.000Z');
    expect(end(hours, 'Europe/London', '2026-12-22T10:00:00Z')).toBe('2026-12-23T00:00:00.000Z');
  });

  it('follows the clock change: a 23-hour day still ends at local midnight', () => {
    expect(end(week('09:00', '18:00'), 'Europe/London', '2026-03-29T00:30:00Z')).toBe('2026-03-29T23:00:00.000Z');
  });

  it('works without opening hours and on a weekly day off', () => {
    expect(end([], 'Asia/Kolkata', '2026-12-22T10:00:00Z')).toBe('2026-12-22T18:30:00.000Z');
    expect(end(week('09:00', '21:00', true), 'Asia/Kolkata', '2026-12-22T10:00:00Z')).toBe('2026-12-22T18:30:00.000Z');
  });

  it('keeps a late-night shop closed past midnight until its own closing time', () => {
    const late = week('18:00', '02:00'); // India: 12:30Z to 20:30Z
    expect(end(late, 'Asia/Kolkata', '2026-12-22T17:30:00Z')).toBe('2026-12-22T20:30:00.000Z'); // 23:00
    expect(end(late, 'Asia/Kolkata', '2026-12-22T19:30:00Z')).toBe('2026-12-22T20:30:00.000Z'); // 01:00, still last night's shift
  });
});
