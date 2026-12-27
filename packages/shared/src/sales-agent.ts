import { z } from "zod";
import { LEAD_BUSINESS_CATEGORY_KEYS, LEAD_NEED_KEYS, type LeadNeed } from "./lead-intel";

/**
 * FastQue AI Sales Agent (docs/sales-agent/): talks to salon owners who may be contacted, finds out
 * whether FastQue really helps them, and gives field staff only meetings the owner asked for.
 * The rules that must never depend on an AI model live here: switches, scoring and the visit gate.
 */

export const SALES_LANGUAGES = ["en", "hinglish", "hi"] as const;
export type SalesLanguage = (typeof SALES_LANGUAGES)[number];
export const SALES_CHANNELS = ["WHATSAPP", "VOICE", "EMAIL", "SMS", "INSTAGRAM"] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];
export const SALES_MODES = { SIMULATION: "Simulation: nothing is sent", APPROVAL: "Approval: a person approves every first message", AUTONOMOUS: "Autonomous: approved campaigns run by themselves" } as const;
export type SalesMode = keyof typeof SALES_MODES;
export const SALES_MODE_KEYS = Object.keys(SALES_MODES) as [SalesMode, ...SalesMode[]];

// ---------- Switches ----------

export const SALES_FEATURES = {
  master: { label: "AI Sales Agent", on: true },
  leadIntegration: { label: "Lead Generation Agent integration", on: true },
  autoPickup: { label: "Automatic lead pickup", on: true },
  whatsapp: { label: "WhatsApp messaging", on: true, channel: "WHATSAPP" },
  voiceNotesIn: { label: "Understand incoming voice notes", on: true },
  voiceNotesOut: { label: "Send approved voice notes", on: false },
  voiceCalls: { label: "AI telephone calls", on: false, channel: "VOICE" },
  email: { label: "Email outreach", on: false, channel: "EMAIL" },
  sms: { label: "SMS outreach", on: false, channel: "SMS" },
  instagram: { label: "Instagram replies", on: false, channel: "INSTAGRAM" },
  research: { label: "Salon research", on: true },
  personalization: { label: "Personalised pitching", on: true },
  multilingual: { label: "Hindi and Hinglish", on: true },
  objections: { label: "Objection handling", on: true },
  memory: { label: "Conversation memory", on: true },
  qualification: { label: "Lead qualification", on: true },
  followUps: { label: "Automatic follow-ups", on: true },
  demoSharing: { label: "Demo sharing", on: true },
  meetings: { label: "Meeting scheduling", on: true },
  assignment: { label: "Field sales assignment", on: true },
  selfOnboarding: { label: "Self-onboarding links", on: true },
  handover: { label: "Hand over to a person", on: true },
  offers: { label: "Approved offers", on: true },
  optimization: { label: "Sales improvement suggestions", on: true },
  abTesting: { label: "A/B testing", on: false },
  autonomous: { label: "Fully autonomous campaigns", on: false },
} as const satisfies Record<string, { label: string; on: boolean; channel?: SalesChannel }>;
export type SalesFeature = keyof typeof SALES_FEATURES;
export const SALES_FEATURE_KEYS = Object.keys(SALES_FEATURES) as [SalesFeature, ...SalesFeature[]];
export const SALES_DEFAULT_FEATURES = Object.fromEntries(SALES_FEATURE_KEYS.map((k) => [k, SALES_FEATURES[k].on])) as Record<SalesFeature, boolean>;
export const SALES_CHANNEL_FEATURE: Record<SalesChannel, SalesFeature> = { WHATSAPP: "whatsapp", VOICE: "voiceCalls", EMAIL: "email", SMS: "sms", INSTAGRAM: "instagram" };
/** Shown as always on. There is deliberately no switch for these. */
export const SALES_ALWAYS_ON = ["Consent check", "Stop requests", "Do-not-contact list", "Spending limits", "Message limits", "Webhook signature check", "History of changes"] as const;

// ---------- Scoring ----------

export const SALES_FACTORS = {
  owner: { label: "Owner or decision-maker verified", max: 15 },
  need: { label: "Relevant business need identified", max: 15 },
  interest: { label: "Genuine interest expressed", max: 20 },
  understood: { label: "Product benefits understood", max: 10 },
  commercial: { label: "Commercial readiness", max: 10 },
  demo: { label: "Demo or meeting requested", max: 15 },
  availability: { label: "Confirmed meeting availability", max: 10 },
  contact: { label: "Contact and location verified", max: 5 },
} as const;
export type SalesFactor = keyof typeof SALES_FACTORS;
export const SALES_FACTOR_KEYS = Object.keys(SALES_FACTORS) as [SalesFactor, ...SalesFactor[]];
export type SalesWeights = Record<SalesFactor, number>;
export const SALES_DEFAULT_WEIGHTS = Object.fromEntries(SALES_FACTOR_KEYS.map((k) => [k, SALES_FACTORS[k].max])) as SalesWeights;

