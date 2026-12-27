import { z } from "zod";

/**
 * FastQue AI Concierge (docs/concierge/): one agent, two customer channels (website chat and the
 * salon's own WhatsApp Business number) plus an owner scope. The server decides every fact, price,
 * permission and booking; these are only the shapes both sides share.
 */
export const CONCIERGE_FLAG_NAMES = [
  "CONCIERGE_ENABLED",
  "CONCIERGE_WEB_ENABLED",
  "CONCIERGE_WHATSAPP_ENABLED",
  "CONCIERGE_LLM_ENABLED",
  "CONCIERGE_PROACTIVE_ENABLED",
] as const;
export type ConciergeFlagName = (typeof CONCIERGE_FLAG_NAMES)[number];
export type ConciergeFlags = Record<ConciergeFlagName, boolean>;

export const CONCIERGE_CHANNELS = ["WEB", "WHATSAPP"] as const;
export type ConciergeChannel = (typeof CONCIERGE_CHANNELS)[number];
export type ConciergeScope = "GLOBAL" | "SALON" | "OWNER";
/** Who answers right now. Exactly one side owns a conversation at any time. */
export const CONCIERGE_STATES = ["AI", "HUMAN", "PAUSED", "CLOSED"] as const;
export type ConciergeState = (typeof CONCIERGE_STATES)[number];

export const CONCIERGE_LANGUAGES = ["en", "hi", "hinglish"] as const;
export type ConciergeLanguage = (typeof CONCIERGE_LANGUAGES)[number];

/** Things a salon (and FastQue, platform-wide) can switch on or off one by one. */
export const CONCIERGE_FEATURES = [
  "booking",
  "reschedule",
  "cancel",
  "groupBooking",
  "queue",
  "waitlist",
  "offers",
  "products",
  "styles",
  "personalization",
  "upsell",
  "images",
  "voice",
] as const;
/** Why a chat is waiting for a person, in the owner's words. */
export const CONCIERGE_HANDOVER_LABEL: Record<string, { en: string; hi: string }> = {
  ASKED_FOR_PERSON: { en: "Asked for a person", hi: "इंसान से बात करना चाहते हैं" },
  COMPLAINT: { en: "Has a complaint", hi: "शिकायत है" },
  GROUP_BOOKING: { en: "Wants to book for a group", hi: "ग्रुप की बुकिंग चाहते हैं" },
  HEALTH: { en: "A health question", hi: "सेहत से जुड़ा सवाल" },
  AI_UNSURE: { en: "The assistant could not answer", hi: "असिस्टेंट जवाब नहीं दे पाया" },
  WAITING: { en: "Wrote again and is waiting", hi: "फिर लिखा है और इंतज़ार कर रहे हैं" },
};
export type ConciergeFeature = (typeof CONCIERGE_FEATURES)[number];
export const CONCIERGE_FEATURE_LABEL: Record<ConciergeFeature, string> = {
  booking: "Book appointments",
  reschedule: "Move appointments",
  cancel: "Cancel appointments",
  groupBooking: "Family and group bookings",
  queue: "Join the live queue",
  waitlist: "Waiting list for full days",
  offers: "Tell customers about offers and packages",
  products: "Suggest products in stock",
  styles: "Style ideas",
  personalization: "Remember returning customers",
  upsell: "Suggest matching services",
  images: "Accept hairstyle photos",
  voice: "Accept voice notes",
};

export const CONCIERGE_PERSONALITIES = ["FRIENDLY", "PREMIUM", "TRENDY", "PROFESSIONAL"] as const;
export type ConciergePersonality = (typeof CONCIERGE_PERSONALITIES)[number];
export const CONCIERGE_PERSONALITY_LABEL: Record<ConciergePersonality, string> = {
  FRIENDLY: "Friendly and welcoming",
  PREMIUM: "Premium concierge",
  TRENDY: "Trendy and energetic",
  PROFESSIONAL: "Professional and concise",
};

