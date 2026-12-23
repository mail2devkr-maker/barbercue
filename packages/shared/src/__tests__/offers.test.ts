import {
  describeOfferSchedule,
  offerHasSchedule,
  offerScheduleApplies,
  createOfferSchema,
  offerListQuerySchema,
  offerPreviewSchema,
  publicOfferQuerySchema,
  bestVisitOffer,
  visitOffersAt,
  visitOfferSavingPaise,
  type VisitOfferDto,
} from "../offers";

const serviceA = "550e8400-e29b-41d4-a716-446655440000";
const serviceB = "550e8400-e29b-41d4-a716-446655440001";

const validOffer = {
  kind: "DAILY_DEAL",
  title: "Weekday cut",
  discountType: "PERCENT",
  discountValue: 10,
  audience: "ALL",
  validFrom: "2026-10-19T00:00:00.000Z",
  validTo: "2026-10-20T00:00:00.000Z",
  serviceIds: [serviceA],
};

describe("offer booking rules", () => {
  it("accepts minimum spend, a percentage cap and Happy Hours", () => {
    expect(
      createOfferSchema.parse({
        ...validOffer,
        minimumBookingAmount: 500,
        maximumDiscountAmount: 150,
        applicableDays: [1, 2, 3, 4, 5],
        dailyStartTime: "14:00",
        dailyEndTime: "17:00",
      }),
    ).toMatchObject({ applicableDays: [1, 2, 3, 4, 5], dailyStartTime: "14:00" });
    expect(createOfferSchema.parse(validOffer).applicableDays).toEqual([]);
  });

  it("rejects half a time window, a backwards window, a cap on a flat offer and duplicate days", () => {
    expect(createOfferSchema.safeParse({ ...validOffer, dailyStartTime: "14:00" }).success).toBe(false);
    expect(createOfferSchema.safeParse({ ...validOffer, dailyStartTime: "17:00", dailyEndTime: "14:00" }).success).toBe(false);
    expect(createOfferSchema.safeParse({ ...validOffer, dailyStartTime: "25:00", dailyEndTime: "26:00" }).success).toBe(false);
    expect(createOfferSchema.safeParse({ ...validOffer, discountType: "FLAT", discountValue: 50, maximumDiscountAmount: 40 }).success).toBe(false);
    expect(createOfferSchema.safeParse({ ...validOffer, applicableDays: [1, 1] }).success).toBe(false);
  });

  it("applies the schedule start-inclusive, end-exclusive, on the chosen days", () => {
    const schedule = { applicableDays: [1, 2, 3, 4, 5], dailyStartTime: "14:00", dailyEndTime: "17:00" };
    expect(offerScheduleApplies(schedule, 2, 14 * 60)).toBe(true);
    expect(offerScheduleApplies(schedule, 2, 17 * 60)).toBe(false);
    expect(offerScheduleApplies(schedule, 6, 15 * 60)).toBe(false);
    expect(offerScheduleApplies({ applicableDays: [], dailyStartTime: null, dailyEndTime: null }, 0, 0)).toBe(true);
    expect(describeOfferSchedule(schedule)).toBe("Mon–Fri, 14:00–17:00");
    expect(describeOfferSchedule({ applicableDays: [0, 6], dailyStartTime: null, dailyEndTime: null })).toBe("Sun, Sat");
  });
});

describe("offers shared contracts", () => {
  it("accepts a valid provider-free draft and defaults the per-customer cap", () => {
    expect(createOfferSchema.parse(validOffer)).toMatchObject({
      kind: "DAILY_DEAL",
      perCustomerLimit: 1,
      serviceIds: [serviceA],
    });
  });

  it("rejects invalid percentage, reversed dates, duplicate services and missing inactive days", () => {
    expect(
      createOfferSchema.safeParse({ ...validOffer, discountValue: 101 })
        .success,
    ).toBe(false);
    expect(
      createOfferSchema.safeParse({
        ...validOffer,
        validTo: validOffer.validFrom,
      }).success,
    ).toBe(false);
    expect(
      createOfferSchema.safeParse({
        ...validOffer,
        serviceIds: [serviceA, serviceA],
      }).success,
    ).toBe(false);
    expect(
      createOfferSchema.safeParse({ ...validOffer, audience: "INACTIVE" })
        .success,
    ).toBe(false);
  });

  it("requires unique non-empty service ids for preview", () => {
    expect(
      offerPreviewSchema.safeParse({ serviceIds: [serviceA] }).success,
    ).toBe(true);
    expect(offerPreviewSchema.safeParse({ serviceIds: [] }).success).toBe(
      false,
    );
    expect(
      offerPreviewSchema.safeParse({ serviceIds: [serviceA, serviceA] })
        .success,
    ).toBe(false);
  });

  it("accepts computed expired status for owner history and validates public filters", () => {
    expect(
      offerListQuerySchema.parse({ status: "EXPIRED", limit: "10" }),
    ).toMatchObject({ status: "EXPIRED", limit: 10 });
    expect(
      publicOfferQuerySchema.safeParse({ service: serviceB, limit: "50" })
        .success,
    ).toBe(true);
    expect(
      publicOfferQuerySchema.parse({ countryCode: "in", citySlug: "jharsuguda" }),
    ).toMatchObject({ countryCode: "IN", citySlug: "jharsuguda" });
    expect(
      createOfferSchema.safeParse({ ...validOffer, serviceIds: [] }).success,
    ).toBe(true);
  });
});

