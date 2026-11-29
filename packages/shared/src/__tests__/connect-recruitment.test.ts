import {
  applyOfferAction,
  availabilityBadges,
  categoryForEmployment,
  extractShiftSuggestion,
  intervalsOverlap,
  payableHours,
  recruitJobPostSchema,
  recruitShiftTermsSchema,
  screenRecruitMessage,
  termsDiff,
  termsLine,
  type RecruitOfferState,
  type RecruitShiftTerms,
} from "../connect-recruitment";

const base: RecruitOfferState = { status: "OPEN", currentVersion: 1, salonAcceptedVersion: 1, proAcceptedVersion: null, expiresAt: null };
const shift = (over: Partial<RecruitShiftTerms> = {}): RecruitShiftTerms =>
  recruitShiftTermsSchema.parse({ kind: "SHIFT", date: "2026-12-05", startTime: "10:00", endTime: "15:00", totalPaise: 100_000, ...over });

describe("offer negotiation", () => {
  it("runs the spec example: owner offers 10-3 for 1000, professional counters 11-4 for 1250, owner accepts, professional confirms", () => {
    const counter = applyOfferAction(base, { type: "COUNTER", side: "PROFESSIONAL" });
    expect(counter.ok && counter.next).toMatchObject({ currentVersion: 2, proAcceptedVersion: 2, salonAcceptedVersion: null, status: "OPEN" });
    if (!counter.ok) throw new Error();
    const ownerAccepts = applyOfferAction(counter.next, { type: "ACCEPT", side: "SALON", version: 2 });
    expect(ownerAccepts.ok && ownerAccepts.next.status).toBe("AGREED");
    expect(ownerAccepts.ok && ownerAccepts.book).toBe(false);
    if (!ownerAccepts.ok) throw new Error();
    const confirm = applyOfferAction(ownerAccepts.next, { type: "CONFIRM", side: "PROFESSIONAL", version: 2 });
    expect(confirm.ok && confirm.book).toBe(true);
    expect(confirm.ok && confirm.next.status).toBe("CONFIRMED");
  });

  it("books immediately when the professional accepts the salon's version", () => {
    const r = applyOfferAction(base, { type: "ACCEPT", side: "PROFESSIONAL", version: 1 });
    expect(r).toMatchObject({ ok: true, book: true, next: { status: "CONFIRMED" } });
  });

  it("refuses a stale version, an expired offer, a closed offer and a salon confirmation", () => {
    expect(applyOfferAction({ ...base, currentVersion: 2 }, { type: "ACCEPT", side: "PROFESSIONAL", version: 1 })).toMatchObject({ ok: false, code: "STALE_VERSION" });
    expect(applyOfferAction({ ...base, expiresAt: new Date(Date.now() - 1000) }, { type: "ACCEPT", side: "PROFESSIONAL", version: 1 })).toMatchObject({ ok: false, code: "OFFER_EXPIRED" });
    expect(applyOfferAction({ ...base, status: "DECLINED" }, { type: "COUNTER", side: "SALON" })).toMatchObject({ ok: false, code: "OFFER_CLOSED" });
    expect(applyOfferAction({ ...base, status: "AGREED", proAcceptedVersion: 1 }, { type: "CONFIRM", side: "SALON", version: 1 })).toMatchObject({ ok: false, code: "NOT_ALLOWED" });
    expect(applyOfferAction(base, { type: "WITHDRAW", side: "PROFESSIONAL" })).toMatchObject({ ok: false, code: "NOT_ALLOWED" });
  });

  it("does not let a side accept its own proposal twice", () => {
    expect(applyOfferAction(base, { type: "ACCEPT", side: "SALON", version: 1 })).toMatchObject({ ok: false, code: "NOT_YOUR_MOVE" });
  });

  it("lets a decline happen after expiry and reopens an agreed offer on a new counter", () => {
    expect(applyOfferAction({ ...base, expiresAt: new Date(0) }, { type: "DECLINE", side: "PROFESSIONAL" })).toMatchObject({ ok: true, next: { status: "DECLINED" } });
    const agreed: RecruitOfferState = { ...base, status: "AGREED", proAcceptedVersion: 1 };
    expect(applyOfferAction(agreed, { type: "COUNTER", side: "SALON" })).toMatchObject({ ok: true, next: { status: "OPEN", currentVersion: 2, salonAcceptedVersion: 2, proAcceptedVersion: null } });
  });
});

