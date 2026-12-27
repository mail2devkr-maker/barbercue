import { z } from "zod";
import { upiPayeeNameSchema, upiVpaSchema } from "./upi";

// FastQue Digital Tips. One tipping engine, three customer entry points (bill payment, invoice QR,
// customer dashboard). See docs/tips/.
//
// Rules kept everywhere:
// - Amounts are integer paise and are re-checked on the server.
// - A tip belongs to the person who did the work, as recorded when the visit was completed.
// - A tip is never salon revenue, never carries a FastQue commission, never takes a coupon.
// - "Confirmed" comes only from the payment provider (through FastQue Pay). A direct UPI payment is
//   never confirmed by FastQue: it stays "unverified" and is always shown separately.
// - Nothing is preselected and nobody is asked twice.
// - Off by default: TIPS_ENABLED on the server, then the platform, the salon and the staff member.

const values = <T extends Record<string, string>>(o: T) => Object.values(o) as [T[keyof T], ...T[keyof T][]];

export const TIPS_PATH = "tips";

// ---------------------------------------------------------------- enums

export const TipPaymentStatus = {
  CREATED: "CREATED",
  INITIATED: "INITIATED",
  PENDING: "PENDING",
  CONFIRMED: "CONFIRMED",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
  EXPIRED: "EXPIRED",
  UNVERIFIED: "UNVERIFIED",
  PARTIALLY_REFUNDED: "PARTIALLY_REFUNDED",
  REFUNDED: "REFUNDED",
  REVERSED: "REVERSED",
} as const;
export type TipPaymentStatus = (typeof TipPaymentStatus)[keyof typeof TipPaymentStatus];
export const TIP_PAYMENT_STATUSES = values(TipPaymentStatus);

export const TipSettlementStatus = {
  NOT_APPLICABLE: "NOT_APPLICABLE",
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  SETTLED: "SETTLED",
  FAILED: "FAILED",
  REVERSED: "REVERSED",
} as const;
export type TipSettlementStatus = (typeof TipSettlementStatus)[keyof typeof TipSettlementStatus];
export const TIP_SETTLEMENT_STATUSES = values(TipSettlementStatus);

export const TipChannel = { CHECKOUT: "CHECKOUT", INVOICE_QR: "INVOICE_QR", DASHBOARD: "DASHBOARD" } as const;
export type TipChannel = (typeof TipChannel)[keyof typeof TipChannel];
export const TIP_CHANNELS = values(TipChannel);

/** PROVIDER = tracked through FastQue Pay. DIRECT_UPI = straight to the person's own UPI ID, unverified. */
export const TipMethod = { PROVIDER: "PROVIDER", DIRECT_UPI: "DIRECT_UPI" } as const;
export type TipMethod = (typeof TipMethod)[keyof typeof TipMethod];

export const TipDestinationStatus = {
  PENDING: "PENDING",
  VERIFIED: "VERIFIED",
  REJECTED: "REJECTED",
  DISABLED: "DISABLED",
  VERIFICATION_REQUIRED: "VERIFICATION_REQUIRED",
} as const;
export type TipDestinationStatus = (typeof TipDestinationStatus)[keyof typeof TipDestinationStatus];

export const TipSplitMode = { INDIVIDUAL: "INDIVIDUAL", EQUAL: "EQUAL", BY_SERVICE_VALUE: "BY_SERVICE_VALUE" } as const;
export type TipSplitMode = (typeof TipSplitMode)[keyof typeof TipSplitMode];

export const TipDisputeStatus = { OPEN: "OPEN", IN_REVIEW: "IN_REVIEW", RESOLVED: "RESOLVED", REJECTED: "REJECTED" } as const;
export type TipDisputeStatus = (typeof TipDisputeStatus)[keyof typeof TipDisputeStatus];
export const TipDisputeReason = {
  WRONG_PERSON: "WRONG_PERSON",
  NOT_RECEIVED: "NOT_RECEIVED",
  WRONG_AMOUNT: "WRONG_AMOUNT",
  DUPLICATE: "DUPLICATE",
  ACCOUNT_PROBLEM: "ACCOUNT_PROBLEM",
  OTHER: "OTHER",
} as const;
export type TipDisputeReason = (typeof TipDisputeReason)[keyof typeof TipDisputeReason];

export const TipAdjustmentKind = { CHARGEBACK: "CHARGEBACK", CORRECTION: "CORRECTION" } as const;
export type TipAdjustmentKind = (typeof TipAdjustmentKind)[keyof typeof TipAdjustmentKind];

