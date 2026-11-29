import { z } from "zod";

/**
 * FastQue Connect Recruitment: recruitment and flexible staffing on top of FastQue Connect.
 * A recruitment conversation is an ordinary Connect conversation between a salon and a
 * professional (the professional sits on the conversation's customer side). Everything here is
 * shared by the API and the website; the server decides every permission, vacancy and amount.
 */

export const CONNECT_RECRUITMENT_FLAG = "CONNECT_RECRUITMENT_ENABLED" as const;

// ---------- Inbox categories ----------
export const CONNECT_INBOX_CATEGORIES = [
  "CUSTOMERS",
  "RECRUITMENT",
  "JOB_APPLICATIONS",
  "PART_TIME",
  "INSTANT_HIRING",
  "EMPLOYEES",
  "FREELANCERS",
  "PARTNERS",
  "SUPPORT",
] as const;
export type ConnectInboxCategory = (typeof CONNECT_INBOX_CATEGORIES)[number];
/** Stored on recruitment conversations only; booking conversations are always CUSTOMERS. */
export type ConnectRecruitmentCategory = Exclude<ConnectInboxCategory, "CUSTOMERS">;
export const CONNECT_INBOX_CATEGORY_LABEL: Record<ConnectInboxCategory | "ALL" | "ARCHIVED", string> = {
  ALL: "All",
  CUSTOMERS: "Customers",
  RECRUITMENT: "Recruitment",
  JOB_APPLICATIONS: "Job applications",
  PART_TIME: "Part-time hiring",
  INSTANT_HIRING: "Instant hiring",
  EMPLOYEES: "Employees",
  FREELANCERS: "Freelancers",
  PARTNERS: "Business partners",
  SUPPORT: "Support",
  ARCHIVED: "Archived",
};
export const connectInboxCategoryQuerySchema = z.enum(["ALL", "ARCHIVED", ...CONNECT_INBOX_CATEGORIES]).default("ALL");

// ---------- Professions, employment, availability ----------
export const RECRUIT_PROFESSIONS = [
  "HAIR_STYLIST",
  "BARBER",
  "BEAUTICIAN",
  "MAKEUP_ARTIST",
  "NAIL_TECHNICIAN",
  "SPA_THERAPIST",
  "MEHENDI_ARTIST",
  "RECEPTIONIST",
  "SALON_MANAGER",
  "HELPER",
] as const;
export type RecruitProfession = (typeof RECRUIT_PROFESSIONS)[number];
export const RECRUIT_PROFESSION_LABEL: Record<RecruitProfession, string> = {
  HAIR_STYLIST: "Hair stylist",
  BARBER: "Barber",
  BEAUTICIAN: "Beautician",
  MAKEUP_ARTIST: "Makeup artist",
  NAIL_TECHNICIAN: "Nail technician",
  SPA_THERAPIST: "Spa therapist",
  MEHENDI_ARTIST: "Mehendi artist",
  RECEPTIONIST: "Receptionist",
  SALON_MANAGER: "Salon manager",
  HELPER: "Salon helper",
};

export const RECRUIT_EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "SHIFT", "FREELANCE"] as const;
export type RecruitEmploymentType = (typeof RECRUIT_EMPLOYMENT_TYPES)[number];
export const RECRUIT_EMPLOYMENT_LABEL: Record<RecruitEmploymentType, string> = {
  FULL_TIME: "Full-time",
  PART_TIME: "Part-time",
  SHIFT: "Shift / instant",
  FREELANCE: "Freelance",
};
/** The inbox category a conversation about a job of this type belongs to. */
export function categoryForEmployment(t: RecruitEmploymentType | null | undefined): ConnectRecruitmentCategory {
  switch (t) {
    case "PART_TIME":
      return "PART_TIME";
    case "SHIFT":
      return "INSTANT_HIRING";
    case "FREELANCE":
      return "FREELANCERS";
    default:
      return "RECRUITMENT";
  }
}

export const RECRUIT_PAY_UNITS = ["HOUR", "DAY", "MONTH", "SHIFT"] as const;
export type RecruitPayUnit = (typeof RECRUIT_PAY_UNITS)[number];