/** One proof. Without a quote from the owner (or a named person's note) nothing counts. */
export interface SalesEvidence {
  factor: SalesFactor;
  quote: string;
  by: "OWNER" | "PERSON";
}
export const SALES_BANDS = { SALES_READY: "Sales-ready", HOT: "Hot", WARM: "Warm", COLD: "Cold", LOW: "Low priority" } as const;
export type SalesBand = keyof typeof SALES_BANDS;
export const salesBand = (score: number): SalesBand => (score >= 85 ? "SALES_READY" : score >= 70 ? "HOT" : score >= 50 ? "WARM" : score >= 25 ? "COLD" : "LOW");
export interface SalesScorePart { factor: SalesFactor; points: number; max: number; quote: string | null }
export function scoreSales(evidence: readonly SalesEvidence[], w: SalesWeights = SALES_DEFAULT_WEIGHTS): { score: number; band: SalesBand; parts: SalesScorePart[] } {
  const parts = SALES_FACTOR_KEYS.map((factor) => {
    const proof = evidence.find((e) => e.factor === factor && e.quote.trim().length > 0);
    return { factor, points: proof ? w[factor] : 0, max: w[factor], quote: proof?.quote ?? null };
  });
  const score = parts.reduce((s, p) => s + p.points, 0);
  return { score, band: salesBand(score), parts };
}

// ---------- The visit gate ----------

export const SALES_GATE = {
  owner: "The owner or decision-maker is identified",
  understood: "The owner understands what FastQue does",
  interest: "The owner said they are interested",
  need: "At least one business need is known",
  objections: "Objections are written down",
  agreed: "The owner agreed to a meeting or demo",
  time: "Date and time are confirmed",
  contact: "Contact and salon address are checked",
  permission: "We may contact this owner",
  free: "Not already assigned or on FastQue",
} as const;
export type SalesGateKey = keyof typeof SALES_GATE;
export interface SalesGateInput {
  evidence: readonly SalesEvidence[];
  objectionsCaptured: boolean;
  meetingAt: string | null;
  permission: boolean;
  free: boolean;
  now?: Date;
}
/** Every condition must hold. The score is not an input on purpose: points can never cause a visit. */
export function certifySales(i: SalesGateInput): { ready: boolean; checks: { key: SalesGateKey; ok: boolean }[]; missing: SalesGateKey[] } {
  const has = (f: SalesFactor) => i.evidence.some((e) => e.factor === f && e.quote.trim().length > 0);
  const future = !!i.meetingAt && new Date(i.meetingAt).getTime() > (i.now ?? new Date()).getTime();
  const ok: Record<SalesGateKey, boolean> = {
    owner: has("owner"),
    understood: has("understood"),
    interest: has("interest"),
    need: has("need"),
    objections: i.objectionsCaptured,
    agreed: has("demo"),
    time: has("availability") && future,
    contact: has("contact"),
    permission: i.permission,
    free: i.free,
  };
  const checks = (Object.keys(SALES_GATE) as SalesGateKey[]).map((key) => ({ key, ok: ok[key] }));
  const missing = checks.filter((c) => !c.ok).map((c) => c.key);
  return { ready: !missing.length, checks, missing };
}

// ---------- Vocabulary ----------

export const SALES_STATUSES = {
  ELIGIBLE: "May be contacted",
  CONSENT_REQUIRED: "Needs permission first",
  IN_CONVERSATION: "In conversation",
  SALES_READY: "Sales-ready",
  MEETING_SCHEDULED: "Meeting scheduled",
  ONBOARDING: "Onboarding in progress",
  CONVERTED: "On FastQue",
  ACTIVATED: "Active on FastQue",
  WITH_PERSON: "With a salesperson",
  OWNER_UNAVAILABLE: "Decision-maker not reached",
  REJECTED: "Not interested",
  OPTED_OUT: "Asked us to stop",
  INVALID_CONTACT: "Wrong or invalid contact",
  DUPLICATE: "Duplicate",
  ALREADY_ONBOARDED: "Already on FastQue",
  LOST: "Lost",
} as const;
export type SalesStatus = keyof typeof SALES_STATUSES;
export const SALES_STATUS_KEYS = Object.keys(SALES_STATUSES) as [SalesStatus, ...SalesStatus[]];
/** Nothing automatic is ever sent to a lead in one of these. */
export const SALES_CLOSED: readonly SalesStatus[] = ["CONVERTED", "ACTIVATED", "REJECTED", "OPTED_OUT", "INVALID_CONTACT", "DUPLICATE", "ALREADY_ONBOARDED", "LOST"];

