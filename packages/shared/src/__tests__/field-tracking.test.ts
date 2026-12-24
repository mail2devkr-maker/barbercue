import { FIELD_DEFAULT_SETTINGS, fieldDateKey, fieldEnrollmentSchema, fieldNameMatch, fieldSettingsSchema, fieldTrackingAllowedAt, fieldWorkWindow } from "../field-tracking";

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
  it("never allows tracking before 7 AM or after 9 PM, even if longer hours are stored", () => {
    const allDay = { start: "00:00", end: "23:59", days: [0, 1, 2, 3, 4, 5, 6] };
    expect(fieldWorkWindow(ist("2026-12-23T06:59:59"), allDay)).toMatchObject({ within: false, nextStart: ist("2026-12-23T07:00:00") });
    expect(fieldWorkWindow(ist("2026-12-23T07:00:00"), allDay)).toMatchObject({ within: true, end: ist("2026-12-23T21:00:00") });
    expect(fieldWorkWindow(ist("2026-12-23T21:00:00"), allDay)).toMatchObject({ within: false, nextStart: ist("2026-12-24T07:00:00") });
    expect(fieldWorkWindow(ist("2026-12-23T22:30:00"), { ...allDay, start: "22:00" })).toEqual({ within: false, start: null, end: null, nextStart: null });
    expect(["06:59:59", "07:00:00", "20:59:59", "21:00:00"].map((t) => fieldTrackingAllowedAt(ist(`2026-12-23T${t}`)))).toEqual([false, true, true, false]);
  });
  it("uses the Indian calendar date", () => expect(fieldDateKey(new Date("2026-12-23T19:00:00Z"))).toBe("2026-12-24"));
});

describe("settings", () => {
  it("accepts the defaults", () => expect(fieldSettingsSchema.parse(FIELD_DEFAULT_SETTINGS)).toEqual(FIELD_DEFAULT_SETTINGS));
  it("is 7 AM to 9 PM by default and refuses anything longer", () => {
    expect([FIELD_DEFAULT_SETTINGS.workStart, FIELD_DEFAULT_SETTINGS.workEnd]).toEqual(["07:00", "21:00"]);
    expect(fieldSettingsSchema.safeParse({ ...FIELD_DEFAULT_SETTINGS, workStart: "06:30" }).success).toBe(false);
    expect(fieldSettingsSchema.safeParse({ ...FIELD_DEFAULT_SETTINGS, workEnd: "21:30" }).success).toBe(false);
    expect(fieldEnrollmentSchema.safeParse({ enabled: true, hours: { start: "09:00", end: "22:00", days: [1] } }).success).toBe(false);
    expect(fieldEnrollmentSchema.safeParse({ enabled: true, hours: { start: "09:00", end: "18:00", days: [1] } }).success).toBe(true);
  });
  it("rejects hours that end before they start and alerts shorter than the reporting interval", () => {
    expect(fieldSettingsSchema.safeParse({ ...FIELD_DEFAULT_SETTINGS, workStart: "10:00", workEnd: "09:00" }).success).toBe(false);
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