export const RECRUIT_AVAILABILITY = ["AVAILABLE_NOW", "TODAY", "TOMORROW", "THIS_WEEKEND", "UNAVAILABLE"] as const;
export type RecruitAvailability = (typeof RECRUIT_AVAILABILITY)[number];

export type RecruitBadge =
  | { kind: "AVAILABLE_NOW" | "TODAY" | "TOMORROW" | "THIS_WEEKEND" | "UNAVAILABLE" | "OPEN_TO_FULL_TIME"; label: string }
  | { kind: "NEXT_SHIFT"; label: string; at: string };

const IST_OFFSET_MIN = 330;
/** Calendar date (YYYY-MM-DD) of an instant in India Standard Time. */
export function istDate(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}
function istWeekday(d: Date): number {
  return new Date(d.getTime() + IST_OFFSET_MIN * 60_000).getUTCDay();
}

/**
 * Availability badges from what the professional stated and their real upcoming shifts. A
 * stated status goes stale: "Available now" lasts until `availableUntil` (or 4 hours after it was
 * set), "Today" / "Tomorrow" / "This weekend" until that day passes.
 */
export function availabilityBadges(
  p: {
    availability: RecruitAvailability;
    availabilitySetAt: Date | null;
    availableUntil: Date | null;
    openToFullTime: boolean;
  },
  nextShiftAt: Date | null,
  now = new Date(),
): RecruitBadge[] {
  const out: RecruitBadge[] = [];
  const set = p.availabilitySetAt ?? now;
  const today = istDate(now);
  let status: RecruitAvailability = p.availability;
  if (status === "AVAILABLE_NOW") {
    const until = p.availableUntil ?? new Date(set.getTime() + 4 * 3_600_000);
    if (until <= now) status = "UNAVAILABLE";
  } else if (status === "TODAY") {
    if (istDate(set) !== today) status = "UNAVAILABLE";
  } else if (status === "TOMORROW") {
    const tomorrowOfSet = istDate(new Date(set.getTime() + 86_400_000));
    if (tomorrowOfSet < today) status = "UNAVAILABLE";
    else if (tomorrowOfSet === today) status = "TODAY";
  } else if (status === "THIS_WEEKEND") {
    // Valid until the Sunday after it was set.
    const daysToSunday = (7 - istWeekday(set)) % 7;
    const sunday = istDate(new Date(set.getTime() + daysToSunday * 86_400_000));
    if (sunday < today) status = "UNAVAILABLE";
  }
  const labels: Record<RecruitAvailability, string> = {
    AVAILABLE_NOW: "Available now",
    TODAY: "Available today",
    TOMORROW: "Available tomorrow",
    THIS_WEEKEND: "Available this weekend",
    UNAVAILABLE: "Unavailable",
  };
  out.push({ kind: status, label: labels[status] });
  if (nextShiftAt && nextShiftAt > now) out.push({ kind: "NEXT_SHIFT", label: "Next shift", at: nextShiftAt.toISOString() });
  if (p.openToFullTime) out.push({ kind: "OPEN_TO_FULL_TIME", label: "Open to full-time" });
  return out;
}

// ---------- Offers and negotiation ----------
export const RECRUIT_WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour).");
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const paise = z.number().int().min(0).max(100_000_000);
const optText = (max: number) => z.string().trim().max(max).optional();

/** Terms of a one-off shift. Amounts in paise. */
export const recruitShiftTermsSchema = z
  .object({
    kind: z.literal("SHIFT"),
    date: ymd,
    startTime: hhmm,
    endTime: hhmm,
    breakMinutes: z.number().int().min(0).max(240).default(0),
    reportingTime: hhmm.optional(),
    hourlyRatePaise: paise.optional(),
    /** The guaranteed total for the shift. */
    totalPaise: paise,
    incentives: optText(300),
    note: optText(500),
  })
  .refine((t) => t.endTime > t.startTime, { message: "The shift must end after it starts (overnight shifts are not supported).", path: ["endTime"] })
  .refine((t) => payableMinutes(t) >= 30, { message: "A shift must have at least 30 payable minutes.", path: ["breakMinutes"] })
  .refine((t) => !t.reportingTime || t.reportingTime <= t.startTime, { message: "Reporting time must be at or before the start.", path: ["reportingTime"] });
