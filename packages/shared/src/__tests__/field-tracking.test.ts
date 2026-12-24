import { FIELD_DEFAULT_SETTINGS, fieldDateKey, fieldNameMatch, fieldSettingsSchema, fieldWorkWindow } from "../field-tracking";

const hours = { start: "10:00", end: "19:00", days: [1, 2, 3, 4, 5, 6] };
const ist = (s: string) => new Date(`${s}+05:30`);

describe("working hours (IST)", () => {
  // 2026-12-23 is a Wednesday; 2026-12-26 a Saturday.
  it("is inside only between start and end", () => {
    expect(fieldWorkWindow(ist("2026-12-23T09:59:59"), hours)).toMatchObject({ within: false, nextStart: ist("2026-12-23T10:00:00") });
    expect(fieldWorkWindow(ist("2026-12-23T10:00:00"), hours)).toMatchObject({ within: true, end: ist("2026-12-23T19:00:00"), nextStart: ist("2026-12-24T10:00:00") });
    expect(fieldWorkWindow(ist("2026-12-23T19:00:00"), hours).within).toBe(false);
  });
  it("skips days off", () => {
    expect(fieldWorkWindow(ist("2026-12-26T20:00:00"), hours).nextStart).toEqual(ist("2026-12-28T10:00:00"));
    expect(fieldWorkWindow(ist("2026-12-27T12:00:00"), hours).within).toBe(false);
  });
  it("finds next week's start when only today is a working day", () => {
    expect(fieldWorkWindow(ist("2026-12-23T20:00:00"), { ...hours, days: [3] }).nextStart).toEqual(ist("2026-12-30T10:00:00"));
  });
  it("uses the Indian calendar date", () => expect(fieldDateKey(new Date("2026-12-23T19:00:00Z"))).toBe("2026-12-24"));
});

describe("settings", () => {
  it("accepts the defaults", () => expect(fieldSettingsSchema.parse(FIELD_DEFAULT_SETTINGS)).toEqual(FIELD_DEFAULT_SETTINGS));
  it("rejects hours that end before they start and alerts shorter than the reporting interval", () => {
    expect(fieldSettingsSchema.safeParse({ ...FIELD_DEFAULT_SETTINGS, workEnd: "09:00" }).success).toBe(false);
    expect(fieldSettingsSchema.safeParse({ ...FIELD_DEFAULT_SETTINGS, uploadIntervalSec: 900 }).success).toBe(false);
  });
});

describe("salon name on a photograph", () => {
  it("accepts small OCR mistakes and split words", () => {
    expect(fieldNameMatch("Urban Edge Salon", "URBAN EDCE\nUNISEX SALON\n98100 00000")).toBeGreaterThan(0.75);
    expect(fieldNameMatch("Lookwell", "LOOK WELL hair")).toBeGreaterThan(0.9);
  });
  it("does not match on generic words alone", () => {
    expect(fieldNameMatch("Urban Edge Salon", "Golden Scissors Unisex Salon")).toBeLessThan(0.3);
  });
  it("returns 0 with no text", () => expect(fieldNameMatch("Urban Edge", "  ")).toBe(0));
});