export const SALES_STAGES = {
  INTRO: "Introduction", VERIFY: "Decision-maker check", RAPPORT: "Rapport", DISCOVERY: "Business discovery", PAIN: "Problem identified", VALUE: "Value explained", DEMO: "Demonstration",
  OBJECTION: "Objection", INTEREST: "Interest check", COMMERCIAL: "Commercial questions", PROPOSAL: "Meeting or sign-up offered", CONFIRM: "Appointment confirmation", HANDOVER: "Handed to a person", FOLLOW_UP: "Follow-up", OUTCOME: "Finished",
} as const;
export type SalesStage = keyof typeof SALES_STAGES;

export const SALES_SEGMENTS = { SMALL_BARBER: "Small barber shop", PARLOUR: "Local beauty parlour", MEDIUM: "Medium salon", PREMIUM: "Premium salon", SPA: "Spa", MULTI_BRANCH: "Several branches" } as const;
export type SalesSegment = keyof typeof SALES_SEGMENTS;
export const SALES_SEGMENT_KEYS = Object.keys(SALES_SEGMENTS) as [SalesSegment, ...SalesSegment[]];

export const SALES_OUTCOMES = { MEETING_COMPLETED: "Meeting completed", OWNER_UNAVAILABLE: "Owner unavailable", FOLLOW_UP: "Follow-up required", DEMO_COMPLETED: "Demo completed", ONBOARDING_COMPLETED: "Onboarding completed", OWNER_REJECTED: "Owner rejected" } as const;
export type SalesOutcome = keyof typeof SALES_OUTCOMES;
export const SALES_OUTCOME_KEYS = Object.keys(SALES_OUTCOMES) as [SalesOutcome, ...SalesOutcome[]];

// ---------- Settings ----------

const int = (min: number, max: number) => z.number().int().min(min).max(max);
const usd = z.number().min(0).max(10_000);
const text = (max: number) => z.string().trim().min(1).max(max);
const channelLimits = z.object({ dailyMessages: int(0, 5000), dailyBudgetUsd: usd }).strict();
export const salesSettingsSchema = z
  .object({
    features: z.object(Object.fromEntries(SALES_FEATURE_KEYS.map((k) => [k, z.boolean()])) as Record<SalesFeature, z.ZodBoolean>).strict(),
    /** Cities where outreach is stopped (replies to people who write first still work). */
    pausedCities: z.array(text(80)).max(200),
    minLeadScore: int(0, 100),
    dailyNewLeads: int(0, 1000),
    dailyFirstMessages: int(0, 1000),
    maxAttempts: int(1, 6),
    followUpDays: z.array(int(1, 60)).max(5),
    minHoursBetween: int(12, 720),
    maxRepliesPerDay: int(3, 60),
    startHour: int(9, 20),
    endHour: int(10, 21),
    visitStartHour: int(8, 20),
    visitEndHour: int(9, 22),
    consentMonths: int(1, 24),
    dailyBudgetUsd: usd,
    monthlyBudgetUsd: usd,
    maxCostPerQualifiedUsd: usd,
    maxCostPerOnboardingUsd: usd,
    dailyModelTokens: int(0, 50_000_000),
    maxCallSeconds: int(30, 900),
    maxDailyCalls: int(0, 1000),
    channels: z.object({ WHATSAPP: channelLimits, VOICE: channelLimits, EMAIL: channelLimits, SMS: channelLimits, INSTAGRAM: channelLimits }).strict(),
    /** What Meta charges per delivered marketing message. Null = not entered yet, shown as "not known". */
    whatsappMarketingUsd: z.number().min(0).max(5).nullable(),
    weights: z.object(Object.fromEntries(SALES_FACTOR_KEYS.map((k) => [k, int(0, 100)])) as Record<SalesFactor, z.ZodNumber>).strict(),
    assignment: z.object({ maxOpenPerEmployee: int(1, 200), maxKm: int(1, 500), useLiveLocation: z.boolean(), specialists: z.record(z.string().uuid(), z.array(z.enum(SALES_SEGMENT_KEYS)).max(6)) }).strict(),
    retentionDays: int(30, 1095),
  })
  .strict()
  .refine((s) => Object.values(s.weights).reduce((a, b) => a + b, 0) === 100, { message: "The score points must add up to 100.", path: ["weights"] })
  .refine((s) => s.endHour > s.startHour && s.visitEndHour > s.visitStartHour, { message: "The end hour must be after the start hour.", path: ["endHour"] })
  .refine((s) => s.dailyBudgetUsd <= s.monthlyBudgetUsd, { message: "The daily limit cannot be higher than the monthly limit.", path: ["dailyBudgetUsd"] });
