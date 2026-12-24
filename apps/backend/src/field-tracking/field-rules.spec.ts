import {
  addDistance,
  differenceHash,
  findSuspiciousMovement,
  hashDistance,
  metersBetween,
  stayAround,
  type TrackPoint,
} from './field-rules';

const rules = { maxAccuracyMeters: 100, maxSpeedKmh: 150 };
const t0 = Date.parse('2026-12-23T05:00:00Z');
/** ~111 m per 0.001 degree of latitude. */
const p = (
  sec: number,
  metresNorth: number,
  extra: Partial<TrackPoint> = {},
): TrackPoint => ({
  at: new Date(t0 + sec * 1000),
  lat: 28.6 + metresNorth / 111_195,
  lng: 77.3,
  accuracy: 10,
  mocked: false,
  ...extra,
});
const none = { meters: 0, anchor: null };

describe('distance', () => {
  it('adds real movement', () => {
    const r = addDistance(none, [p(0, 0), p(45, 300), p(90, 700)], rules);
    expect(r.meters).toBeCloseTo(700, 0);
  });
  it('ignores GPS wobble, but not slow walking', () => {
    expect(
      addDistance(none, [p(0, 0), p(45, 12), p(90, -9), p(135, 15)], rules)
        .meters,
    ).toBe(0);
    const walk = Array.from({ length: 21 }, (_, i) => p(i * 45, i * 15));
    expect(addDistance(none, walk, rules).meters).toBeGreaterThan(270);
  });
  it('gives the same answer in one batch or many', () => {
    const pts = Array.from({ length: 30 }, (_, i) => p(i * 45, i * 37));
    const whole = addDistance(none, pts, rules).meters;
    const half = addDistance(none, pts.slice(0, 13), rules);
    expect(addDistance(half, pts.slice(13), rules).meters).toBeCloseTo(whole);
  });
  it('never counts weak, fake or impossible positions', () => {
    const r = addDistance(
      none,
      [
        p(0, 0),
        p(45, 5000, { accuracy: 900 }),
        p(90, 9000, { mocked: true }),
        p(135, 90_000),
      ],
      rules,
    );
    expect(r.meters).toBe(0);
  });
});

describe('suspicious movement', () => {
  const types = (pts: TrackPoint[]) =>
    findSuspiciousMovement(pts, rules).map((f) => f.type);
  it('is quiet for a normal day', () => {
    const drive = Array.from({ length: 60 }, (_, i) => p(i * 45, i * 700)); // 56 km/h
    expect(types(drive)).toEqual([]);
  });
  it('flags mock locations and impossible speed', () => {
    expect(types([p(0, 0), p(45, 10, { mocked: true })])).toEqual([
      'MOCK_LOCATION',
    ]);
    expect(types([p(0, 0), p(60, 30_000)])).toEqual(['IMPOSSIBLE_SPEED']);
  });
  it('does not flag a jump explained by weak GPS or a long gap', () => {
    expect(types([p(0, 0), p(45, 5000, { accuracy: 3000 })])).toEqual([]);
    expect(types([p(0, 0), p(3600, 60_000)])).toEqual([]);
  });
  it('flags frozen coordinates', () => {
    const frozen = Array.from({ length: 16 }, (_, i) => p(i * 180, 0));
    expect(types(frozen)).toEqual(['ABNORMAL_MOVEMENT']);
  });
});

describe('time at a visit', () => {
  const visit = { lat: 28.6, lng: 77.3, at: new Date(t0 + 600_000) };
  it('measures from arrival to departure', () => {
    const r = stayAround(
      visit,
      [p(0, 900), p(180, 20), p(480, 5), p(780, 10), p(1500, 30), p(1545, 800)],
      75,
      15 * 60_000,
    );
    expect(r).toEqual({
      arrivedAt: new Date(t0 + 180_000),
      departedAt: new Date(t0 + 1_500_000),
    });
  });
  it('says nothing without nearby points', () => {
    expect(
      stayAround(visit, [p(0, 900), p(1545, 800)], 75, 900_000),
    ).toBeNull();
    expect(stayAround(visit, [], 75, 900_000)).toBeNull();
  });
});

describe('photo hash', () => {
  it('is 64 bits and counts differing bits', () => {
    const rising = Uint8Array.from({ length: 72 }, (_, i) => i);
    expect(differenceHash(rising)).toBe('ffffffffffffffff');
    expect(differenceHash(new Uint8Array(72))).toBe('0000000000000000');
    expect(hashDistance('ffffffffffffffff', '0000000000000000')).toBe(64);
    expect(hashDistance('00000000000000ff', '00000000000000fe')).toBe(1);
  });
  it('measures metres', () =>
    expect(metersBetween(p(0, 0), p(0, 500))).toBeCloseTo(500, 0));
});