export const TipErrorCode = {
  DISABLED: "TIPS_DISABLED",
  NOT_FOUND: "TIP_NOT_FOUND",
  FORBIDDEN: "TIP_FORBIDDEN",
  INVALID: "TIP_INVALID",
  INVALID_STATE: "TIP_INVALID_STATE",
  NOT_ELIGIBLE: "TIP_NOT_ELIGIBLE",
  STAFF_NOT_READY: "TIP_STAFF_NOT_READY",
  LINK_INVALID: "TIP_LINK_INVALID",
  LINK_EXPIRED: "TIP_LINK_EXPIRED",
  DUPLICATE: "TIP_DUPLICATE",
  IDEMPOTENCY_KEY_REQUIRED: "TIP_IDEMPOTENCY_KEY_REQUIRED",
  SELF_APPROVAL: "TIP_SELF_APPROVAL",
  QR_UNREADABLE: "TIP_QR_UNREADABLE",
} as const;

// ---------------------------------------------------------------- limits

/** Hard limits. The platform settings can only be stricter. */
export const TIP_HARD_MIN_PAISE = 100;
export const TIP_HARD_MAX_PAISE = 10_00_000;
export const TIP_DEFAULT_SUGGESTED_PAISE = [2000, 5000, 10000, 20000] as const;
export const TIP_MESSAGE_MAX = 200;
/** Money received that counts as a confirmed tip (less what was given back). */
export const TIP_CONFIRMED_STATUSES: readonly TipPaymentStatus[] = ["CONFIRMED", "PARTIALLY_REFUNDED"];
/** Not finished yet: the customer may still be paying. */
export const TIP_OPEN_STATUSES: readonly TipPaymentStatus[] = ["CREATED", "INITIATED", "PENDING"];

// ---------------------------------------------------------------- money rules (pure)

/**
 * Splits `total` over `weights` in whole paise. The parts always add up to `total` exactly: every
 * part is rounded down, and the paise left over go to the largest remainders (first one wins a tie).
 */
export function splitTipPaise(total: number, weights: readonly number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("total must be a whole number of paise");
  if (weights.length === 0) return [];
  if (weights.some((w) => !Number.isFinite(w) || w < 0)) throw new Error("weights must be zero or more");
  const sum = weights.reduce((a, b) => a + b, 0);
  const w = sum > 0 ? weights : weights.map(() => 1);
  const s = sum > 0 ? sum : weights.length;
  const exact = w.map((x) => (total * x) / s);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) parts[order[k].i]++;
  return parts;
}

export interface TipSplitPerson {
  staffId: string;
  /** What this person's services cost, for a split by service value. */
  servicePaise: number;
}

/** One total shared by the chosen people. */
export function splitTip(totalPaise: number, people: readonly TipSplitPerson[], mode: "EQUAL" | "BY_SERVICE_VALUE"): Array<{ staffId: string; amountPaise: number }> {
  const parts = splitTipPaise(totalPaise, people.map((p) => (mode === "EQUAL" ? 1 : p.servicePaise)));
  return people.map((p, i) => ({ staffId: p.staffId, amountPaise: parts[i] }));
}

/** Rupees typed by a person ("75", "75.50") to paise; null when it is not an amount. */
export function rupeesToPaise(text: string): number | null {
  const m = /^\s*(\d{1,6})(?:\.(\d{1,2}))?\s*$/.exec(text);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}