export type RecruitShiftTerms = z.infer<typeof recruitShiftTermsSchema>;

/** Terms of a job (full-time, part-time or freelance engagement). */
export const recruitEmploymentTermsSchema = z
  .object({
    kind: z.literal("EMPLOYMENT"),
    employmentType: z.enum(RECRUIT_EMPLOYMENT_TYPES),
    payUnit: z.enum(RECRUIT_PAY_UNITS),
    payPaise: paise,
    days: z.array(z.enum(RECRUIT_WEEKDAYS)).max(7).default([]),
    startTime: hhmm.optional(),
    endTime: hhmm.optional(),
    joiningDate: ymd.optional(),
    duration: optText(120),
    incentives: optText(300),
    accommodation: z.boolean().optional(),
    benefits: optText(500),
    note: optText(500),
  })
  .refine((t) => !t.startTime || !t.endTime || t.endTime > t.startTime, { message: "End time must be after the start time.", path: ["endTime"] });
export type RecruitEmploymentTerms = z.infer<typeof recruitEmploymentTermsSchema>;

export const recruitTermsSchema = z.union([recruitShiftTermsSchema, recruitEmploymentTermsSchema]);
export type RecruitTerms = RecruitShiftTerms | RecruitEmploymentTerms;

function toMin(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
export function payableMinutes(t: { startTime: string; endTime: string; breakMinutes?: number }): number {
  return Math.max(0, toMin(t.endTime) - toMin(t.startTime) - (t.breakMinutes ?? 0));
}
export function payableHours(t: { startTime: string; endTime: string; breakMinutes?: number }): number {
  return Math.round((payableMinutes(t) / 60) * 100) / 100;
}

export const RECRUIT_OFFER_STATUSES = ["OPEN", "AGREED", "CONFIRMED", "DECLINED", "WITHDRAWN", "EXPIRED"] as const;
export type RecruitOfferStatus = (typeof RECRUIT_OFFER_STATUSES)[number];
export type RecruitSide = "SALON" | "PROFESSIONAL";

export interface RecruitOfferState {
  status: RecruitOfferStatus;
  currentVersion: number;
  salonAcceptedVersion: number | null;
  proAcceptedVersion: number | null;
  expiresAt: Date | null;
}
export type RecruitOfferAction =
  | { type: "COUNTER"; side: RecruitSide }
  | { type: "ACCEPT"; side: RecruitSide; version: number }
  | { type: "CONFIRM"; side: RecruitSide; version: number }
  | { type: "DECLINE"; side: RecruitSide }
  | { type: "WITHDRAW"; side: RecruitSide };
export type RecruitOfferOutcome =
  | { ok: true; next: RecruitOfferState; book: boolean }
  | { ok: false; code: "OFFER_CLOSED" | "OFFER_EXPIRED" | "STALE_VERSION" | "NOT_YOUR_MOVE" | "NOT_ALLOWED"; message: string };

/**
 * The negotiation state machine. Every counter creates a new version that the proposer has
 * accepted by proposing it. When both sides have accepted the same (current) version the terms
 * are agreed; the shift or job is booked only when the professional gives the final yes, either
 * by accepting the salon's version or by confirming after the salon accepted theirs. Booking is
 * the caller's job (it checks vacancies and overlaps in one transaction).
 */
export function applyOfferAction(s: RecruitOfferState, a: RecruitOfferAction, now = new Date()): RecruitOfferOutcome {
  const live = s.status === "OPEN" || s.status === "AGREED";
  if (!live) return { ok: false, code: "OFFER_CLOSED", message: `This offer is ${s.status.toLowerCase()}.` };
  if (s.expiresAt && s.expiresAt <= now && a.type !== "WITHDRAW" && a.type !== "DECLINE")
    return { ok: false, code: "OFFER_EXPIRED", message: "This offer has expired." };
  const mine = (side: RecruitSide) => (side === "SALON" ? "salonAcceptedVersion" : "proAcceptedVersion");
  switch (a.type) {
    case "COUNTER": {
      const v = s.currentVersion + 1;
      return {
        ok: true,
        book: false,
        next: { ...s, status: "OPEN", currentVersion: v, salonAcceptedVersion: a.side === "SALON" ? v : null, proAcceptedVersion: a.side === "PROFESSIONAL" ? v : null },
      };
    }
    case "ACCEPT": {
      if (a.version !== s.currentVersion) return { ok: false, code: "STALE_VERSION", message: "The terms changed. Review the latest version first." };
      if (s[mine(a.side)] === a.version)
        return a.side === "PROFESSIONAL" && s.status === "AGREED"
          ? { ok: true, book: true, next: { ...s, status: "CONFIRMED" } }
          : { ok: false, code: "NOT_YOUR_MOVE", message: "You have already accepted this version. Waiting for the other side." };
      const next: RecruitOfferState = { ...s, [mine(a.side)]: a.version };
      const both = next.salonAcceptedVersion === a.version && next.proAcceptedVersion === a.version;
      if (!both) return { ok: true, book: false, next };
      // The professional accepting the salon's version is the final yes; the salon accepting the
      // professional's counter leaves it for the professional to confirm.
      if (a.side === "PROFESSIONAL") return { ok: true, book: true, next: { ...next, status: "CONFIRMED" } };
      return { ok: true, book: false, next: { ...next, status: "AGREED" } };
    }
    case "CONFIRM": {
      if (a.side !== "PROFESSIONAL") return { ok: false, code: "NOT_ALLOWED", message: "Only the professional confirms agreed terms." };
      if (s.status !== "AGREED") return { ok: false, code: "NOT_YOUR_MOVE", message: "Both sides must accept the same terms first." };
      if (a.version !== s.currentVersion) return { ok: false, code: "STALE_VERSION", message: "The terms changed. Review the latest version first." };
      return { ok: true, book: true, next: { ...s, status: "CONFIRMED" } };
    }
    case "DECLINE":
      return { ok: true, book: false, next: { ...s, status: "DECLINED" } };
    case "WITHDRAW":
      if (a.side !== "SALON") return { ok: false, code: "NOT_ALLOWED", message: "Only the salon can withdraw an offer; you can decline it." };
      return { ok: true, book: false, next: { ...s, status: "WITHDRAWN" } };
  }
}

/** Fields that differ between two versions of terms, for the "what changed" line on a counter. */
export function termsDiff(a: RecruitTerms, b: RecruitTerms): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: string[] = [];
  for (const k of keys) {
    if (k === "note" || k === "kind") continue;
    if (JSON.stringify((a as Record<string, unknown>)[k]) !== JSON.stringify((b as Record<string, unknown>)[k])) out.push(k);
  }
  return out.sort();
}