/** Messages the Concierge may start itself. MARKETING needs the customer's opt-in; UTILITY is about their own booking. */
export const CONCIERGE_FOLLOW_UPS = {
  REMINDER_DAY: "UTILITY",
  REMINDER_SOON: "UTILITY",
  SLOT_OPENED: "UTILITY",
  ABANDONED: "UTILITY",
  FEEDBACK: "UTILITY",
  REVIEW: "UTILITY",
  REPEAT: "MARKETING",
  INACTIVE: "MARKETING",
  BIRTHDAY: "MARKETING",
  ANNIVERSARY: "MARKETING",
  REFERRAL: "MARKETING",
} as const;
export type ConciergeFollowUpKind = keyof typeof CONCIERGE_FOLLOW_UPS;
export const CONCIERGE_FOLLOW_UP_KINDS = Object.keys(CONCIERGE_FOLLOW_UPS) as ConciergeFollowUpKind[];
export const CONCIERGE_FOLLOW_UP_LABEL: Record<ConciergeFollowUpKind, string> = {
  REMINDER_DAY: "Reminder the day before",
  REMINDER_SOON: "Reminder two hours before",
  SLOT_OPENED: "A time opened for the waiting list",
  ABANDONED: "Booking not finished",
  FEEDBACK: "Ask how the visit was",
  REVIEW: "Ask for a review after good feedback",
  REPEAT: "Time for the next visit",
  INACTIVE: "Customer has not come for a while",
  BIRTHDAY: "Birthday greeting",
  ANNIVERSARY: "Anniversary greeting",
  REFERRAL: "Invite a friend",
};

const featureShape = Object.fromEntries(CONCIERGE_FEATURES.map((f) => [f, z.boolean()])) as Record<ConciergeFeature, z.ZodBoolean>;
const followShape = Object.fromEntries(CONCIERGE_FOLLOW_UP_KINDS.map((f) => [f, z.boolean()])) as Record<ConciergeFollowUpKind, z.ZodBoolean>;

export const conciergeSettingsSchema = z
  .object({
    enabled: z.boolean(),
    paused: z.boolean(),
    websiteEnabled: z.boolean(),
    personality: z.enum(CONCIERGE_PERSONALITIES),
    assistantName: z.string().trim().min(2).max(40),
    greeting: z.string().trim().max(300).nullable(),
    emoji: z.enum(["NONE", "LIGHT"]),
    replyLength: z.enum(["SHORT", "NORMAL"]),
    language: z.enum(["AUTO", ...CONCIERGE_LANGUAGES]),
    upsellLevel: z.enum(["OFF", "LOW", "NORMAL"]),
    features: z.object(featureShape).partial().strict(),
    followUps: z.object(followShape).partial().strict(),
    inactiveDays: z.number().int().min(21).max(365),
    maxMarketingPerMonth: z.number().int().min(0).max(8),
    monthlyBudgetPaise: z.number().int().min(0).max(100_000_00).nullable(),
    alertAtPercent: z.number().int().min(10).max(100),
    notifyEscalations: z.boolean(),
    retentionDays: z.number().int().min(30).max(730),
  })
  .partial()
  .strict();
export type ConciergeSettingsPatch = z.infer<typeof conciergeSettingsSchema>;

export interface ConciergeSettingsDto {
  enabled: boolean;
  paused: boolean;
  websiteEnabled: boolean;
  personality: ConciergePersonality;
  assistantName: string;
  greeting: string | null;
  emoji: "NONE" | "LIGHT";
  replyLength: "SHORT" | "NORMAL";
  language: "AUTO" | ConciergeLanguage;
  upsellLevel: "OFF" | "LOW" | "NORMAL";
  features: Record<ConciergeFeature, boolean>;
  followUps: Record<ConciergeFollowUpKind, boolean>;
  inactiveDays: number;
  maxMarketingPerMonth: number;
  monthlyBudgetPaise: number | null;
  alertAtPercent: number;
  notifyEscalations: boolean;
  retentionDays: number;
}

export const CONCIERGE_DEFAULT_SETTINGS: ConciergeSettingsDto = {
  enabled: false,
  paused: false,
  websiteEnabled: true,
  personality: "FRIENDLY",
  assistantName: "FastQue Assistant",
  greeting: null,
  emoji: "LIGHT",
  replyLength: "NORMAL",
  language: "AUTO",
  upsellLevel: "LOW",
  features: Object.fromEntries(CONCIERGE_FEATURES.map((f) => [f, true])) as Record<ConciergeFeature, boolean>,
  // Nothing is sent to a customer first until the owner switches that message on.
  followUps: Object.fromEntries(CONCIERGE_FOLLOW_UP_KINDS.map((f) => [f, false])) as Record<ConciergeFollowUpKind, boolean>,
  inactiveDays: 60,
  maxMarketingPerMonth: 2,
  monthlyBudgetPaise: null,
  alertAtPercent: 80,
  notifyEscalations: true,
  retentionDays: 180,
};

