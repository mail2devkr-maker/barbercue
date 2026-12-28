import { conversion, ownerLinkNote, stageLabel, ONBOARDING_STEPS } from "../onboarding-format";

describe("onboarding format", () => {
  it("labels every stage in order", () => {
    expect(ONBOARDING_STEPS.map(stageLabel)).toEqual([
      "Registered",
      "Verified",
      "Set up",
      "Open",
      "First customer",
    ]);
  });
  it("conversion percent against registered shops", () => {
    expect(conversion(3, 4)).toBe("75%");
    expect(conversion(0, 0)).toBe("—");
    expect(conversion(1, 3)).toBe("33%");
  });
});

describe("owner link note", () => {
  it("speaks up only when somebody has to send a link", () => {
    expect(ownerLinkNote("RUN_OUT")).toMatch(/run out/);
    expect(ownerLinkNote("NOT_SENT")).toMatch(/no link yet/);
    expect(ownerLinkNote("WORKING")).toBeNull();
    expect(ownerLinkNote(undefined)).toBeNull();
  });
});
