import { z } from "zod";

// FastQue Action Assistant (issue #362). The assistant never calls an API on its own: every turn is
// interpreted on the server into one allowlisted, typed action, authorized for the CALLER's session at
// execution time, and either answered (reads), previewed for confirmation (writes) or refused. The
// client only renders these DTOs and refreshes the screens named in `refresh`.

export const ASSISTANT_PATHS = {
  assistant: "assistant",
  turns: "turns",
  confirmations: "confirmations",
  capabilities: "capabilities",
  transcriptions: "transcriptions",
  // Always answers for a signed-in user: whether the assistant (and its writes) is on for them.
  access: "access",
  // Dry run: which action a sentence (and its speech alternatives) would map to. Nothing runs.
  interpretations: "interpretations",
} as const;

export const ASSISTANT_LIMITS = {
  maxTextLength: 500,
  confirmationTtlSeconds: 120,
  // Local speech-to-text upload (only when a private Whisper server is configured).
  maxAudioBytes: 2_000_000,
  maxAudioSeconds: 30,
} as const;

/** Which screen family the assistant is opened from; it limits which phrases apply. */
export type AssistantSurface = "shop" | "customer" | "admin" | "employee";

export const assistantPeriodSchema = z.union([
  z.object({ kind: z.enum(["today", "yesterday", "thisWeek", "lastWeek", "thisMonth", "lastMonth"]) }),
  z.object({ kind: z.literal("lastDays"), days: z.number().int().min(1).max(366) }),
  z.object({
    kind: z.literal("range"),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
]);
export type AssistantPeriod = z.infer<typeof assistantPeriodSchema>;

export const assistantReportContextSchema = z.object({
  action: z.enum(["bookings.report", "queue.history"]),
  period: assistantPeriodSchema,
  status: z.enum(["CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW", "PENDING_PAYMENT"]).nullable().optional(),
  page: z.number().int().min(1).max(100),
});
export type AssistantReportContext = z.infer<typeof assistantReportContextSchema>;

export const assistantTurnSchema = z.object({
  text: z.string().trim().min(1).max(ASSISTANT_LIMITS.maxTextLength),
  // The screen the user is on. Only a hint: access is re-checked against the session for every action.
  salonId: z.string().trim().min(1).max(64).optional(),
  // How the text arrived, for the audit trail and the transcript bubble. Never changes what is allowed.
  inputMode: z.enum(["text", "voice"]).default("text"),
  // Which screen the drawer is on. Only picks between same-worded intents ("cancel my
  // appointment" vs a shop cancelling one); it never grants anything.
  surface: z.enum(["shop", "customer", "admin", "employee"]).default("shop"),
  // Issue #371: other hypotheses from the browser's speech recognizer, best first. The server may
  // use one ONLY for a read or navigation, never for a change.
  alternatives: z.array(z.string().trim().min(1).max(ASSISTANT_LIMITS.maxTextLength)).max(4).optional(),
  // The recognizer's confidence in `text` (0..1), when the browser reports one.
  confidence: z.number().min(0).max(1).nullable().optional(),
  // A follow-up that changes only the period ("aur last month?") or the page ("aur dikhao") of the
  // previous period REPORT: the server returned this context with that report. Only the two read
  // report actions are accepted, so a follow-up can never become a change.
  context: assistantReportContextSchema.optional(),
});
export type AssistantTurnInput = z.infer<typeof assistantTurnSchema>;

export const assistantConfirmationSchema = z.object({
  token: z.string().min(16).max(4096),
  decision: z.enum(["confirm", "cancel"]),
  // Issue #372: a HIGH-RISK change also needs this explicit on-screen acknowledgement.
  acknowledged: z.boolean().optional(),
});
export type AssistantConfirmationInput = z.infer<typeof assistantConfirmationSchema>;

export const AssistantActionId = {
  STAFF_LIST: "staff.list",
  STAFF_ADD: "staff.add",
  STAFF_SET_STATUS: "staff.setStatus",
  SERVICE_LIST: "services.list",
  SERVICE_ADD: "services.add",
  SERVICE_SET_PRICE: "services.setPrice",
  SERVICE_ARCHIVE: "services.archive",
  SERVICE_RESTORE: "services.restore",
  QUEUE_STATUS: "queue.status",
  TODAY_INSIGHTS: "insights.today",
  SALON_SEARCH: "salons.search",
  // Phase 2 — shop
  STAFF_RENAME: "staff.rename",
  SERVICE_SET_DURATION: "services.setDuration",
  SERVICE_RENAME: "services.rename",
  HOURS_VIEW: "hours.view",
  HOURS_SET: "hours.set",
  QUEUE_CALL_NEXT: "queue.callNext",
  QUEUE_MARK_ARRIVED: "queue.markArrived",
  QUEUE_NO_SHOW: "queue.noShow",
  QUEUE_CANCEL: "queue.cancel",
  QUEUE_COMPLETE: "queue.complete",
  QUEUE_ADD_WALK_IN: "queue.addWalkIn",
  SCHEDULE_VIEW: "schedule.view",
  BOOKING_CANCEL_BY_SHOP: "bookings.cancelByShop",
  BOOKING_RESCHEDULE_BY_SHOP: "bookings.rescheduleByShop",
  CUSTOMERS_FIND: "customers.find",
  // Phase 2 — customer (self-service)
  MY_BOOKINGS: "me.bookings",
  MY_BOOKING_CANCEL: "me.cancelBooking",
  MY_BOOKING_RESCHEDULE: "me.rescheduleBooking",
  MY_QUEUE_STATUS: "me.queueStatus",
  MY_QUEUE_LEAVE: "me.leaveQueue",
  BOOK_APPOINTMENT: "me.book",
  // Batch 3 — shop
  CHAIRS_LIST: "chairs.list",
  CHAIRS_ADD: "chairs.add",
  CHAIRS_SET_STATUS: "chairs.setStatus",
  STAFF_HOURS_VIEW: "staffHours.view",
  STAFF_HOURS_SET: "staffHours.set",
  BOOKING_NO_SHOW: "bookings.noShow",
  OFFERS_LIST: "offers.list",
  OFFERS_PAUSE: "offers.pause",
  OFFERS_PUBLISH: "offers.publish",
  REVIEWS_LIST: "reviews.list",
  REVIEWS_REPLY: "reviews.reply",
  INVOICES_LIST: "invoices.list",
  REVENUE_REPORT: "revenue.report",
  // Batch 3 — everyone
  NOTIFICATIONS_LIST: "notifications.list",
  NOTIFICATIONS_READ_ALL: "notifications.readAll",
  // Batch 3 — customer
  MY_QUEUE_JOIN: "me.joinQueue",
  MY_FAVORITES: "me.favorites",
  MY_FAVORITE_ADD: "me.favoriteAdd",
  MY_FAVORITE_REMOVE: "me.favoriteRemove",
  MY_INVOICES: "me.invoices",
  // Batch 3 — platform (read-only)
  ADMIN_OVERVIEW: "admin.overview",
  ADMIN_SHOP_STATUS: "admin.shopStatus",
  // Batch 4 — shop operations that need an explicit choice or a stronger confirmation
  QUEUE_ASSIGN: "queue.assign",
  QUEUE_START: "queue.start",
  BOOKING_IN_SHOP: "bookings.inShop",
  BOOKING_CORRECT_COMPLETED: "bookings.correctCompleted",
  // Batch 5 — offers, shop profile, customer review, language
  OFFERS_CREATE: "offers.create",
  OFFERS_EDIT: "offers.edit",
  SALON_PROFILE_VIEW: "salon.profile",
  SALON_PROFILE_SET: "salon.setProfile",
  REVIEW_WRITE: "me.writeReview",
  LANGUAGE_SET: "me.language",
  // batch 6: a field employee's own CRM, read-only (EMPLOYEE-audience session)
  EMPLOYEE_DASHBOARD: "employee.dashboard",
  EMPLOYEE_LEADS: "employee.leads",
  EMPLOYEE_FOLLOW_UPS: "employee.followUps",
  EMPLOYEE_VISITS: "employee.visits",
  // batch 7: platform reads with the admin routes' own audiences (ADMIN session)
  ADMIN_VERIFICATION_QUEUE: "admin.verificationQueue",
  ADMIN_CRM_OVERVIEW: "admin.crmOverview",
  // batch 8: a field employee records their own work (confirmed writes, own leads only)
  EMPLOYEE_LOG_VISIT: "employee.logVisit",
  EMPLOYEE_CLOSE_FOLLOW_UP: "employee.closeFollowUp",
  // batch 9
  EMPLOYEE_SCHEDULE_FOLLOW_UP: "employee.scheduleFollowUp",
  REVIEW_EDIT: "me.editReview",
  ADMIN_SHOP_ACTIVITY: "admin.shopActivity",
  // batch 11: platform analytics KPIs only (no per-person rows)
  ADMIN_CUSTOMER_ANALYTICS: "admin.customerAnalytics",
  ADMIN_STAFF_ANALYTICS: "admin.staffAnalytics",
  // batch 12: a barber's own day, cancellation figures, customer credits (reads)
  STAFF_MY_WORK: "staff.myWork",
  CANCELLATION_ANALYTICS: "analytics.cancellations",
  MY_CREDITS: "me.credits",
  // batch 13: where bookings come from (owner/admin read), automatic staff assignment (view + switch)
  BOOKING_SOURCES: "analytics.bookingSources",
  AUTO_ASSIGN_VIEW: "queue.autoAssignView",
  AUTO_ASSIGN_SET: "queue.autoAssignSet",
  // batch 14: a barber takes the next arrived customer; the shop's share link and tracked links
  STAFF_TAKE_NEXT: "queue.takeNext",
  SHARE_LINKS: "shop.shareLinks",
  TRACKED_LINKS: "analytics.trackedLinks",
  // issue #368: what the assistant can do for this user, and opening a page on the MAIN screen
  HELP: "app.help",
  NAVIGATE: "app.navigate",
  NAVIGATE_BACK: "app.navigateBack",
  ADMIN_NAVIGATE: "admin.navigate",
  BOOKINGS_REPORT: "bookings.report",
  QUEUE_HISTORY: "queue.history",
} as const;
export type AssistantActionId = (typeof AssistantActionId)[keyof typeof AssistantActionId];

export type AssistantTurnStatus =
  | "DONE" // read answered, or confirmed write applied by the server
  | "NEEDS_CONFIRMATION" // write previewed; nothing changed yet
  | "NEEDS_INPUT" // ambiguous or missing detail; options offered
  | "CANCELLED"
  | "DENIED" // the caller's role/shop may not do this
  | "UNAVAILABLE" // the feature exists in FastQue but is not released or switched on yet
  | "UNSUPPORTED" // not understood / not an assistant action yet
  | "FAILED"; // the server refused or errored; nothing was changed by the assistant

export interface AssistantPreviewRow {
  label: string;
  before: string | null;
  after: string | null;
}

export interface AssistantTurnDto {
  requestId: string;
  status: AssistantTurnStatus;
  action: { id: AssistantActionId; title: string; kind: "READ" | "WRITE" } | null;
  message: string;
  // Issue #372: `question` is the plain "Do you really want to ...?" question; `risk: "high"` means the
  // Confirm button also needs the "I understand" acknowledgement.
  preview?: { rows: AssistantPreviewRow[]; warning?: string; question?: string; risk?: "high" };
  confirmation?: { token: string; expiresAt: string };
  // Suggested follow-up texts (e.g. "which service?" choices), sent back as a new turn when tapped.
  options?: Array<{ label: string; text: string }>;
  result?: {
    summary: string;
    items?: Array<{ id?: string; title: string; detail?: string }>;
    changed?: Array<{ resource: AssistantResource; id: string }>;
  };
  // Screens whose data the server just changed; the client reloads them from the API.
  refresh?: AssistantResource[];
  navigateTo?: string;
  /** With `navigateTo: "/search"`: the service that page should show. Separate, so an older app still opens the page. */
  searchService?: string;
  // Issue #371: set when a speech ALTERNATIVE (not the top transcript) was used, so the screen can
  // show "Understood as: ...".
  understoodAs?: string;
  /** Present on a period report: send it back as `context` so "aur last month?" / "aur dikhao" follow up. */
  reportContext?: AssistantReportContext;
  /** Open `navigateTo` on the MAIN screen now (the page this answer, preview or change is about). */
  mainScreen?: boolean;
  completedAt: string;
}

export const assistantInterpretationSchema = z.object({
  text: z.string().trim().min(1).max(ASSISTANT_LIMITS.maxTextLength),
  alternatives: z.array(z.string().trim().min(1).max(ASSISTANT_LIMITS.maxTextLength)).max(4).optional(),
  surface: z.enum(["shop", "customer", "admin", "employee"]).default("shop"),
});
export type AssistantInterpretationInput = z.infer<typeof assistantInterpretationSchema>;

/** What a sentence would map to; used by the voice accuracy check. Nothing is executed. */
export interface AssistantInterpretationDto {
  action: AssistantActionId | null;
  kind: "READ" | "WRITE" | null;
  /** The text that was understood (the top transcript, or the alternative that was used). */
  usedText: string | null;
  usedAlternative: boolean;
  /** What the top transcript alone would have mapped to (before alternatives were considered). */
  topAction: AssistantActionId | null;
}

export type AssistantResource =
  | "staff"
  | "services"
  | "queue"
  | "overview"
  | "hours"
  | "bookings"
  | "customers"
  | "myBookings"
  | "myQueue"
  | "chairs"
  | "staffHours"
  | "offers"
  | "reviews"
  | "notifications"
  | "favorites"
  | "profile"
  | "employee";

export type AssistantCapabilityState = "SUPPORTED" | "DENIED" | "UNAVAILABLE";

export interface AssistantVoiceOptionsDto {
  // Browser speech recognition (development/testing; in Chrome the audio is processed by Google).
  browser: true;
  // A private, self-hosted Whisper server is configured for audio that never leaves FastQue.
  local: boolean;
}

/** GET assistant/access. Clients render nothing unless `enabled` is true (fail closed on errors). */
export interface AssistantAccessDto {
  enabled: boolean;
  writes: boolean;
}

export interface AssistantCapabilitiesDto {
  /** Which reader understood the words: fixed rules, or a model (private local, Google Gemini, or FastQue IRISH). */
  interpreter: "rules" | "local" | "gemini" | "irish" | "groq" | "race";
  voice: AssistantVoiceOptionsDto;
  actions: AssistantCapabilityDto[];
}

export interface AssistantTranscriptionDto {
  text: string;
  language: string | null;
}

export interface AssistantCapabilityDto {
  id: AssistantActionId;
  title: string;
  kind: "READ" | "WRITE";
  confirmation: boolean;
  state: AssistantCapabilityState;
  examples: string[];
}