export function rupees(p: number): string {
  const r = p / 100;
  return `₹${r.toLocaleString("en-IN", { maximumFractionDigits: r % 1 ? 2 : 0 })}`;
}
function hm(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  const hh = h % 12 || 12;
  return m ? `${hh}:${String(m).padStart(2, "0")} ${ap}` : `${hh} ${ap}`;
}
/** One line, e.g. "Sat 6 Dec, 10 AM – 3 PM (5 h) · ₹1,000 guaranteed". */
export function termsLine(t: RecruitTerms): string {
  if (t.kind === "SHIFT") {
    const dt = new Date(`${t.date}T00:00:00Z`);
    const d = `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getUTCDay()]} ${dt.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][dt.getUTCMonth()]}`;
    return `${d}, ${hm(t.startTime)} – ${hm(t.endTime)} (${payableHours(t)} h) · ${rupees(t.totalPaise)} guaranteed`;
  }
  const unit = { HOUR: "hour", DAY: "day", MONTH: "month", SHIFT: "shift" }[t.payUnit];
  const time = t.startTime && t.endTime ? `, ${hm(t.startTime)} – ${hm(t.endTime)}` : "";
  const days = t.days.length ? ` · ${t.days.join(", ")}` : "";
  return `${RECRUIT_EMPLOYMENT_LABEL[t.employmentType]} · ${rupees(t.payPaise)}/${unit}${days}${time}${t.joiningDate ? ` · joining ${t.joiningDate}` : ""}`;
}

