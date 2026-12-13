import {
  DISTANCE_SCALE_KM,
  RATING_SCALE,
  distanceFromPosition,
  formatDistanceKm,
  nearestStopIndex,
  parseCustomNumber,
  positionFromDistance,
  positionFromRating,
  ratingFromPosition,
} from '../index';

describe('filter scales', () => {
  it('maps distance positions both ways, with "any" past the last mark', () => {
    expect(distanceFromPosition(0)).toBe(0.1);
    expect(distanceFromPosition(DISTANCE_SCALE_KM.length)).toBeNull();
    expect(positionFromDistance(null)).toBe(DISTANCE_SCALE_KM.length);
    expect(positionFromDistance(1)).toBe(DISTANCE_SCALE_KM.indexOf(1));
    // A custom radius beyond the scale shows the thumb at the far end.
    expect(positionFromDistance(120)).toBe(DISTANCE_SCALE_KM.length);
    expect(positionFromDistance(4)).toBe(DISTANCE_SCALE_KM.indexOf(3));
  });

  it('maps rating positions both ways, with "any" before the first mark', () => {
    expect(ratingFromPosition(0)).toBeNull();
    expect(ratingFromPosition(1)).toBe(1);
    expect(ratingFromPosition(RATING_SCALE.length)).toBe(5);
    expect(positionFromRating(null)).toBe(0);
    expect(positionFromRating(4.2)).toBe(RATING_SCALE.indexOf(4) + 1);
  });

  it('finds the nearest mark', () => {
    expect(nearestStopIndex([1, 2, 5], 3.4)).toBe(1);
    expect(nearestStopIndex([1, 2, 5], 4)).toBe(2);
  });

  it('parses custom values within API bounds', () => {
    expect(parseCustomNumber('', { min: 0 })).toEqual({ value: null });
    expect(parseCustomNumber('5,000', { min: 0 })).toEqual({ value: 5000 });
    expect(parseCustomNumber('abc', { min: 0 })).toEqual({ error: 'Enter a number' });
    expect(parseCustomNumber('0', { min: 0, minExclusive: true })).toEqual({ error: 'Must be more than 0' });
    expect(parseCustomNumber('600', { min: 0, max: 500 })).toEqual({ error: 'Must be at most 500' });
    expect(parseCustomNumber('4.3', { min: 1, max: 5 })).toEqual({ value: 4.3 });
  });

  it('formats distances', () => {
    expect(formatDistanceKm(0.2)).toBe('200 m');
    expect(formatDistanceKm(1.5)).toBe('1.5 km');
    expect(formatDistanceKm(35)).toBe('35 km');
  });
});
