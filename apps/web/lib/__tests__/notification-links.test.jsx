import { notificationHref } from "../notification-links";

describe("notificationHref", () => {
  it("sends admin onboarding notifications to the review page (was a 404)", () => {
    expect(notificationHref("admin/onboarding/b6e38c56-ab98-46e2-a56a-df731feb8f3c")).toBe(
      "/dashboard/admin/onboarding-review/b6e38c56-ab98-46e2-a56a-df731feb8f3c",
    );
  });

  it("keeps existing website paths and never builds a protocol-relative URL", () => {
    expect(notificationHref("dashboard/salons/s1/queue")).toBe("/dashboard/salons/s1/queue");
    expect(notificationHref("/employee/leads?lead=l1")).toBe("/employee/leads?lead=l1");
    expect(notificationHref("/employee/onboarding/a1")).toBe("/employee/onboarding/a1");
    expect(notificationHref("account/bookings")).toBe("/account/bookings");
  });

  it("maps app-only links to their website pages", () => {
    expect(notificationHref("owner/salons/s9")).toBe("/dashboard/salons/s9");
    expect(notificationHref("queue")).toBe("/account");
  });

  it("refuses empty and off-site links", () => {
    expect(notificationHref(null)).toBeNull();
    expect(notificationHref("")).toBeNull();
    expect(notificationHref("https://evil.example/x")).toBeNull();
    expect(notificationHref("javascript:alert(1)")).toBeNull();
  });
});