/** True when two half-open intervals overlap. */
export function intervalsOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

// ---------- Interviews ----------
export const RECRUIT_INTERVIEW_MODES = ["IN_PERSON", "PHONE", "VIDEO"] as const;
export type RecruitInterviewMode = (typeof RECRUIT_INTERVIEW_MODES)[number];
export const RECRUIT_INTERVIEW_STATUSES = ["PROPOSED", "CONFIRMED", "CANCELLED", "COMPLETED"] as const;

// ---------- Fraud and spam rules ----------
export type RecruitRiskFlag = "ADVANCE_PAYMENT" | "PHISHING" | "HARASSMENT" | "CONTACT_OFF_PLATFORM";
export interface RecruitRiskResult {
  flags: RecruitRiskFlag[];
  /** The rule texts that matched, for the moderation queue. Never a score. */
  matches: string[];
}
const RISK_RULES: { flag: RecruitRiskFlag; re: RegExp }[] = [
  // Asking the professional to pay to get the job.
  { flag: "ADVANCE_PAYMENT", re: /\b(registration|joining|processing|security|training|uniform|kit|document(ation)?|verification)\s+(fee|charge|charges|deposit|amount)\b/i },
  { flag: "ADVANCE_PAYMENT", re: /\b(pay|send|transfer|deposit|jama)\b[^.\n]{0,40}\b(advance|deposit|fee|first|pehle)\b/i },
  { flag: "ADVANCE_PAYMENT", re: /\b(advance|pehle)\s+(payment|paise|amount|fee)\b/i },
  // Credentials and links that try to take an account.
  { flag: "PHISHING", re: /\b(share|send|tell|bata(o|do)?)\b[^.\n]{0,30}\b(otp|pin|cvv|password|upi pin)\b/i },
  { flag: "PHISHING", re: /\b(otp|cvv|upi pin)\b[^.\n]{0,30}\b(share|send|bhejo|batao)\b/i },
  { flag: "PHISHING", re: /\b(kyc|account)\s+(update|verify|verification|suspend(ed)?|block(ed)?)\b[^.\n]{0,60}(https?:\/\/|www\.|bit\.ly|tinyurl)/i },
  { flag: "PHISHING", re: /(https?:\/\/|www\.)(?![^\s]*fastque\.)[^\s]*(bit\.ly|tinyurl|t\.me|wa\.me\/|\.xyz|\.top|\.click)/i },
  // Abuse and threats (deliberately narrow; a person reviews every match).
  { flag: "HARASSMENT", re: /\b(i will (kill|hurt|beat) you|send (me )?(your )?(nude|naked)|sexy photo|randi|kutt?iya|harami|bitch|whore)\b/i },
  { flag: "CONTACT_OFF_PLATFORM", re: /\b(whatsapp|telegram|call)\s+(me\s+)?(on|at)\s+\+?\d[\d\s-]{8,}\b/i },
];
/** Rule-based screening of a recruitment message. A match is a signal for a person, not a verdict. */
export function screenRecruitMessage(body: string | null | undefined): RecruitRiskResult {
  const flags = new Set<RecruitRiskFlag>();
  const matches: string[] = [];
  if (!body) return { flags: [], matches };
  for (const r of RISK_RULES) {
    const m = body.match(r.re);
    if (m) {
      flags.add(r.flag);
      matches.push(m[0].slice(0, 80));
    }
  }
  return { flags: [...flags], matches };
}
export const RECRUIT_RISK_WARNING: Record<RecruitRiskFlag, string> = {
  ADVANCE_PAYMENT: "FastQue never asks professionals to pay to get a job. Do not send money to anyone for a job or shift.",
  PHISHING: "Never share an OTP, PIN, password or card details, and do not open links you were not expecting.",
  HARASSMENT: "This message may be abusive. You can block and report this conversation.",
  CONTACT_OFF_PLATFORM: "For your safety, keep offers and payments inside FastQue so both sides have a record.",
};