describe("shop offers on a whole visit", () => {
  const cut = { id: "cut", price: 300 };
  const spa = { id: "spa", price: 700 };
  const visitOffer = (over: Partial<VisitOfferDto> = {}): VisitOfferDto => ({
    id: "o1", title: "20% off", discountType: "PERCENT", discountValue: 20, serviceIds: [],
    minimumBookingAmount: null, maximumDiscountAmount: null, perCustomerLimit: 1,
    applicableDays: [], dailyStartTime: null, dailyEndTime: null, ...over,
  });

  it("discounts only covered services, and caps a percentage for the visit as a whole", () => {
    expect(visitOfferSavingPaise(visitOffer({ serviceIds: ["cut"] }), [cut, spa])).toBe(6000);
    expect(visitOfferSavingPaise(visitOffer({ maximumDiscountAmount: 150 }), [cut, spa])).toBe(15000);
  });

  it("takes a flat amount once per visit, never more than the covered services cost", () => {
    const flat = visitOffer({ discountType: "FLAT", discountValue: 100 });
    expect(visitOfferSavingPaise(flat, [cut, spa])).toBe(10000);
    expect(visitOfferSavingPaise({ ...flat, discountValue: 500, serviceIds: ["cut"] }, [cut, spa])).toBe(30000);
  });

  it("judges the minimum spend on the complete bill", () => {
    const min = visitOffer({ minimumBookingAmount: 1000 });
    expect(visitOfferSavingPaise(min, [spa])).toBe(0);
    expect(visitOfferSavingPaise(min, [cut, spa])).toBe(20000);
  });

  it("keeps an offer to its days and hours in the shop's time, and never promises it without a time", () => {
    const weekdays = visitOffer({ applicableDays: [1, 2, 3, 4, 5], dailyStartTime: "14:00", dailyEndTime: "17:00" });
    const at = (iso: string | null) => visitOffersAt([weekdays], iso, "Asia/Kolkata").length;
    expect(at("2026-10-27T09:30:00Z")).toBe(1); // Tue 15:00
    expect(at("2026-10-27T12:30:00Z")).toBe(0); // Tue 18:00
    expect(at("2026-10-31T09:30:00Z")).toBe(0); // Sat 15:00
    expect(at(null)).toBe(0);
    expect(visitOffersAt([visitOffer()], null, null)).toHaveLength(1);
  });

  it("gives a visit the one offer that saves most, or none", () => {
    const flat = visitOffer({ id: "o2", discountType: "FLAT", discountValue: 100 });
    expect(bestVisitOffer([visitOffer(), flat], [cut])).toMatchObject({ offer: { id: "o2" }, saving: 100 });
    expect(bestVisitOffer([visitOffer(), flat], [cut, spa])).toMatchObject({ offer: { id: "o1" }, saving: 200 });
    expect(bestVisitOffer([visitOffer({ serviceIds: ["other"] })], [cut])).toBeNull();
  });
});

describe("all seven days ticked", () => {
  const everyDay = { applicableDays: [0, 1, 2, 3, 4, 5, 6], dailyStartTime: null, dailyEndTime: null };

  it("is the same as no day rule", () => {
    expect(offerHasSchedule(everyDay)).toBe(false);
    expect(describeOfferSchedule(everyDay)).toBeNull();
  });

  it("keeps a daily time window, and six days are still a rule", () => {
    const window = { ...everyDay, dailyStartTime: "14:00", dailyEndTime: "17:00" };
    expect(offerHasSchedule(window)).toBe(true);
    expect(describeOfferSchedule(window)).toBe("14:00–17:00");
    expect(offerHasSchedule({ ...everyDay, applicableDays: [0, 1, 2, 3, 4, 5] })).toBe(true);
  });
});
