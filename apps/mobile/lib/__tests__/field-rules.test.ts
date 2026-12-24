import { EMPTY_TRAIL, choosePictureSize, considerFix, metersBetween, type FieldTrail, type RawFix } from '../field/field-rules';

const every = { movingSec: 45, stationarySec: 180 };
const north = (m: number) => 12.97 + m / 111_195;
const fix = (sec: number, m: number, extra: Partial<RawFix['coords']> = {}): RawFix => ({ timestamp: 1_800_000_000_000 + sec * 1000, coords: { latitude: north(m), longitude: 77.59, accuracy: 10, speed: 0, heading: null, ...extra } });
function run(fixes: RawFix[]) {
  let trail: FieldTrail = EMPTY_TRAIL;
  return fixes.flatMap((f) => {
    const r = considerFix(trail, f, every);
    trail = r.trail;
    return r.point ? [{ sec: (f.timestamp - 1_800_000_000_000) / 1000, motion: r.point.motion }] : [];
  });
}

describe('which locations are kept', () => {
  it('measures distance', () => expect(metersBetween(north(0), 77.59, north(500), 77.59)).toBeCloseTo(500, 0));
  it('keeps one point about every three minutes while standing still, ignoring GPS jitter', () => {
    const kept = run(Array.from({ length: 21 }, (_, i) => fix(i * 45, i % 2 ? 12 : 0)));
    expect(kept.map((k) => k.sec)).toEqual([0, 180, 360, 540, 720, 900]);
    expect(kept.every((k) => k.motion === 'STATIONARY')).toBe(true);
  });
  it('keeps every fix while travelling, also when it arrives slightly early', () => {
    const kept = run(Array.from({ length: 6 }, (_, i) => fix(i * 42, i * 300, { speed: 7 })));
    expect(kept).toHaveLength(6);
    expect(kept.slice(1).every((k) => k.motion === 'MOVING')).toBe(true);
  });
  it('records the start of a trip at once instead of waiting for the slow interval', () => {
    expect(run([fix(0, 0), fix(45, 2), fix(90, 200)]).map((k) => k.sec)).toEqual([0, 90]);
  });
  it('drops iPhone fixes that come every second', () => {
    expect(run(Array.from({ length: 120 }, (_, i) => fix(i, i * 10, { speed: 10 }))).map((k) => k.sec)).toEqual([0, 40, 80]);
  });
  it('does not take a jump inside a bad accuracy circle for movement', () => {
    expect(run([fix(0, 0), fix(45, 400, { accuracy: 900 })])).toHaveLength(1);
  });
  it('sends only values the server accepts', () => {
    const p = considerFix(EMPTY_TRAIL, { ...fix(0, 0, { speed: -1, heading: -1, accuracy: null }), mocked: true }, every).point;
    expect(p).toMatchObject({ speed: null, heading: null, accuracy: null, mocked: true });
    expect(considerFix(EMPTY_TRAIL, fix(0, NaN), every).point).toBeNull();
  });
});

describe('camera size', () => {
  it('picks the smallest size that still shows a shop board clearly', () => {
    expect(choosePictureSize(['640x480', '4032x3024', '1920x1080', '3264x2448'])).toBe('1920x1080');
    expect(choosePictureSize(['Photo', 'High', '3840x2160'])).toBeNull();
  });
});
