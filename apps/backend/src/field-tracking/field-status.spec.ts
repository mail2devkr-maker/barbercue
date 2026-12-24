import { liveStatus, type LiveSession } from './field-status';

const now = new Date('2026-12-23T08:00:00Z');
const ago = (min: number) => new Date(now.getTime() - min * 60_000);
const on: LiveSession = {
  endedAt: null,
  endReason: null,
  scheduledEndAt: new Date('2026-12-23T13:30:00Z'),
  permission: 'GRANTED',
  gpsEnabled: true,
  lastSeenAt: ago(1),
  lastSpeedKmh: 2,
  lastMotion: 'MOVING',
};
const status = (
  s: Partial<LiveSession> | null,
  within = true,
  accepted = true,
) => liveStatus(s && { ...on, ...s }, within, accepted, 10, now);

describe('live status', () => {
  it.each([
    [{}, 'ACTIVE'],
    [{ lastSpeedKmh: 32 }, 'TRAVELLING'],
    [{ lastMotion: 'STATIONARY', lastSpeedKmh: 0 }, 'STATIONARY'],
    [{ lastMotion: null }, 'ACTIVE'],
    [{ lastSeenAt: ago(11) }, 'OFFLINE'],
    [{ permission: 'DENIED' }, 'TRACKING_DISABLED'],
    [{ gpsEnabled: false, lastSeenAt: ago(60) }, 'TRACKING_DISABLED'],
    [{ endedAt: ago(5), endReason: 'LOGOUT' }, 'OFFLINE'],
  ] as const)('%j is %s', (s, expected) =>
    expect(status(s).status).toBe(expected),
  );
  it('is off duty outside working hours, whatever happened before', () => {
    expect(status(null, false).status).toBe('OFF_DUTY');
    expect(status({ endedAt: ago(5) }, false).status).toBe('OFF_DUTY');
    expect(status({ scheduledEndAt: ago(1) }, false).status).toBe('OFF_DUTY');
  });
  it('says why someone is offline', () => {
    expect(status(null).reason).toBe('Has not opened the app today');
    expect(status(null, true, false).reason).toMatch(/notice/);
  });
});