// ---------- Action extraction (rules; a suggestion only) ----------
/**
 * Finds a shift proposal in a message such as "Can you do Saturday 10 to 3 for 1000?". Returns
 * null when there is not enough to propose. The result is only a draft: nothing is offered until
 * a person reviews it and sends it as an offer.
 */
export function extractShiftSuggestion(
  body: string,
  now = new Date(),
): { date: string | null; startTime: string; endTime: string; totalPaise: number | null; matched: string } | null {
  const s = body.toLowerCase();
  const time = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to|se)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/;
  const m = s.match(time);
  if (!m) return null;
  let h1 = Number(m[1]);
  let h2 = Number(m[4]);
  const ap1 = m[3];
  const ap2 = m[6] ?? ap1;
  if (h1 > 23 || h2 > 23) return null;
  const to24 = (h: number, ap: string | undefined, other?: number) => {
    if (ap === "pm" && h < 12) return h + 12;
    if (ap === "am" && h === 12) return 0;
    // Without am/pm, salon hours: 1–7 means afternoon/evening when the other end is earlier.
    if (!ap && h >= 1 && h <= 8 && (other === undefined || other >= h)) return h + 12;
    return h;
  };
  h2 = to24(h2, ap2);
  h1 = to24(h1, m[3], undefined);
  if (!m[3] && h1 >= 1 && h1 <= 8 && h1 + 12 < h2) h1 += 12;
  if (h2 <= h1) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const startTime = `${pad(h1)}:${m[2] ?? "00"}`;
  const endTime = `${pad(h2)}:${m[5] ?? "00"}`;
  const amt = s.match(/(?:₹|rs\.?|inr|for)\s*([\d,]{3,7})\b/);
  const totalPaise = amt ? Number(amt[1].replace(/,/g, "")) * 100 : null;
  let date: string | null = null;
  const today = istDate(now);
  if (/\btoday\b|\baaj\b/.test(s)) date = today;
  else if (/\btomorrow\b|\bkal\b/.test(s)) date = istDate(new Date(now.getTime() + 86_400_000));
  else {
    const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const i = days.findIndex((d) => new RegExp(`\\b${d.slice(0, 3)}(${d.slice(3)})?\\b`).test(s));
    if (i >= 0) {
      const ahead = (i - istWeekday(now) + 7) % 7 || 7;
      date = istDate(new Date(now.getTime() + ahead * 86_400_000));
    }
  }
  return { date, startTime, endTime, totalPaise, matched: m[0] };
}

// ---------- System messages ----------
export const RECRUIT_SYSTEM_MESSAGE_TYPES = [
  "APPLICATION_RECEIVED",
  "APPLICATION_ACKNOWLEDGED",
  "SHORTLISTED",
  "INTERVIEW_INVITE",
  "INTERVIEW_CONFIRMED",
  "INTERVIEW_REMINDER",
  "SHIFT_OFFER",
  "OFFER_ACCEPTED",
  "OFFER_DECLINED",
  "SHIFT_REMINDER",
  "ATTENDANCE_REMINDER",
  "SHIFT_COMPLETED",
  "PAYMENT_REMINDER",
  "PAYMENT_CONFIRMED",
  "CANCELLATION",
  "EMERGENCY_REPLACEMENT",
  "JOB_CLOSED",
  "CONNECTION_ACCEPTED",
] as const;
export type RecruitSystemMessageType = (typeof RECRUIT_SYSTEM_MESSAGE_TYPES)[number];

// ---------- Input schemas ----------
const txt = (max: number) => z.string().trim().min(1).max(max);

