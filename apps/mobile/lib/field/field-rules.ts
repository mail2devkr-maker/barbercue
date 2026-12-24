import type { FieldMotion, FieldPointInput } from '@barbercue/shared';

/** One location as expo-location reports it. */
export interface RawFix {
  timestamp: number;
  mocked?: boolean;
  coords: { latitude: number; longitude: number; accuracy: number | null; speed?: number | null; heading?: number | null };
}
export interface FieldAnchor { at: number; lat: number; lng: number; accuracy: number }
/** What the next fix is compared with: the last kept point and the last place the phone moved to. */
export interface FieldTrail { lastKeptAt: number | null; anchor: FieldAnchor | null; motion: FieldMotion }
export const EMPTY_TRAIL: FieldTrail = { lastKeptAt: null, anchor: null, motion: 'STATIONARY' };

/** Below walking pace. */
const MOVING_MPS = 1;
/** Closer than this to the anchor is GPS noise, whatever the accuracy claims. */
const MIN_MOVE_METERS = 30;
/** Phones deliver a little early or late; without slack every second fix would be skipped. */
const SLACK_MS = 5_000;

export function metersBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const positive = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null);

/**
 * Decides whether a fix is worth keeping: every moving interval on the move, every stationary interval
 * otherwise, and always when the phone starts moving. The rest is dropped, which saves upload, battery
 * and storage.
 */
export function considerFix(trail: FieldTrail, fix: RawFix, intervals: { movingSec: number; stationarySec: number }): { trail: FieldTrail; point: FieldPointInput | null } {
  const { latitude: lat, longitude: lng } = fix.coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (trail.lastKeptAt !== null && fix.timestamp <= trail.lastKeptAt)) return { trail, point: null };
  const accuracy = positive(fix.coords.accuracy);
  const noise = Math.max(MIN_MOVE_METERS, accuracy ?? 100, trail.anchor?.accuracy ?? 0);
  const speed = positive(fix.coords.speed);
  const moved = trail.anchor !== null && metersBetween(trail.anchor.lat, trail.anchor.lng, lat, lng) > noise;
  const motion: FieldMotion = moved || (speed !== null && speed >= MOVING_MPS && (accuracy ?? 999) <= 50) ? 'MOVING' : 'STATIONARY';
  const wait = (motion === 'MOVING' ? intervals.movingSec : intervals.stationarySec) * 1000 - SLACK_MS;
  const due = trail.lastKeptAt === null || fix.timestamp - trail.lastKeptAt >= wait;
  if (!due) return { trail: { ...trail, motion }, point: null };
  const heading = positive(fix.coords.heading);
  return {
    trail: { lastKeptAt: fix.timestamp, motion, anchor: moved || !trail.anchor ? { at: fix.timestamp, lat, lng, accuracy: accuracy ?? 100 } : trail.anchor },
    point: {
      at: new Date(fix.timestamp).toISOString(),
      lat,
      lng,
      accuracy: accuracy === null ? null : Math.min(accuracy, 100_000),
      speed: speed === null ? null : Math.min(speed, 500),
      heading: heading === null || heading > 360 ? null : heading,
      ...(fix.mocked ? { mocked: true } : {}),
      motion,
    },
  };
}

/** A camera size large enough to read a shop board and small enough for mobile data. Null = camera default. */
export function choosePictureSize(sizes: readonly string[]): string | null {
  const parsed = sizes
    .map((name) => ({ name, m: /^(\d+)x(\d+)$/.exec(name) }))
    .flatMap(({ name, m }) => (m ? [{ name, long: Math.max(+m[1], +m[2]), short: Math.min(+m[1], +m[2]) }] : []))
    .filter((s) => s.long >= 1600 && s.long <= 3300)
    .sort((a, b) => a.long * a.short - b.long * b.short);
  return parsed[0]?.name ?? null;
}