export type SalesSettings = z.infer<typeof salesSettingsSchema>;
const off = { dailyMessages: 0, dailyBudgetUsd: 0 };
export const SALES_DEFAULT_SETTINGS: SalesSettings = {
  features: SALES_DEFAULT_FEATURES,
  pausedCities: [],
  minLeadScore: 70,
  dailyNewLeads: 50,
  dailyFirstMessages: 20,
  maxAttempts: 3,
  followUpDays: [2, 4],
  minHoursBetween: 40,
  maxRepliesPerDay: 30,
  startHour: 10,
  endHour: 19,
  visitStartHour: 10,
  visitEndHour: 20,
  consentMonths: 12,
  dailyBudgetUsd: 2,
  monthlyBudgetUsd: 30,
  maxCostPerQualifiedUsd: 0,
  maxCostPerOnboardingUsd: 0,
  dailyModelTokens: 1_000_000,
  maxCallSeconds: 300,
  maxDailyCalls: 0,
  channels: { WHATSAPP: { dailyMessages: 200, dailyBudgetUsd: 2 }, VOICE: off, EMAIL: off, SMS: off, INSTAGRAM: off },
  whatsappMarketingUsd: null,
  weights: SALES_DEFAULT_WEIGHTS,
  assignment: { maxOpenPerEmployee: 25, maxKm: 40, useLiveLocation: false, specialists: {} },
  retentionDays: 365,
};

// ---------- Playbook ----------

const say = z.object({ en: text(600), hinglish: text(600), hi: text(600) }).strict();
export type SalesSay = z.infer<typeof say>;
const key = z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/);
const phrases = z.array(text(120)).min(1).max(40);
export const salesPlaybookSchema = z
  .object({
    company: say,
    benefits: z.record(z.enum(LEAD_NEED_KEYS), say),
    segments: z.record(z.enum(SALES_SEGMENT_KEYS), z.object({ focus: z.array(z.enum(LEAD_NEED_KEYS)).min(1).max(8), opener: say }).strict()),
    objections: z.array(z.object({ key, concern: text(160), phrases, answer: say, escalate: z.boolean() }).strict()).min(1).max(300),
    faqs: z.array(z.object({ key, phrases, answer: say, escalate: z.boolean() }).strict()).max(200),
    offers: z.array(z.object({ key, say, validUntil: z.string().datetime({ offset: true }), segments: z.array(z.enum(SALES_SEGMENT_KEYS)).max(6) }).strict()).max(30),
    assets: z.array(z.object({ key, kind: z.enum(["VIDEO", "PDF", "IMAGE", "AUDIO", "LINK"]), title: text(120), url: z.string().url().max(500).refine((u) => u.startsWith("https://"), "Use an https link."), needs: z.array(z.enum(LEAD_NEED_KEYS)).max(14) }).strict()).max(50),
    competitors: z.array(z.object({ name: text(60), fact: say, sourceUrl: z.string().url().max(500), checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict()).max(30),
    testimonials: z.array(z.object({ salon: text(120), quote: say, permission: text(200) }).strict()).max(50),
    regions: z.array(z.object({ city: text(80), language: z.enum(SALES_LANGUAGES), focus: z.array(z.enum(LEAD_NEED_KEYS)).max(5) }).strict()).max(100),
    notes: z.array(text(500)).max(100),
  })
  .strict();
export type SalesPlaybook = z.infer<typeof salesPlaybookSchema>;
export type SalesPlaybookStatus = "DRAFT" | "APPROVED" | "PUBLISHED" | "ARCHIVED";

// ---------- Requests ----------

const uuid = z.string().uuid();
const opt = (max: number) => z.string().trim().max(max).optional().nullable();
export const salesModeSchema = z.object({ mode: z.enum(SALES_MODE_KEYS) }).strict();
export const salesStopSchema = z.object({ stopped: z.boolean(), reason: opt(200) }).strict();
export const salesLeadQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(), city: z.string().trim().max(80).optional(), locality: z.string().trim().max(120).optional(), category: z.enum(LEAD_BUSINESS_CATEGORY_KEYS).optional(),
    status: z.enum(SALES_STATUS_KEYS).optional(), band: z.enum(Object.keys(SALES_BANDS) as [SalesBand, ...SalesBand[]]).optional(), minScore: z.coerce.number().int().min(0).max(100).optional(),
    employeeId: uuid.optional(), campaignId: uuid.optional(), channel: z.enum(SALES_CHANNELS).optional(), source: z.string().trim().max(24).optional(),
    due: z.enum(["true"]).optional(), interested: z.enum(["true"]).optional(), waiting: z.enum(["true"]).optional(), simulated: z.enum(["true", "false"]).default("false"),
    sort: z.enum(["recent", "score", "followUp", "name"]).default("recent"), page: z.coerce.number().int().min(1).max(10_000).default(1), limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type SalesLeadQuery = z.infer<typeof salesLeadQuerySchema>;
export const salesConsentSchema = z.object({ channel: z.enum(SALES_CHANNELS), wording: text(600), capturedAt: z.string().datetime({ offset: true }), method: z.enum(["IN_PERSON", "PHONE", "WEB_FORM", "WRITTEN"]) }).strict();
export type SalesConsentInput = z.infer<typeof salesConsentSchema>;
export const salesMessageSchema = z.object({ text: text(1500) }).strict();
export const salesControlSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pause") }).strict(),
  z.object({ action: z.literal("resume") }).strict(),
  z.object({ action: z.literal("optOut"), reason: text(200) }).strict(),
  z.object({ action: z.literal("assign"), employeeId: uuid }).strict(),
  z.object({ action: z.literal("override"), reason: text(300), factors: z.array(z.enum(SALES_FACTOR_KEYS)).min(1), meetingAt: z.string().datetime({ offset: true }).optional() }).strict(),
  z.object({ action: z.literal("status"), status: z.enum(["LOST", "REJECTED", "INVALID_CONTACT", "OWNER_UNAVAILABLE", "ELIGIBLE"]), reason: text(300) }).strict(),
]);
export type SalesControlInput = z.infer<typeof salesControlSchema>;
export const salesCampaignSchema = z
  .object({
    name: text(120), channel: z.enum(SALES_CHANNELS).default("WHATSAPP"), cities: z.array(text(80)).max(50), localities: z.array(text(120)).max(100), categories: z.array(z.enum(LEAD_BUSINESS_CATEGORY_KEYS)).max(10),
    language: z.enum(SALES_LANGUAGES), templates: z.array(text(120)).min(1).max(4), followUpTemplates: z.array(text(120)).max(5), dailyLimit: int(1, 1000), budgetUsd: usd, monthlyBudgetUsd: usd,
    startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }),
  })
  .strict()
  .refine((c) => new Date(c.endsAt) > new Date(c.startsAt), { message: "The end must be after the start.", path: ["endsAt"] });