export const recruitProProfileSchema = z.object({
  displayName: txt(80),
  profession: z.enum(RECRUIT_PROFESSIONS),
  headline: optText(140),
  skills: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  experienceYears: z.number().int().min(0).max(50).default(0),
  city: txt(80),
  locality: optText(80),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  expectedPayPaise: paise.optional(),
  expectedPayUnit: z.enum(RECRUIT_PAY_UNITS).optional(),
  openToFullTime: z.boolean().default(false),
  openToPartTime: z.boolean().default(true),
  /** Recruiter visibility. Off until the professional turns it on. */
  discoverable: z.boolean().default(false),
  /** Show the phone number to salons the professional has connected with. Off by default. */
  sharePhoneWithConnections: z.boolean().default(false),
  portfolioUrl: z.string().trim().url().max(300).optional(),
});
export type RecruitProProfileInput = z.infer<typeof recruitProProfileSchema>;

export const recruitAvailabilitySchema = z.object({
  availability: z.enum(RECRUIT_AVAILABILITY),
  availableUntil: z.string().datetime().optional(),
});

export const recruitJobPostSchema = z
  .object({
    title: txt(120),
    profession: z.enum(RECRUIT_PROFESSIONS),
    employmentType: z.enum(RECRUIT_EMPLOYMENT_TYPES),
    description: txt(3000),
    payMinPaise: paise,
    payMaxPaise: paise,
    payUnit: z.enum(RECRUIT_PAY_UNITS),
    hours: optText(120),
    vacancies: z.number().int().min(1).max(50),
    skills: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  })
  .refine((v) => v.payMaxPaise >= v.payMinPaise, { message: "Maximum pay must be at least the minimum.", path: ["payMaxPaise"] });
export type RecruitJobPostInput = z.infer<typeof recruitJobPostSchema>;

export const recruitJobQuerySchema = z.object({
  city: z.string().trim().max(80).optional(),
  profession: z.enum(RECRUIT_PROFESSIONS).optional(),
  employmentType: z.enum(RECRUIT_EMPLOYMENT_TYPES).optional(),
  q: z.string().trim().max(80).optional(),
  cursor: z.string().uuid().optional(),
});

/** Opening starters the professional can tap; free text is always allowed too. */
export const RECRUIT_STARTERS = [
  { key: "still_available", text: "Is this job still available?" },
  { key: "part_time", text: "Is part-time possible?" },
  { key: "weekends_only", text: "I am available on weekends only. Would that work?" },
  { key: "salary", text: "Can we discuss the salary?" },
  { key: "interview_tomorrow", text: "Can I come for an interview tomorrow?" },
  { key: "accommodation", text: "Is accommodation provided?" },
  { key: "today_shift", text: "I am available for today's shift." },
] as const;

export const recruitContactSchema = z.object({
  intent: z.enum(["CONNECT", "ASK", "REQUEST_INTERVIEW", "APPLY"]),
  starterKey: z.string().max(40).optional(),
  body: z.string().trim().max(2000).optional(),
});

export const recruitConnectionRequestSchema = z.object({
  professionalId: z.string().min(1).max(64),
  message: z.string().trim().max(500).optional(),
  jobPostId: z.string().uuid().optional(),
  purpose: z.enum(["CONNECT", "INVITE_TO_APPLY", "OFFER_SHIFT"]).default("CONNECT"),
});
export const recruitConnectionDecisionSchema = z.object({ decision: z.enum(["ACCEPT", "DECLINE", "IGNORE", "BLOCK"]) });

export const recruitShiftCreateSchema = z.object({
  title: txt(120),
  jobPostId: z.string().uuid().optional(),
  vacancies: z.number().int().min(1).max(50),
  expiresInHours: z.number().int().min(1).max(14 * 24).default(24),
  emergencyReplacement: z.boolean().default(false),
  terms: recruitShiftTermsSchema,
});
export type RecruitShiftCreateInput = z.infer<typeof recruitShiftCreateSchema>;