describe("terms", () => {
  it("computes payable hours and validates shifts", () => {
    expect(payableHours(shift())).toBe(5);
    expect(payableHours(shift({ breakMinutes: 30 }))).toBe(4.5);
    expect(recruitShiftTermsSchema.safeParse({ kind: "SHIFT", date: "2026-12-05", startTime: "15:00", endTime: "10:00", totalPaise: 1 }).success).toBe(false);
    expect(recruitShiftTermsSchema.safeParse({ kind: "SHIFT", date: "2026-12-05", startTime: "10:00", endTime: "10:20", totalPaise: 1 }).success).toBe(false);
    expect(recruitShiftTermsSchema.safeParse({ kind: "SHIFT", date: "2026-12-05", startTime: "10:00", endTime: "15:00", reportingTime: "10:30", totalPaise: 1 }).success).toBe(false);
  });

  it("describes and diffs versions", () => {
    expect(termsLine(shift())).toBe("Sat 5 Dec, 10 AM – 3 PM (5 h) · ₹1,000 guaranteed");
    expect(termsDiff(shift(), shift({ startTime: "11:00", endTime: "16:00", totalPaise: 125_000 }))).toEqual(["endTime", "startTime", "totalPaise"]);
  });

  it("checks job post pay range", () => {
    const ok = { title: "Stylist", profession: "HAIR_STYLIST", employmentType: "FULL_TIME", description: "Cut and colour", payMinPaise: 2_000_000, payMaxPaise: 3_000_000, payUnit: "MONTH", vacancies: 2 };
    expect(recruitJobPostSchema.safeParse(ok).success).toBe(true);
    expect(recruitJobPostSchema.safeParse({ ...ok, payMaxPaise: 1 }).success).toBe(false);
  });

  it("detects overlaps with half-open intervals", () => {
    const d = (h: number) => new Date(Date.UTC(2026, 11, 5, h));
    expect(intervalsOverlap(d(10), d(15), d(14), d(18))).toBe(true);
    expect(intervalsOverlap(d(10), d(15), d(15), d(18))).toBe(false);
  });

  it("maps employment types to inbox categories", () => {
    expect(categoryForEmployment("SHIFT")).toBe("INSTANT_HIRING");
    expect(categoryForEmployment("PART_TIME")).toBe("PART_TIME");
    expect(categoryForEmployment("FREELANCE")).toBe("FREELANCERS");
    expect(categoryForEmployment("FULL_TIME")).toBe("RECRUITMENT");
  });
});

describe("availability badges", () => {
  const now = new Date("2026-12-02T06:00:00Z"); // Wed 11:30 IST
  const p = { availability: "AVAILABLE_NOW" as const, availabilitySetAt: new Date(now.getTime() - 3_600_000), availableUntil: null, openToFullTime: true };
  it("shows a fresh status, the next shift and full-time openness", () => {
    const b = availabilityBadges(p, new Date("2026-12-03T04:30:00Z"), now);
    expect(b.map((x) => x.kind)).toEqual(["AVAILABLE_NOW", "NEXT_SHIFT", "OPEN_TO_FULL_TIME"]);
  });
  it("expires stale statuses", () => {
    expect(availabilityBadges({ ...p, availabilitySetAt: new Date(now.getTime() - 5 * 3_600_000) }, null, now)[0].kind).toBe("UNAVAILABLE");
    expect(availabilityBadges({ ...p, availability: "TODAY", availabilitySetAt: new Date("2026-12-01T06:00:00Z") }, null, now)[0].kind).toBe("UNAVAILABLE");
    expect(availabilityBadges({ ...p, availability: "TOMORROW", availabilitySetAt: new Date("2026-12-01T06:00:00Z") }, null, now)[0].kind).toBe("TODAY");
    expect(availabilityBadges({ ...p, availability: "THIS_WEEKEND", availabilitySetAt: new Date("2026-12-01T06:00:00Z") }, null, now)[0].kind).toBe("THIS_WEEKEND");
  });
});

describe("risk screening", () => {
  it("flags advance-payment demands, phishing and abuse", () => {
    expect(screenRecruitMessage("Pay ₹500 registration fee to confirm the job").flags).toContain("ADVANCE_PAYMENT");
    expect(screenRecruitMessage("pehle 1000 advance payment bhejo").flags).toContain("ADVANCE_PAYMENT");
    expect(screenRecruitMessage("Please share the OTP you received").flags).toContain("PHISHING");
    expect(screenRecruitMessage("KYC update needed http://bit.ly/abc").flags).toContain("PHISHING");
    expect(screenRecruitMessage("send me your nude photos").flags).toContain("HARASSMENT");
  });
  it("leaves normal recruitment talk alone", () => {
    for (const s of ["Is this job still available?", "Can we discuss the salary?", "Payment will be made after the shift by UPI", "Come at 10 for the interview"])
      expect(screenRecruitMessage(s).flags).toEqual([]);
  });
});

describe("shift suggestion extraction", () => {
  const now = new Date("2026-12-02T06:00:00Z"); // Wednesday
  it("reads a time range, amount and day", () => {
    expect(extractShiftSuggestion("Can you do Saturday 10 to 3 for 1000?", now)).toMatchObject({ date: "2026-12-05", startTime: "10:00", endTime: "15:00", totalPaise: 100_000 });
    expect(extractShiftSuggestion("I can do 11-4 for ₹1,250 tomorrow", now)).toMatchObject({ date: "2026-12-03", startTime: "11:00", endTime: "16:00", totalPaise: 125_000 });
    expect(extractShiftSuggestion("10am to 6pm today", now)).toMatchObject({ date: "2026-12-02", startTime: "10:00", endTime: "18:00", totalPaise: null });
  });
  it("returns null without a time range", () => {
    expect(extractShiftSuggestion("Is accommodation provided?", now)).toBeNull();
  });
});