/** ₹50, or ₹50.50 when there are paise. */
export function formatTip(paise: number): string {
  const whole = paise % 100 === 0;
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

// ---------------------------------------------------------------- UPI (direct, never verified)

/** "ra•••@okaxis": enough to recognise one's own account, never enough to pay it. */
export function maskVpa(vpa: string): string {
  const [name = "", bank = ""] = vpa.split("@");
  return `${name.slice(0, 2)}${"•".repeat(3)}@${bank}`;
}

/** Static when no amount is given (a person's own QR); otherwise for one exact tip. */
export function buildTipUpiUri(input: { vpa: string; name: string; amountPaise?: number; reference?: string }): string {
  const fields: Record<string, string> = { pa: upiVpaSchema.parse(input.vpa), pn: upiPayeeNameSchema.parse(input.name) };
  if (input.reference) {
    if (!/^[A-Za-z0-9]{4,35}$/.test(input.reference)) throw new Error("bad UPI reference");
    fields.tr = input.reference;
  }
  fields.tn = "FastQue tip";
  if (input.amountPaise !== undefined) fields.am = (input.amountPaise / 100).toFixed(2);
  fields.cu = "INR";
  return `upi://pay?${Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

// ---------------------------------------------------------------- input schemas

const uuid = z.string().uuid();
const paise = z.number().int().min(TIP_HARD_MIN_PAISE).max(TIP_HARD_MAX_PAISE);
const suggested = z.array(paise).min(1).max(6).refine((a) => new Set(a).size === a.length, "Each amount can be listed once.");
/** Plain words only: no control characters or links. */
const plainText = (max: number) =>
  z.string().trim().max(max)
    .refine((v) => !/[\u0000-\u001f\u007f<>]/.test(v), "Please use plain text.")
    .refine((v) => !/(https?:|www\.)/i.test(v), "Links are not allowed here.");

export const tipCreateOrderSchema = z
  .object({
    method: z.enum(values(TipMethod)).default("PROVIDER"),
    splitMode: z.enum(values(TipSplitMode)).default("INDIVIDUAL"),
    /** INDIVIDUAL: an amount per person. */
    allocations: z.array(z.object({ staffId: uuid, amountPaise: paise })).max(12).optional(),
    /** EQUAL / BY_SERVICE_VALUE: one total for the chosen people; the server works out the parts. */
    totalPaise: paise.optional(),
    staffIds: z.array(uuid).max(12).optional(),
    message: plainText(TIP_MESSAGE_MAX).optional(),
    anonymous: z.boolean().default(false),
    /** The name the staff member sees, for guests and for customers who want one. */
    displayName: plainText(60).optional(),
    /** The customer saw "you already tipped" and means it. */
    additional: z.boolean().default(false),
    /** Pay the open bill of this visit in the same payment. */
    includeBill: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.splitMode === "INDIVIDUAL") {
      const a = v.allocations ?? [];
      if (!a.length) ctx.addIssue({ code: "custom", path: ["allocations"], message: "Choose at least one person." });
      if (new Set(a.map((x) => x.staffId)).size !== a.length) ctx.addIssue({ code: "custom", path: ["allocations"], message: "Each person can be listed once." });
    } else {
      if (v.totalPaise === undefined) ctx.addIssue({ code: "custom", path: ["totalPaise"], message: "Enter the tip." });
      if (!v.staffIds?.length) ctx.addIssue({ code: "custom", path: ["staffIds"], message: "Choose at least one person." });
      if (new Set(v.staffIds).size !== (v.staffIds?.length ?? 0)) ctx.addIssue({ code: "custom", path: ["staffIds"], message: "Each person can be listed once." });
    }
  });
export type TipCreateOrderInput = z.infer<typeof tipCreateOrderSchema>;

/** How a guest reached the page: the QR at the counter while paying, or the one on the bill. Only used in reports. */
export const tipLinkChannelSchema = z.enum(["CHECKOUT", "INVOICE_QR"]).default("INVOICE_QR");

/** "I have paid" after a direct UPI payment. The reference is a hint for the staff member, not proof. */
export const tipReportDirectSchema = z.object({ utr: z.string().trim().regex(/^[A-Za-z0-9]{6,30}$/).optional() });
export type TipReportDirectInput = z.infer<typeof tipReportDirectSchema>;

export const tipDestinationSchema = z.object({
  holderName: upiPayeeNameSchema,
  vpa: upiVpaSchema,
});
export type TipDestinationInput = z.infer<typeof tipDestinationSchema>;

export const tipStaffSettingsSchema = z.object({ enabled: z.boolean(), showPhoto: z.boolean().optional() });
export type TipStaffSettingsInput = z.infer<typeof tipStaffSettingsSchema>;

export const tipSalonSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  suggestedPaise: suggested.optional(),
  invoiceQrEnabled: z.boolean().optional(),
  remindersEnabled: z.boolean().optional(),
});
export type TipSalonSettingsInput = z.infer<typeof tipSalonSettingsSchema>;

export const tipPlatformConfigSchema = z
  .object({
    enabled: z.boolean(),
    providerEnabled: z.boolean(),
    directUpiEnabled: z.boolean(),
    combinedCheckoutEnabled: z.boolean(),
    minPaise: paise,
    maxPaise: paise,
    suggestedPaise: suggested,
    tipWindowDays: z.number().int().min(1).max(365),
  })
  .refine((c) => c.minPaise <= c.maxPaise, { path: ["maxPaise"], message: "The largest tip must not be below the smallest." });
export type TipPlatformConfigInput = z.infer<typeof tipPlatformConfigSchema>;

export const tipSalonAccessSchema = z.object({ allowed: z.boolean() });

export const tipVisitStaffSchema = z.object({ staffId: uuid, reason: plainText(200).optional() });
export type TipVisitStaffInput = z.infer<typeof tipVisitStaffSchema>;

export const tipDestinationDecisionSchema = z
  .object({
    action: z.enum(["VERIFY", "REJECT", "REQUIRE_VERIFICATION", "DISABLE"]),
    note: plainText(300).optional(),
    /** The provider's own id for this person's verified account; needed for tracked tips. */
    providerAccountId: z.string().regex(/^acc_[A-Za-z0-9]{6,40}$/).optional(),
  })
  .refine((v) => v.action === "VERIFY" || !!v.note, { path: ["note"], message: "Write the reason." });
export type TipDestinationDecisionInput = z.infer<typeof tipDestinationDecisionSchema>;

const day = z.string().date();
export const tipReportQuerySchema = z.object({
  from: day.optional(),
  to: day.optional(),
  status: z.enum(TIP_PAYMENT_STATUSES).optional(),
  channel: z.enum(TIP_CHANNELS).optional(),
  q: z.string().trim().max(60).optional(),
  cursor: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type TipReportQuery = z.infer<typeof tipReportQuerySchema>;

export const tipCashSchema = z.object({
  amountPaise: paise,
  receivedOn: day,
  bookingId: uuid.optional(),
  note: plainText(200).optional(),
});
export type TipCashInput = z.infer<typeof tipCashSchema>;

export const tipDisputeSchema = z.object({ reason: z.enum(values(TipDisputeReason)), details: plainText(500).optional() });
export type TipDisputeInput = z.infer<typeof tipDisputeSchema>;
export const tipDisputeDecisionSchema = z.object({ status: z.enum(["IN_REVIEW", "RESOLVED", "REJECTED"]), note: plainText(500) });
export type TipDisputeDecisionInput = z.infer<typeof tipDisputeDecisionSchema>;

export const tipRefundSchema = z.object({
  /** Leave out for everything that can still be refunded. */
  amountPaise: z.number().int().min(100).optional(),
  note: plainText(300).optional(),
});
export type TipRefundInput = z.infer<typeof tipRefundSchema>;

export const tipAdjustmentSchema = z.object({
  kind: z.enum(values(TipAdjustmentKind)),
  /** What to take off (negative) or put back (positive). */
  amountPaise: z.number().int().refine((n) => n !== 0, "Enter an amount."),
  reason: plainText(300).refine((v) => v.length >= 5, "Write the reason."),
});
export type TipAdjustmentInput = z.infer<typeof tipAdjustmentSchema>;
export const tipDecisionSchema = z.object({ approve: z.boolean(), note: plainText(300).optional() });
export const tipNoteSchema = z.object({ note: plainText(300).refine((v) => v.length >= 3, "Write a note.") });

// ---------------------------------------------------------------- DTOs

export interface TipPersonDto {
  staffId: string;
  name: string;
  photoUrl: string | null;
  services: string[];
  servicePaise: number;
  canReceive: boolean;
  methods: TipMethod[];
  /** Tips from this customer for this visit that are confirmed. */
  alreadyTippedPaise: number;
}

/** What a tipping screen needs, whichever of the three ways the customer came in. */
export interface TipVisitDto {
  salonName: string;
  salonId: string;
  completedAt: string;
  invoiceNumber: string | null;
  people: TipPersonDto[];
  suggestedPaise: number[];
  minPaise: number;
  maxPaise: number;
  /** Set when the visit's bill is still open and can be paid together with the tip. */
  bill: { duePaise: number } | null;
  /** Services nobody has been recorded for yet. */
  unassignedServices: string[];
  unavailableReason: string | null;
  signedIn: boolean;
  testMode: boolean;
  history: TipOrderDto[];
}

export interface TipAllocationDto {
  id: string;
  staffId: string;
  staffName: string;
  staffPhotoUrl: string | null;
  services: string[];
  amountPaise: number;
  refundedPaise: number;
  adjustedPaise: number;
  paymentStatus: TipPaymentStatus;
  settlementStatus: TipSettlementStatus;
}

export interface TipOrderDto {
  id: string;
  reference: string;
  channel: TipChannel;
  method: TipMethod;
  status: TipPaymentStatus;
  totalPaise: number;
  billPaise: number;
  currency: string;
  salonName: string;
  bookingId: string | null;
  queueEntryId: string | null;
  invoiceNumber: string | null;
  message: string | null;
  anonymous: boolean;
  allocations: TipAllocationDto[];
  /** The provider's payment id, once there is one. */
  paymentReference: string | null;
  failureReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
  /** Direct UPI only: what to open or scan. */
  upiUri: string | null;
}

export interface TipOrderCreatedDto {
  order: TipOrderDto;
  /** For guests: needed to read or finish this one order. Shown once. */
  accessKey: string | null;
  /** FastQue Pay checkout (PayCheckoutDto) for a tracked tip. */
  checkout: import("./pay").PayCheckoutDto | null;
}

export interface TipDestinationDto {
  id: string;
  version: number;
  status: TipDestinationStatus;
  holderName: string;
  vpaMasked: string;
  providerLinked: boolean;
  /** Entered by the salon and not yet confirmed by the staff member. */
  awaitingStaffConfirmation: boolean;
  submittedBy: "STAFF" | "OWNER";
  reviewNote: string | null;
  createdAt: string;
  activatedAt: string | null;
}

export interface TipStaffAccountDto {
  staffId: string;
  name: string;
  salonId: string;
  salonName: string;
  enabled: boolean;
  showPhoto: boolean;
  /** Every switch above the staff member's own one. */
  salonEnabled: boolean;
  active: TipDestinationDto | null;
  waiting: TipDestinationDto | null;
  history: TipDestinationDto[];
}

export interface TipMoneyRow {
  paise: number;
  count: number;
}

export interface TipTrendPoint {
  /** First day of the period, YYYY-MM-DD in the salon's time zone. */
  date: string;
  paise: number;
  count: number;
}

export interface TipStaffDashboardDto {
  today: TipMoneyRow;
  yesterday: TipMoneyRow;
  week: TipMoneyRow;
  month: TipMoneyRow;
  lifetime: TipMoneyRow;
  customers: number;
  averagePaise: number;
  highestPaise: number;
  pendingPayments: TipMoneyRow;
  pendingSettlement: TipMoneyRow;
  settled: TipMoneyRow;
  settlementFailed: TipMoneyRow;
  failed: TipMoneyRow;
  reversed: TipMoneyRow;
  unverified: TipMoneyRow;
  cash: TipMoneyRow;
  daily: TipTrendPoint[];
  weekly: TipTrendPoint[];
  monthly: TipTrendPoint[];
}

export interface TipStaffRowDto {
  id: string;
  reference: string;
  amountPaise: number;
  netPaise: number;
  createdAt: string;
  confirmedAt: string | null;
  salonName: string;
  bookingId: string | null;
  invoiceNumber: string | null;
  services: string[];
  channel: TipChannel;
  method: TipMethod;
  paymentStatus: TipPaymentStatus;
  settlementStatus: TipSettlementStatus;
  paymentReference: string | null;
  utr: string | null;
  message: string | null;
  customerName: string | null;
  staffAcknowledged: boolean | null;
}

export interface TipCashDto {
  id: string;
  amountPaise: number;
  receivedOn: string;
  bookingId: string | null;
  note: string | null;
  createdAt: string;
}

export interface TipSalonSettingsDto {
  salonId: string;
  allowed: boolean;
  platformEnabled: boolean;
  enabled: boolean;
  suggestedPaise: number[];
  invoiceQrEnabled: boolean;
  remindersEnabled: boolean;
  minPaise: number;
  maxPaise: number;
}

export interface TipOwnerDashboardDto {
  settings: TipSalonSettingsDto;
  confirmed: TipMoneyRow;
  averagePaise: number;
  customers: number;
  eligibleVisits: number;
  tippedVisits: number;
  adoptionPercent: number | null;
  trend: TipTrendPoint[];
  byChannel: Array<{ channel: TipChannel } & TipMoneyRow>;
  byService: Array<{ service: string } & TipMoneyRow>;
  byBranch: Array<{ salonId: string; salonName: string } & TipMoneyRow>;
  pendingSettlementPaise: number;
  settledPaise: number;
  settlementProblems: number;
  /** Alphabetical, without amounts: FastQue does not rank staff by tips. */
  staff: Array<{ staffId: string; name: string; enabled: boolean; destinationStatus: TipDestinationStatus | "NONE"; awaitingStaffConfirmation: boolean }>;
}

export interface TipAdminOverviewDto {
  from: string;
  to: string;
  testMode: boolean;
  confirmed: TipMoneyRow;
  averagePaise: number;
  salonsAllowed: number;
  salonsEnabled: number;
  staffVerified: number;
  staffActive: number;
  destinationsWaiting: number;
  eligibleVisits: number;
  tippedVisits: number;
  adoptionPercent: number | null;
  transactions: number;
  successPercent: number | null;
  failed: number;
  refunded: TipMoneyRow;
  reversed: TipMoneyRow;
  unverified: TipMoneyRow;
  pendingSettlement: TipMoneyRow;
  failedSettlement: TipMoneyRow;
  providerFeesPaise: number;
  qrLinksOpened: number;
  qrLinksIssued: number;
  openDisputes: number;
  openAlerts: number;
  byChannel: Array<{ channel: TipChannel } & TipMoneyRow>;
  byCity: Array<{ city: string } & TipMoneyRow>;
  bySalon: Array<{ salonId: string; salonName: string } & TipMoneyRow>;
  lastReconciliation: { at: string; problems: number } | null;
}

export interface TipPublicConfigDto {
  enabled: boolean;
}

// ---------------------------------------------------------------- wording (English, Hindi)

export type TipLang = "en" | "hi";

export const TIP_QUICK_MESSAGES: ReadonlyArray<Record<TipLang, string>> = [
  { en: "Excellent service!", hi: "बहुत बढ़िया सर्विस!" },
  { en: "Loved my haircut!", hi: "हेयरकट बहुत पसंद आया!" },
  { en: "Thank you for your patience!", hi: "आपके धैर्य के लिए धन्यवाद!" },
  { en: "Amazing experience!", hi: "शानदार अनुभव!" },
  { en: "Keep up the great work!", hi: "ऐसे ही अच्छा काम करते रहें!" },
];

/** Every line of the customer's tipping screens. The app and the website read the same list, so a new language is one more column. */
export const TIP_COPY = {
  title: { en: "Tip your stylist", hi: "अपने स्टाइलिस्ट को टिप दें" },
  invite: { en: "Happy with your service? Tip your stylist.", hi: "सर्विस अच्छी लगी? अपने स्टाइलिस्ट को टिप दें।" },
  optional: { en: "Tipping is your choice. It does not change your bill or your service.", hi: "टिप देना आपकी मर्ज़ी है। इससे आपका बिल या सर्विस नहीं बदलती।" },
  servedBy: { en: "Who served you", hi: "आपको सर्विस किसने दी" },
  backToApp: { en: "You can go back to the FastQue app now.", hi: "अब आप FastQue ऐप में वापस जा सकते हैं।" },
  noTip: { en: "No tip", hi: "टिप नहीं" },
  custom: { en: "Other amount", hi: "दूसरी रकम" },
  customFor: { en: "Other amount in rupees for", hi: "दूसरी रकम रुपये में, इनके लिए:" },
  individually: { en: "Choose for each person", hi: "हर एक के लिए चुनें" },
  equally: { en: "Split equally", hi: "बराबर बाँटें" },
  byService: { en: "Split by service price", hi: "सर्विस की कीमत के हिसाब से बाँटें" },
  totalTip: { en: "Total tip in rupees", hi: "कुल टिप रुपये में" },
  service: { en: "Service bill", hi: "सर्विस का बिल" },
  tip: { en: "Tip for staff", hi: "स्टाफ़ के लिए टिप" },
  pay: { en: "You pay", hi: "आप देंगे" },
  paid: { en: "You paid", hi: "आपने दिए" },
  payBill: { en: "Pay the service bill together with the tip", hi: "टिप के साथ सर्विस का बिल भी चुकाएँ" },
  message: { en: "Add a message (optional)", hi: "संदेश लिखें (ज़रूरी नहीं)" },
  anonymous: { en: "Hide my name from the staff", hi: "स्टाफ़ से मेरा नाम छिपाएँ" },
  yourName: { en: "Your name (optional)", hi: "आपका नाम (ज़रूरी नहीं)" },
  sendTip: { en: "Send tip", hi: "टिप भेजें" },
  payNow: { en: "Pay", hi: "भुगतान करें" },
  directUpi: { en: "Pay straight to their UPI", hi: "सीधे उनके UPI पर भेजें" },
  directNote: {
    en: "This goes straight to the staff member's own UPI account. FastQue cannot check it, so it shows as “not verified”.",
    hi: "यह पैसा सीधे स्टाफ़ के अपने UPI खाते में जाता है। FastQue इसकी जाँच नहीं कर सकता, इसलिए यह “जाँचा नहीं गया” दिखता है।",
  },
  separateNote: { en: "The tip is a separate payment to the staff member. Your service bill is not affected if it fails.", hi: "टिप स्टाफ़ को किया गया अलग भुगतान है। यह असफल हो तो भी आपके सर्विस बिल पर असर नहीं पड़ता।" },
  feeNote: { en: "FastQue takes no share of tips.", hi: "FastQue टिप में से कोई हिस्सा नहीं लेता।" },
  openUpi: { en: "Open UPI app", hi: "UPI ऐप खोलें" },
  iPaid: { en: "I have paid", hi: "मैंने भुगतान कर दिया" },
  checking: { en: "Checking your payment…", hi: "आपका भुगतान जाँचा जा रहा है…" },
  thanks: { en: "Thank you!", hi: "धन्यवाद!" },
  confirmed: { en: "Your tip is paid.", hi: "आपकी टिप का भुगतान हो गया।" },
  reported: { en: "Noted. We told them to look for your payment.", hi: "नोट कर लिया। हमने उन्हें आपका भुगतान देखने को कह दिया है।" },
  failed: { en: "The tip was not paid. Your service bill is not affected.", hi: "टिप का भुगतान नहीं हुआ। आपके सर्विस बिल पर असर नहीं पड़ा।" },
  retry: { en: "Try again", hi: "फिर कोशिश करें" },
  another: { en: "Send another tip", hi: "एक और टिप भेजें" },
  alreadyTipped: { en: "Already tipped", hi: "टिप दी जा चुकी है" },
  duplicate: { en: "You tipped this person a moment ago. Send another tip?", hi: "आपने अभी-अभी इन्हें टिप दी है। क्या एक और टिप भेजनी है?" },
  yesAnother: { en: "Yes, send another", hi: "हाँ, एक और भेजें" },
  cannotReceive: { en: "Cannot receive tips here yet", hi: "अभी यहाँ टिप नहीं ले सकते" },
  unassigned: { en: "The salon has not recorded who did:", hi: "सैलून ने नहीं लिखा कि यह किसने किया:" },
  nobody: { en: "Nobody from this visit can receive a digital tip yet.", hi: "इस विज़िट के किसी भी स्टाफ़ को अभी डिजिटल टिप नहीं भेजी जा सकती।" },
  linkInvalid: { en: "This tipping link is not valid.", hi: "टिप का यह लिंक सही नहीं है।" },
  linkExpired: { en: "This tipping link has expired.", hi: "टिप के इस लिंक का समय निकल गया है।" },
  loadFailed: { en: "Could not load this page. Check your connection and try again.", hi: "यह पेज नहीं खुला। इंटरनेट देखकर फिर कोशिश करें।" },
  amountRange: { en: "Enter an amount between {min} and {max}.", hi: "{min} से {max} के बीच की रकम लिखें।" },
  myTips: { en: "My Tips Given", hi: "मेरी दी हुई टिप" },
  receipt: { en: "Receipt", hi: "रसीद" },
  tipStylist: { en: "Tip Your Stylist", hi: "अपने स्टाइलिस्ट को टिप दें" },
  whoGets: { en: "Who gets what", hi: "किसे कितना" },
  noTipDone: { en: "No problem. Thank you for visiting!", hi: "कोई बात नहीं। आने के लिए धन्यवाद!" },
  scanOrOpen: { en: "Open your UPI app, or scan this code with another phone.", hi: "अपना UPI ऐप खोलें, या दूसरे फ़ोन से यह कोड स्कैन करें।" },
  utr: { en: "UPI reference number (optional)", hi: "UPI रेफ़रेंस नंबर (ज़रूरी नहीं)" },
  cancel: { en: "Cancel", hi: "रद्द करें" },
  oneAtATime: { en: "A direct UPI tip goes to one person at a time.", hi: "सीधे UPI पर टिप एक बार में एक ही व्यक्ति को जाती है।" },
  stillChecking: { en: "We could not confirm the payment yet. If money left your account, it will be confirmed or given back automatically.", hi: "अभी भुगतान पक्का नहीं हो सका। अगर आपके खाते से पैसा कटा है, तो वह अपने आप पक्का होगा या वापस आ जाएगा।" },
  checkAgain: { en: "Check again", hi: "फिर जाँचें" },
  problem: { en: "Report a problem", hi: "समस्या बताएँ" },
  problemSent: { en: "Sent. FastQue will check it and answer here.", hi: "भेज दिया। FastQue जाँच करके यहीं जवाब देगा।" },
  totalGiven: { en: "Total tips given", hi: "अब तक दी हुई कुल टिप" },
  noTipsYet: { en: "Tips you give will be listed here.", hi: "आपकी दी हुई टिप यहाँ दिखेंगी।" },
  loading: { en: "Loading…", hi: "खुल रहा है…" },
  testMode: { en: "Test payments only. No money moves.", hi: "सिर्फ़ टेस्ट भुगतान। पैसा नहीं कटता।" },
} as const satisfies Record<string, Record<TipLang, string>>;
export type TipCopyKey = keyof typeof TIP_COPY;

export function tipText(key: TipCopyKey, lang: TipLang, vars: Record<string, string> = {}): string {
  return TIP_COPY[key][lang].replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}

export const TIP_STATUS_LABEL: Record<TipPaymentStatus, Record<TipLang, string>> = {
  CREATED: { en: "Not paid yet", hi: "अभी भुगतान नहीं हुआ" },
  INITIATED: { en: "Not paid yet", hi: "अभी भुगतान नहीं हुआ" },
  PENDING: { en: "Payment pending", hi: "भुगतान बाक़ी" },
  CONFIRMED: { en: "Paid", hi: "भुगतान हो गया" },
  FAILED: { en: "Failed", hi: "असफल" },
  CANCELLED: { en: "Cancelled", hi: "रद्द" },
  EXPIRED: { en: "Expired", hi: "समय निकल गया" },
  UNVERIFIED: { en: "Not verified", hi: "जाँचा नहीं गया" },
  PARTIALLY_REFUNDED: { en: "Partly refunded", hi: "कुछ रकम वापस" },
  REFUNDED: { en: "Refunded", hi: "रकम वापस" },
  REVERSED: { en: "Reversed", hi: "पलटा गया" },
};

export const TIP_SETTLEMENT_LABEL: Record<TipSettlementStatus, Record<TipLang, string>> = {
  NOT_APPLICABLE: { en: "Not tracked", hi: "ट्रैक नहीं होता" },
  PENDING: { en: "On its way", hi: "रास्ते में" },
  PROCESSING: { en: "With the bank", hi: "बैंक के पास" },
  SETTLED: { en: "In your account", hi: "आपके खाते में" },
  FAILED: { en: "Needs attention", hi: "ध्यान चाहिए" },
  REVERSED: { en: "Taken back", hi: "वापस लिया गया" },
};

export const TIP_CHANNEL_LABEL: Record<TipChannel, string> = {
  CHECKOUT: "Bill payment",
  INVOICE_QR: "Invoice QR",
  DASHBOARD: "Customer account",
};

export const TIP_DISPUTE_REASON_LABEL: Record<TipDisputeReason, { en: string; hi: string }> = {
  WRONG_PERSON: { en: "Wrong person", hi: "गलत व्यक्ति" },
  NOT_RECEIVED: { en: "Money not received", hi: "पैसा नहीं मिला" },
  WRONG_AMOUNT: { en: "Wrong amount", hi: "गलत रकम" },
  DUPLICATE: { en: "Paid twice", hi: "दो बार भुगतान" },
  ACCOUNT_PROBLEM: { en: "Problem with the account", hi: "खाते में समस्या" },
  OTHER: { en: "Something else", hi: "कुछ और" },
};
export const TIP_DISPUTE_STATUS_LABEL: Record<"OPEN" | "IN_REVIEW" | "RESOLVED" | "REJECTED", { en: string; hi: string }> = {
  OPEN: { en: "Sent to FastQue", hi: "FastQue को भेजा गया" },
  IN_REVIEW: { en: "FastQue is checking", hi: "FastQue जाँच रहा है" },
  RESOLVED: { en: "Solved", hi: "हल हो गया" },
  REJECTED: { en: "Closed", hi: "बंद" },
};
