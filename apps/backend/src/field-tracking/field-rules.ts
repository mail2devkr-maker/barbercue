import { haversineDistanceKm } from '@barbercue/shared';

// Pure rules of Field Sales Tracking: distance, suspicious movement, time at a salon, photo likeness.
// No database and no clock in here, so every rule is unit-tested directly.

export interface LatLng {
  lat: number;
  lng: number;
}
export interface TrackPoint extends LatLng {
  at: Date;
  accuracy: number | null;
  mocked: boolean;
}

export const metersBetween = (a: LatLng, b: LatLng): number =>
  haversineDistanceKm(a.lat, a.lng, b.lat, b.lng) * 1000;

/** Speed between two fixes, giving both the benefit of their stated accuracy. */
export function speedKmhBetween(a: TrackPoint, b: TrackPoint): number {
  const seconds = Math.abs(b.at.getTime() - a.at.getTime()) / 1000;
  const metres = Math.max(
    0,
    metersBetween(a, b) - (a.accuracy ?? 0) - (b.accuracy ?? 0),
  );
  return (metres / Math.max(seconds, 1)) * 3.6;
}

export const isUsable = (p: TrackPoint, maxAccuracy: number): boolean =>
  !p.mocked && p.accuracy !== null && p.accuracy <= maxAccuracy;

/**
 * Distance travelled. A move counts only once it is larger than GPS wobble, measured from the last
 * counted position (`anchor`), so a phone lying on a desk does not "walk". Weak, fake and
 * impossible jumps never count.
 */
export function addDistance(
  start: { meters: number; anchor: TrackPoint | null },
  points: TrackPoint[],
  rules: { maxAccuracyMeters: number; maxSpeedKmh: number },
): { meters: number; anchor: TrackPoint | null } {
  let { meters, anchor } = start;
  for (const p of points) {
    if (!isUsable(p, rules.maxAccuracyMeters)) continue;
    if (!anchor) {
      anchor = p;
      continue;
    }
    const d = metersBetween(anchor, p);
    if (d < Math.max(25, p.accuracy ?? 0, anchor.accuracy ?? 0)) continue;
    // A jump moves the anchor (later movement is measured from there) but adds nothing.
    if (speedKmhBetween(anchor, p) <= rules.maxSpeedKmh) meters += d;
    anchor = p;
  }
  return { meters, anchor };
}

export interface MovementFinding {
  type: 'MOCK_LOCATION' | 'IMPOSSIBLE_SPEED' | 'ABNORMAL_MOVEMENT';
  severity: 'MEDIUM' | 'HIGH';
  at: Date;
  detail: string;
}

/** How many identical fixes in a row look artificial. Real GPS always wobbles in the last decimals. */
const FROZEN_RUN = 15;

/** `points` in time order, starting with the last already-known points for context. */
export function findSuspiciousMovement(
  points: TrackPoint[],
  rules: { maxAccuracyMeters: number; maxSpeedKmh: number },
): MovementFinding[] {
  const out: MovementFinding[] = [];
  const mocked = points.filter((p) => p.mocked);
  if (mocked.length)
    out.push({
      type: 'MOCK_LOCATION',
      severity: 'HIGH',
      at: mocked[0].at,
      detail: `The phone reported that ${mocked.length === 1 ? 'a location was' : `${mocked.length} locations were`} supplied by another app (mock location).`,
    });
  const good = points.filter((p) => isUsable(p, rules.maxAccuracyMeters));
  for (let i = 1; i < good.length; i++) {
    const metres = metersBetween(good[i - 1], good[i]);
    const kmh = speedKmhBetween(good[i - 1], good[i]);
    if (metres > 1000 && kmh > rules.maxSpeedKmh) {
      const seconds = (good[i].at.getTime() - good[i - 1].at.getTime()) / 1000;
      out.push({
        type: 'IMPOSSIBLE_SPEED',
        severity: 'HIGH',
        at: good[i].at,
        detail: `Moved ${(metres / 1000).toFixed(1)} km in ${seconds < 120 ? `${Math.round(seconds)} seconds` : `${Math.round(seconds / 60)} minutes`} (about ${Math.round(kmh)} km/h).`,
      });
      break;
    }
  }
  let run = 1;
  for (let i = 1; i < good.length; i++) {
    const same =
      good[i].lat === good[i - 1].lat && good[i].lng === good[i - 1].lng;
    run = same ? run + 1 : 1;
    if (run === FROZEN_RUN) {
      out.push({
        type: 'ABNORMAL_MOVEMENT',
        severity: 'MEDIUM',
        at: good[i].at,
        detail: `${FROZEN_RUN} locations in a row were identical to the last digit, which real GPS rarely does.`,
      });
      break;
    }
  }
  return out;
}

/**
 * How long the employee stayed around a visit: the unbroken run of points within `radius` of the
 * visit that contains the capture time. Null when no point is close enough in time to say.
 */
export function stayAround(
  visit: LatLng & { at: Date },
  points: TrackPoint[],
  radius: number,
  maxGapMs: number,
): { arrivedAt: Date; departedAt: Date } | null {
  const near = (p: TrackPoint) =>
    metersBetween(p, visit) <= radius + Math.min(p.accuracy ?? 0, 100);
  const t = visit.at.getTime();
  let arrived = t;
  let departed = t;
  for (let i = points.length - 1; i >= 0; i--) {
    const at = points[i].at.getTime();
    if (at > t) continue;
    if (!near(points[i]) || arrived - at > maxGapMs) break;
    arrived = at;
  }
  for (const p of points) {
    const at = p.at.getTime();
    if (at < t) continue;
    if (!near(p) || at - departed > maxGapMs) break;
    departed = at;
  }
  return departed === arrived
    ? null
    : { arrivedAt: new Date(arrived), departedAt: new Date(departed) };
}

/** Bits that differ between two 64-bit hex hashes. */
export function hashDistance(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}
/** Re-saved or resized copies differ by a few bits; two real photos of one shop differ by far more. */
export const SIMILAR_HASH_BITS = 4;

/** 64-bit difference hash from 9x8 greyscale pixels. */
export function differenceHash(pixels: Uint8Array | Buffer): string {
  let h = 0n;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      h = (h << 1n) | (pixels[y * 9 + x] < pixels[y * 9 + x + 1] ? 1n : 0n);
  return h.toString(16).padStart(16, '0');
}