export type SalesCampaignInput = z.infer<typeof salesCampaignSchema>;
export const salesCampaignActionSchema = z.object({ action: z.enum(["approve", "pause", "resume", "finish"]) }).strict();
export const salesTemplateSchema = z.object({ name: z.string().regex(/^[a-z0-9_]{3,100}$/), language: z.enum(SALES_LANGUAGES), kind: z.enum(["FIRST", "FOLLOW_UP"]), body: text(1000) }).strict().refine((t) => /\bSTOP\b/.test(t.body), { message: "Say how to stop the messages (STOP).", path: ["body"] });
export type SalesTemplateInput = z.infer<typeof salesTemplateSchema>;
export const salesApprovalSchema = z.object({ ids: z.array(uuid).min(1).max(100), approve: z.boolean() }).strict();
export const salesSimulateSchema = z.object({ text: text(1000), leadId: uuid.optional(), segment: z.enum(SALES_SEGMENT_KEYS).default("SMALL_BARBER"), language: z.enum(SALES_LANGUAGES).default("hinglish") }).strict();
export const salesOutcomeSchema = z.object({ outcome: z.enum(SALES_OUTCOME_KEYS), rejectReason: opt(300), competitor: opt(120), notes: opt(2000), nextMeetingAt: z.string().datetime({ offset: true }).optional().nullable() }).strict().refine((o) => o.outcome !== "OWNER_REJECTED" || !!o.rejectReason, { message: "Write why the owner said no.", path: ["rejectReason"] });
export type SalesOutcomeInput = z.infer<typeof salesOutcomeSchema>;

export interface SalesBrief {
  why: string[]; expects: string; concerns: string[]; communicated: string[]; show: string[]; mayAsk: string[]; offers: string[]; approach: string; target: string;
  unresolved: string[]; competitor: string | null; language: SalesLanguage; needs: LeadNeed[]; facts: Record<string, string | number | null>;
}
