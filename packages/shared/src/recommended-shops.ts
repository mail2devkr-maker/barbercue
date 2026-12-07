import type { SalonListItemDto } from './types';

/**
 * "Recommended shops near you" on the Live Queue page (web + app). Pure ranking over a normal
 * discovery result, so nothing here is invented: shops closed for today are dropped, open-now
 * shops come first, then the nearest (unknown distance last), then the best rated.
 */
export function rankRecommendedShops<T extends Pick<SalonListItemDto, 'isClosedForToday' | 'isOpenNow' | 'distanceKm' | 'ratingAverage'>>(
  items: readonly T[],
  limit = 6,
): T[] {
  const openRank = (s: T) => (s.isOpenNow === true ? 0 : s.isOpenNow === null ? 1 : 2);
  return items
    .filter((s) => s.isClosedForToday !== true)
    .map((s, index) => ({ s, index }))
    .sort((a, b) =>
      openRank(a.s) - openRank(b.s) ||
      (a.s.distanceKm ?? Number.POSITIVE_INFINITY) - (b.s.distanceKm ?? Number.POSITIVE_INFINITY) ||
      (b.s.ratingAverage ?? 0) - (a.s.ratingAverage ?? 0) ||
      a.index - b.index,
    )
    .slice(0, limit)
    .map(({ s }) => s);
}
