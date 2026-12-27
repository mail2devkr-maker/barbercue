import {
  TIP_COPY,
  TIP_SETTLEMENT_LABEL,
  TIP_STATUS_LABEL,
  buildTipUpiUri,
  formatTip,
  maskVpa,
  payCommissionRuleSchema,
  payCouponSchema,
  rupeesToPaise,
  splitTip,
  splitTipPaise,
  tipCreateOrderSchema,
  tipDestinationDecisionSchema,
  tipPlatformConfigSchema,
  tipText,
} from "../index";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("tip money rules", () => {
  it("splits so that the parts always add up", () => {
    expect(splitTipPaise(10000, [1, 1, 1])).toEqual([3334, 3333, 3333]);
    expect(splitTipPaise(18000, [30000, 70000, 20000])).toEqual([4500, 10500, 3000]);
    expect(splitTipPaise(100, [0, 0])).toEqual([50, 50]);
    expect(splitTipPaise(0, [1, 2])).toEqual([0, 0]);
    expect(splitTipPaise(5, [])).toEqual([]);
    for (let total = 1; total < 400; total += 7)
      for (const w of [[1], [3, 5, 7], [1, 1, 1, 1, 1, 1, 1], [0, 9], [33333, 1, 66666]]) {
        const parts = splitTipPaise(total, w);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
        expect(parts.every((p) => Number.isInteger(p) && p >= 0)).toBe(true);
      }
    expect(() => splitTipPaise(1.5, [1])).toThrow();
    expect(() => splitTipPaise(10, [-1, 2])).toThrow();
  });

  it("splits equally or by service price, for the chosen people only", () => {
    const people = [{ staffId: A, servicePaise: 30000 }, { staffId: B, servicePaise: 70000 }];
    expect(splitTip(10000, people, "EQUAL").map((p) => p.amountPaise)).toEqual([5000, 5000]);
    expect(splitTip(10000, people, "BY_SERVICE_VALUE").map((p) => p.amountPaise)).toEqual([3000, 7000]);
  });

  it("reads and writes rupees", () => {
    expect(rupeesToPaise("75")).toBe(7500);
    expect(rupeesToPaise(" 75.5 ")).toBe(7550);
    for (const bad of ["", "-5", "1e3", "7.555", "₹50"]) expect(rupeesToPaise(bad)).toBeNull();
    expect(formatTip(5000)).toBe("₹50");
    expect(formatTip(5050)).toBe("₹50.50");
  });
});

describe("tip inputs", () => {
  it("needs people and amounts, once each", () => {
    expect(tipCreateOrderSchema.safeParse({}).success).toBe(false);
    expect(tipCreateOrderSchema.safeParse({ allocations: [{ staffId: A, amountPaise: 5000 }] }).success).toBe(true);
    expect(tipCreateOrderSchema.safeParse({ allocations: [{ staffId: A, amountPaise: 5000 }, { staffId: A, amountPaise: 5000 }] }).success).toBe(false);
    expect(tipCreateOrderSchema.safeParse({ allocations: [{ staffId: A, amountPaise: 50.5 }] }).success).toBe(false);
    expect(tipCreateOrderSchema.safeParse({ splitMode: "EQUAL", totalPaise: 5000 }).success).toBe(false);
    expect(tipCreateOrderSchema.safeParse({ splitMode: "EQUAL", totalPaise: 5000, staffIds: [A, B] }).success).toBe(true);
  });

  it("keeps links and markup out of messages", () => {
    const tip = { allocations: [{ staffId: A, amountPaise: 5000 }] };
    expect(tipCreateOrderSchema.safeParse({ ...tip, message: "बहुत बढ़िया!" }).success).toBe(true);
    for (const message of ["<b>hi</b>", "see https://x.test", "x".repeat(201)]) expect(tipCreateOrderSchema.safeParse({ ...tip, message }).success).toBe(false);
  });

  it("asks for a reason whenever an account is refused, and keeps limits in order", () => {
    expect(tipDestinationDecisionSchema.safeParse({ action: "VERIFY" }).success).toBe(true);
    expect(tipDestinationDecisionSchema.safeParse({ action: "REJECT" }).success).toBe(false);
    const c = { enabled: true, providerEnabled: true, directUpiEnabled: false, combinedCheckoutEnabled: false, minPaise: 5000, maxPaise: 1000, suggestedPaise: [2000], tipWindowDays: 60 };
    expect(tipPlatformConfigSchema.safeParse(c).success).toBe(false);
  });

  it("never lets a commission or a coupon be set up for tips", () => {
    const now = new Date().toISOString();
    expect(payCommissionRuleSchema.safeParse({ purpose: "STAFF_TIP", scopeType: "PLATFORM", bps: 100, flatPaise: 0, effectiveFrom: now }).error?.issues.some((i) => i.message.includes("Tips"))).toBe(true);
    expect(payCouponSchema.safeParse({ code: "TIPS10", purposes: ["STAFF_TIP"] }).error?.issues.some((i) => i.message.includes("Tips"))).toBe(true);
  });
});

describe("tip details shown to people", () => {
  it("hides a UPI ID but keeps it recognisable", () => {
    expect(maskVpa("rahul.k@okaxis")).toBe("ra•••@okaxis");
  });

  it("builds an exact UPI request", () => {
    const u = new URL(buildTipUpiUri({ vpa: "rahul.k@okaxis", name: "Rahul Kumar", amountPaise: 5050, reference: "TIP7KQ2M9XP" }));
    expect(Object.fromEntries(u.searchParams)).toEqual({ pa: "rahul.k@okaxis", pn: "Rahul Kumar", tr: "TIP7KQ2M9XP", tn: "FastQue tip", am: "50.50", cu: "INR" });
    expect(buildTipUpiUri({ vpa: "rahul.k@okaxis", name: "Rahul" })).not.toContain("am=");
    expect(() => buildTipUpiUri({ vpa: "x@y&pa=evil@bank", name: "R" })).toThrow();
  });

  it("has every line in both languages", () => {
    for (const v of [...Object.values(TIP_COPY), ...Object.values(TIP_STATUS_LABEL), ...Object.values(TIP_SETTLEMENT_LABEL)]) {
      expect(v.en).toBeTruthy();
      expect(v.hi).toMatch(/[\u0900-\u097F]/);
    }
    expect(tipText("amountRange", "en", { min: "₹10", max: "₹5,000" })).toBe("Enter an amount between ₹10 and ₹5,000.");
  });
});