export const recruitOfferCreateSchema = z.union([
  z.object({ kind: z.literal("SHIFT"), shiftId: z.string().uuid(), terms: recruitShiftTermsSchema.optional(), expiresInHours: z.number().int().min(1).max(14 * 24).optional() }),
  z.object({ kind: z.literal("EMPLOYMENT"), jobPostId: z.string().uuid().optional(), terms: recruitEmploymentTermsSchema, expiresInHours: z.number().int().min(1).max(30 * 24).optional() }),
]);
export const recruitCounterSchema = z.object({ baseVersion: z.number().int().min(1), terms: recruitTermsSchema });
export const recruitOfferDecisionSchema = z.object({ action: z.enum(["ACCEPT", "CONFIRM", "DECLINE", "WITHDRAW"]), version: z.number().int().min(1).optional(), reason: optText(300) });

export const recruitInterviewProposeSchema = z.object({
  mode: z.enum(RECRUIT_INTERVIEW_MODES),
  startsAt: z.string().datetime(),
  durationMinutes: z.number().int().min(10).max(240).default(30),
  location: optText(300),
  note: optText(500),
  applicationId: z.string().uuid().optional(),
});
export const recruitInterviewDecisionSchema = z.object({
  action: z.enum(["CONFIRM", "CANCEL", "COMPLETE"]),
  version: z.number().int().min(1).optional(),
  reason: optText(300),
});

export const recruitAgreementActionSchema = z.object({
  action: z.enum(["COMPLETE", "MARK_PAID", "CONFIRM_PAYMENT", "CANCEL", "NO_SHOW"]),
  reason: optText(300),
});
export const recruitFeedbackSchema = z.object({ rating: z.number().int().min(1).max(5), comment: optText(500) });

export const recruitDiscoverQuerySchema = z.object({
  profession: z.enum(RECRUIT_PROFESSIONS).optional(),
  skill: z.string().trim().max(40).optional(),
  minExperience: z.coerce.number().int().min(0).max(50).optional(),
  city: z.string().trim().max(80).optional(),
  locality: z.string().trim().max(80).optional(),
  maxDistanceKm: z.coerce.number().min(1).max(100).optional(),
  availability: z.enum(["NOW", "TODAY", "WEEKEND", "PART_TIME", "FULL_TIME"]).optional(),
  maxPayPaise: z.coerce.number().int().min(0).optional(),
  minCompletedShifts: z.coerce.number().int().min(0).optional(),
  verifiedOnly: z.coerce.boolean().optional(),
  cursor: z.string().max(80).optional(),
});

export const recruitParticipantPatchSchema = z.object({
  pinned: z.boolean().optional(),
  favourite: z.boolean().optional(),
  markedUnread: z.boolean().optional(),
  archived: z.boolean().optional(),
  muted: z.boolean().optional(),
  labels: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
});

export const recruitSuggestionDecisionSchema = z.object({ decision: z.enum(["DISMISS"]) });

// ---------- DTOs ----------
export interface RecruitCardDto {
  type: "JOB" | "SHIFT_OFFER" | "INTERVIEW" | "AGREEMENT" | "CONNECTION" | "SYSTEM";
  /** The entity the card shows; the client fetches its live state by id. */
  id: string | null;
  systemType?: RecruitSystemMessageType;
}

export interface RecruitOfferRevisionDto {
  version: number;
  proposedBy: RecruitSide;
  terms: RecruitTerms;
  line: string;
  changed: string[];
  createdAt: string;
}
export interface RecruitOfferDto {
  id: string;
  conversationId: string;
  kind: "SHIFT" | "EMPLOYMENT";
  status: RecruitOfferStatus;
  currentVersion: number;
  salonAcceptedVersion: number | null;
  proAcceptedVersion: number | null;
  expiresAt: string | null;
  shift: { id: string; title: string; vacancies: number; filled: number; emergencyReplacement: boolean } | null;
  salon: { id: string; name: string; city: string | null; address: string | null };
  revisions: RecruitOfferRevisionDto[];
  agreementId: string | null;
  /** What the viewer may do now, decided by the server. */
  can: { accept: boolean; confirm: boolean; counter: boolean; decline: boolean; withdraw: boolean };
}
