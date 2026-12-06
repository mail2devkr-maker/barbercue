import { isCustomerActivityType, rankRecommendedShops } from '../index';

const shop = (id: string, over: Partial<{ isClosedForToday: boolean; isOpenNow: boolean | null; distanceKm: number | null; ratingAverage: number | null }> = {}) => ({
  id,
  isClosedForToday: false,
  isOpenNow: true as boolean | null,
  distanceKm: null as number | null,
  ratingAverage: null as number | null,
  ...over,
});

describe('rankRecommendedShops', () => {
  it('drops closed-today shops, puts open-now first, then nearest, then rating', () => {
    const ranked = rankRecommendedShops([
      shop('closed', { isClosedForToday: true, distanceKm: 0.1 }),
      shop('shut', { isOpenNow: false, distanceKm: 0.2 }),
      shop('far', { distanceKm: 5 }),
      shop('near', { distanceKm: 0.5 }),
      shop('unknown', { distanceKm: null, ratingAverage: 4.9 }),
      shop('unknown-low', { distanceKm: null, ratingAverage: 3 }),
    ]);
    expect(ranked.map((s) => s.id)).toEqual(['near', 'far', 'unknown', 'unknown-low', 'shut']);
  });

  it('respects the limit', () => {
    expect(rankRecommendedShops([shop('a'), shop('b'), shop('c')], 2)).toHaveLength(2);
  });
});

describe('isCustomerActivityType', () => {
  it('keeps customer events and hides admin/onboarding/owner ones', () => {
    expect(isCustomerActivityType('booking.confirmed')).toBe(true);
    expect(isCustomerActivityType('queue.turn_approaching')).toBe(true);
    expect(isCustomerActivityType('onboarding.submitted')).toBe(false);
    expect(isCustomerActivityType('owner.booking.created')).toBe(false);
    expect(isCustomerActivityType('work.offer.received')).toBe(false);
  });
});