/** Platform-wide settings, changed by FastQue administrators only. */
export interface ConciergePlatformConfig {
  rollout: { mode: "NONE" | "SELECTED" | "ALL"; salonIds: string[]; citySlugs: string[]; globalChat: boolean };
  features: Record<ConciergeFeature, boolean>;
  limits: { repliesPerSalonPerMonth: number; messagesPerConversationPerDay: number; modelCallsPerConversationPerDay: number };
  /** What Meta charges, in paise per delivered message. Null = not entered yet, so cost shows as unknown. */
  whatsappRates: { marketingPaise: number | null; utilityPaise: number | null; servicePaise: number | null; freeServicePerNumberPerMonth: number; checkedOn: string | null };
  windowHours: number;
  quietHours: { from: number; to: number };
  usdToInr: number;
  minPopularityCustomers: number;
}
export const CONCIERGE_DEFAULT_CONFIG: ConciergePlatformConfig = {
  rollout: { mode: "NONE", salonIds: [], citySlugs: [], globalChat: false },
  features: Object.fromEntries(CONCIERGE_FEATURES.map((f) => [f, true])) as Record<ConciergeFeature, boolean>,
  limits: { repliesPerSalonPerMonth: 1000, messagesPerConversationPerDay: 80, modelCallsPerConversationPerDay: 25 },
  whatsappRates: { marketingPaise: null, utilityPaise: null, servicePaise: null, freeServicePerNumberPerMonth: 1000, checkedOn: null },
  windowHours: 24,
  quietHours: { from: 21, to: 9 },
  usdToInr: 90,
  minPopularityCustomers: 10,
};
const ratePaise = z.number().min(0).max(10_000).nullable();
export const conciergeConfigPatchSchema = z
  .object({
    rollout: z
      .object({ mode: z.enum(["NONE", "SELECTED", "ALL"]), salonIds: z.array(z.string().uuid()).max(5000), citySlugs: z.array(z.string().max(80)).max(500), globalChat: z.boolean() })
      .partial()
      .strict(),
    features: z.object(featureShape).partial().strict(),
    limits: z
      .object({
        repliesPerSalonPerMonth: z.number().int().min(0).max(1_000_000),
        messagesPerConversationPerDay: z.number().int().min(5).max(500),
        modelCallsPerConversationPerDay: z.number().int().min(0).max(200),
      })
      .partial()
      .strict(),
    whatsappRates: z
      .object({
        marketingPaise: ratePaise,
        utilityPaise: ratePaise,
        servicePaise: ratePaise,
        freeServicePerNumberPerMonth: z.number().int().min(0).max(1_000_000),
        checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      })
      .partial()
      .strict(),
    windowHours: z.number().int().min(1).max(24),
    quietHours: z.object({ from: z.number().int().min(18).max(23), to: z.number().int().min(6).max(12) }).strict(),
    usdToInr: z.number().min(20).max(500),
    minPopularityCustomers: z.number().int().min(5).max(1000),
  })
  .partial()
  .strict();

// ---------- chat ----------

/** A button. `id` is a server-issued command; the customer's app sends it back unchanged. */
export interface ConciergeAction {
  id: string;
  label: string;
  hint?: string;
  /** Opens a page instead of answering in the chat. */
  href?: string;
  primary?: boolean;
}
export interface ConciergeCard {
  kind: "SALON" | "SERVICE" | "STAFF" | "OFFER" | "PACKAGE" | "STYLE" | "PRODUCT" | "PROPOSAL" | "BOOKING" | "PHOTO" | "QUEUE";
  title: string;
  subtitle?: string;
  lines?: string[];
  imageUrl?: string | null;
  badge?: string;
  action?: ConciergeAction;
}
export interface ConciergeMessageDto {
  id: string;
  seq: number;
  author: "CUSTOMER" | "AI" | "HUMAN" | "SYSTEM";
  text: string;
  cards: ConciergeCard[];
  actions: ConciergeAction[];
  hasImage: boolean;
  status: string;
  at: string;
}
export interface ConciergeChatDto {
  conversationId: string;
  /** Only when the conversation is created: the visitor's key to it. Never sent again. */
  token?: string;
  state: ConciergeState;
  assistantName: string;
  salon: { id: string; name: string } | null;
  signedIn: boolean;
  messages: ConciergeMessageDto[];
}
export interface ConciergeAvailabilityDto {
  enabled: boolean;
  assistantName: string;
  images: boolean;
}

