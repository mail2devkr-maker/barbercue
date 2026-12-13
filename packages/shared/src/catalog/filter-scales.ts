// Scales for the search "line" (slider) filters, shared by the app and the website so both draw the
// same marks. The API limits are the real bounds (salon-discovery schema): radiusKm in (0, 500],
// minRating in [1, 5], prices any non-negative amount. A slider only covers the common range; the
// "Custom" box next to it accepts anything the API accepts, including values beyond the scale.

/** Distance marks in km. The slider's last position (one past these) means "any distance". */
export const DISTANCE_SCALE_KM = [0.1, 0.2, 0.5, 1, 2, 3, 5, 8, 10, 15, 20] as const;
export const DISTANCE_CUSTOM_MAX_KM = 500;

/** Minimum-rating marks. The slider's first position (before these) means "any rating". */
export const RATING_SCALE = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;

/** Price slider: ₹0 – ₹2000 in ₹50 steps; the top end means "no upper limit". */
export const PRICE_SCALE = { min: 0, max: 2000, step: 50 } as const;

/** Index of the mark closest to `value` (ties go to the lower mark). */
export function nearestStopIndex(stops: readonly number[], value: number): number {
  let best = 0;
  for (let i = 1; i < stops.length; i++) {
    if (Math.abs(stops[i] - value) < Math.abs(stops[best] - value)) best = i;
  }
  return best;
}

/** Distance slider position (0..stops.length) ↔ km (null = any). */
export function distanceFromPosition(position: number): number | null {
  return position >= DISTANCE_SCALE_KM.length ? null : DISTANCE_SCALE_KM[Math.max(0, Math.round(position))];
}
export function positionFromDistance(km: number | null): number {
  return km === null || km > DISTANCE_SCALE_KM[DISTANCE_SCALE_KM.length - 1]
    ? DISTANCE_SCALE_KM.length
    : nearestStopIndex(DISTANCE_SCALE_KM, km);
}

/** Rating slider position (0 = any, 1..stops.length) ↔ minimum rating (null = any). */
export function ratingFromPosition(position: number): number | null {
  const p = Math.round(position);
  return p <= 0 ? null : RATING_SCALE[Math.min(RATING_SCALE.length, p) - 1];
}
export function positionFromRating(rating: number | null): number {
  return rating === null ? 0 : nearestStopIndex(RATING_SCALE, rating) + 1;
}

/**
 * Reads a typed custom value. Empty means "no limit" (null). Returns `{ error }` for anything the
 * API would reject, so the UI can say why instead of sending a request that fails.
 */
export function parseCustomNumber(
  text: string,
  bounds: { min: number; max?: number; minExclusive?: boolean },
): { value: number | null } | { error: string } {
  const trimmed = text.trim().replace(/,/g, '');
  if (trimmed === '') return { value: null };
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return { error: 'Enter a number' };
  const value = Number(trimmed);
  if (bounds.minExclusive ? value <= bounds.min : value < bounds.min) {
    return { error: bounds.minExclusive ? `Must be more than ${bounds.min}` : `Must be at least ${bounds.min}` };
  }
  if (bounds.max !== undefined && value > bounds.max) return { error: `Must be at most ${bounds.max}` };
  return { value };
}

/** Readable distance: "500 m" under 1 km, otherwise "2 km" / "1.5 km". */
export function formatDistanceKm(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${Number(km.toFixed(2))} km`;
}
