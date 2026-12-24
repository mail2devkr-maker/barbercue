import type { FieldStatus } from '@barbercue/shared';

export interface LiveSession {
  endedAt: Date | null;
  endReason: string | null;
  scheduledEndAt: Date;
  permission: string;
  gpsEnabled: boolean;
  lastSeenAt: Date;
  lastSpeedKmh: number | null;
  lastMotion: string | null;
}

/** One employee's status right now, with the reason in plain words. */
export function liveStatus(
  session: LiveSession | null,
  withinHours: boolean,
  noticeAccepted: boolean,
  offlineMinutes: number,
  now: Date,
): { status: FieldStatus; reason: string | null } {
  const ended = !session || !!session.endedAt || session.scheduledEndAt <= now;
  if (ended) {
    if (!withinHours)
      return { status: 'OFF_DUTY', reason: 'Outside working hours' };
    if (session?.endReason === 'LOGOUT')
      return { status: 'OFFLINE', reason: 'Signed out' };
    return {
      status: 'OFFLINE',
      reason: noticeAccepted
        ? 'Has not opened the app today'
        : 'Has not accepted the location notice yet',
    };
  }
  if (session.permission === 'DENIED')
    return {
      status: 'TRACKING_DISABLED',
      reason: 'Location permission removed',
    };
  if (!session.gpsEnabled)
    return { status: 'TRACKING_DISABLED', reason: 'Phone location is off' };
  const minutes = Math.floor(
    (now.getTime() - session.lastSeenAt.getTime()) / 60_000,
  );
  if (minutes >= offlineMinutes)
    return { status: 'OFFLINE', reason: `No contact for ${minutes} minutes` };
  const approximate =
    session.permission === 'APPROXIMATE'
      ? 'Only approximate location is allowed'
      : null;
  if (!session.lastMotion)
    return { status: 'ACTIVE', reason: approximate ?? 'Waiting for GPS' };
  if (session.lastMotion === 'STATIONARY')
    return { status: 'STATIONARY', reason: approximate };
  // Faster than walking: on a bike, in a car or on a bus.
  return {
    status: (session.lastSpeedKmh ?? 0) >= 10 ? 'TRAVELLING' : 'ACTIVE',
    reason: approximate,
  };
}