export const CONCIERGE_LIMITS = { maxText: 1000, maxImageBytes: 6 * 1024 * 1024, maxGroup: 4 } as const;

export const conciergeStartSchema = z
  .object({ salonId: z.string().uuid().optional(), language: z.enum(CONCIERGE_LANGUAGES).optional() })
  .strict();
export const conciergeSendSchema = z
  .object({
    clientMessageId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    text: z.string().trim().min(1).max(CONCIERGE_LIMITS.maxText).optional(),
    action: z.string().min(1).max(200).optional(),
    location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).strict().optional(),
  })
  .strict()
  .refine((v) => v.text || v.action || v.location, { message: "Write a message." });
export type ConciergeSendInput = z.infer<typeof conciergeSendSchema>;

export const conciergeOwnerAskSchema = z.object({ question: z.string().trim().min(2).max(400) }).strict();
export const conciergeReplySchema = z.object({ text: z.string().trim().min(1).max(2000), clientMessageId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) }).strict();
export const conciergeStateSchema = z.object({ state: z.enum(["AI", "HUMAN", "PAUSED", "CLOSED"]) }).strict();
export const conciergeFaqSchema = z
  .object({ question: z.string().trim().min(3).max(200), answer: z.string().trim().min(2).max(700), approved: z.boolean().default(true) })
  .strict();
export const conciergeStyleSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    kind: z.enum(["HAIRCUT", "HAIRSTYLE", "BEARD", "NAILS", "MAKEUP", "BEAUTY"]),
    description: z.string().trim().max(300).nullable().default(null),
    /** One of the salon's own published gallery photos, so only pictures the salon already owns are shown. */
    photoId: z.string().uuid().nullable().default(null),
    serviceIds: z.array(z.string().uuid()).min(1).max(5),
    tags: z.array(z.string().trim().min(2).max(30)).max(12).default([]),
    maintenance: z.enum(["LOW", "MEDIUM", "HIGH"]).nullable().default(null),
    occasions: z.array(z.string().trim().min(2).max(30)).max(8).default([]),
    approved: z.boolean().default(true),
  })
  .strict();
export const conciergeConnectSchema = z
  .object({
    code: z.string().min(10).max(2000),
    phoneNumberId: z.string().regex(/^\d{5,30}$/),
    wabaId: z.string().regex(/^\d{5,30}$/),
    coexistence: z.boolean().default(false),
    branchSalonIds: z.array(z.string().uuid()).max(9).default([]),
  })
  .strict();
export const conciergePreferencesSchema = z
  .object({
    personalization: z.boolean(),
    marketing: z.boolean(),
    likes: z.array(z.string().trim().min(2).max(60)).max(12),
    birthday: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).nullable(),
    anniversary: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).nullable(),
  })
  .partial()
  .strict();
export interface ConciergePreferencesDto {
  personalization: boolean;
  marketing: boolean;
  likes: string[];
  birthday: string | null;
  anniversary: string | null;
  whatsappLinks: { id: string; phone: string; linkedAt: string }[];
}
export const conciergeCreditSchema = z.object({ salonId: z.string().uuid(), messages: z.number().int().min(1).max(100_000), note: z.string().trim().min(3).max(200) }).strict();
export const conciergeSimulateSchema = z
  .object({
    from: z.string().regex(/^\d{8,15}$/),
    name: z.string().trim().min(1).max(60).default("Test customer"),
    text: z.string().trim().min(1).max(1000).optional(),
    action: z.string().max(200).optional(),
    messageId: z.string().max(100).optional(),
  })
  .strict()
  .refine((v) => v.text || v.action, { message: "Write a message." });

export interface ConciergeInboxItemDto {
  id: string;
  channel: ConciergeChannel;
  state: ConciergeState;
  who: string;
  lastText: string;
  lastAt: string;
  needsHuman: boolean;
  reason: string | null;
  windowOpen: boolean;
}
export interface ConciergeWaAccountDto {
  id: string;
  status: "CONNECTED" | "DISCONNECTED" | "ERROR";
  displayPhone: string;
  verifiedName: string | null;
  coexistence: boolean;
  quality: string | null;
  lastWebhookAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  branchSalonIds: string[];
}
