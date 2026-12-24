import { z } from "zod";
import { Role } from "./enums";

// =============================================================================================
// FastQue Field Sales Tracking & Visit Verification (docs/field-tracking/). Disclosed,
// working-hours-only location of FastQue's OWN field sales employees. Shared by the backend, the
// admin web app and the mobile app so every rule exists exactly once.
// =============================================================================================

export const FIELD_PATHS = {
  root: "field-tracking",
  // Employee (FIELD_EXECUTIVE, EMPLOYEE session)
  me: "me",
  notice: "notice",
  sessions: "sessions",
  end: "end",
  visits: "visits",
  /** Upload-only route: authenticated by the tracking session's own token, never by a login. */
  ingest: "ingest",
  // Admin (admin/...)
  admin: "admin",
  overview: "overview",
  live: "live",
  routes: "routes",
  photo: "photo",
  flags: "flags",
  alerts: "alerts",
  reports: "reports",
  export: "export",
  settings: "settings",
  employees: "employees",
} as const;

/** Header carrying the upload-only tracking token. */
export const FIELD_SESSION_HEADER = "x-field-session";
/** Employees must accept this exact notice before anything is collected. Bump when the text changes. */
export const FIELD_NOTICE_VERSION = "2026-12-2";
export const FIELD_NOTICE_POINTS: readonly string[] = [
  "FastQue records your phone's location during your working hours only, while you are signed in as an employee.",
  "It keeps recording when the app is minimised or the screen is locked. You always see a location notice on your phone while it is on.",
  "It stops by itself when your working hours end, and immediately when you sign out.",
  "It never records before 7:00 AM or after 9:00 PM, whatever working hours are set.",
  "It is used to verify salon visits and plan field work. Only authorised FastQue managers can see it.",
  "Location history is deleted automatically after the retention period shown below.",
  "You can switch location off in your phone settings at any time. Your manager will see that tracking is off.",
];

/** Who may open Field Intelligence. PLATFORM_VIEWER and HR are deliberately left out: this is precise staff location. */
export const FIELD_ADMIN_ROLES = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.SALES_ADMIN] as const;
/** Who may change settings and switch employees on or off. */
export const FIELD_CONFIG_ROLES = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER] as const;

export const FieldErrorCode = {
  DISABLED: "FIELD_TRACKING_DISABLED",
  NOT_ENROLLED: "FIELD_TRACKING_NOT_ENROLLED",
  NOTICE_REQUIRED: "FIELD_TRACKING_NOTICE_REQUIRED",
  OUTSIDE_HOURS: "FIELD_TRACKING_OUTSIDE_HOURS",
  SESSION_ENDED: "FIELD_TRACKING_SESSION_ENDED",
  FORBIDDEN: "FIELD_TRACKING_FORBIDDEN",
  NOT_FOUND: "FIELD_TRACKING_NOT_FOUND",
  BAD_PHOTO: "FIELD_TRACKING_BAD_PHOTO",
} as const;

// ---------- Working hours (India Standard Time) ----------

export interface FieldWorkHours {
  /** "HH:MM", IST. */
  start: string;
  end: string;
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
}

/**
 * Staff are never tracked outside these hours (IST), for their privacy. Not a setting: working hours can
 * be shorter, never longer, and hours stored outside the limits are cut to them.
 */
export const FIELD_EARLIEST_START = "07:00";
export const FIELD_LATEST_END = "21:00";

const IST_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** "YYYY-MM-DD" of an instant, in IST. */
export function fieldDateKey(at: Date): string {
  return new Date(at.getTime() + IST_MS).toISOString().slice(0, 10);
}
/** Instant at which an IST calendar date starts. */
export function fieldDayStart(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T00:00:00Z`).getTime() - IST_MS);
}

/** False between 9 PM and 7 AM in India: nothing about a field employee is recorded then. */
export function fieldTrackingAllowedAt(at: Date): boolean {
  const day = fieldDayStart(fieldDateKey(at)).getTime();
  return at.getTime() >= day + minutesOf(FIELD_EARLIEST_START) * 60_000 && at.getTime() < day + minutesOf(FIELD_LATEST_END) * 60_000;
}

/** Is `now` inside working hours, when does today's window end, and when does the next one start? */
export function fieldWorkWindow(now: Date, hours: FieldWorkHours): { within: boolean; start: Date | null; end: Date | null; nextStart: Date | null } {
  const from = Math.max(minutesOf(hours.start), minutesOf(FIELD_EARLIEST_START));
  const to = Math.min(minutesOf(hours.end), minutesOf(FIELD_LATEST_END));
  if (from >= to) return { within: false, start: null, end: null, nextStart: null };
  const today = fieldDayStart(fieldDateKey(now)).getTime();
  let nextStart: Date | null = null;
  let current: { start: Date; end: Date } | null = null;
  for (let i = 0; i <= 7; i++) {
    const day = today + i * DAY_MS;
    if (!hours.days.includes(new Date(day + IST_MS).getUTCDay())) continue;
    const start = new Date(day + from * 60_000);
    const end = new Date(day + to * 60_000);
    if (now >= start && now < end) current = { start, end };
    else if (start > now) {
      nextStart = start;
      break;
    }
  }
  return { within: !!current, start: current?.start ?? null, end: current?.end ?? null, nextStart };
}

// ---------- Settings ----------

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 10:00.").refine(
  (t) => minutesOf(t) >= minutesOf(FIELD_EARLIEST_START) && minutesOf(t) <= minutesOf(FIELD_LATEST_END),
  "Staff can only be tracked between 7:00 AM and 9:00 PM.",
);
const days = z.array(z.number().int().min(0).max(6)).min(1).max(7).transform((d) => [...new Set(d)].sort());

export const fieldSettingsSchema = z
  .object({
    workStart: hhmm,
    workEnd: hhmm,
    workDays: days,
    /** Seconds between points while moving (30–60). */
    movingIntervalSec: z.number().int().min(30).max(60),
    /** Seconds between points while stationary (2–5 minutes). */
    stationaryIntervalSec: z.number().int().min(120).max(300),
    /** Seconds between uploads. Longer = less battery, data and database use; the live map is that much older. */
    uploadIntervalSec: z.number().int().min(30).max(900),
    geofenceMeters: z.number().int().min(20).max(500),
    maxAccuracyMeters: z.number().int().min(20).max(500),
    maxSpeedKmh: z.number().int().min(60).max(400),
    /** No update for this long: shown as offline. */
    offlineMinutes: z.number().int().min(6).max(120),
    /** No update for this long: an interruption alert is raised. */
    interruptionMinutes: z.number().int().min(10).max(240),
    repeatVisitHours: z.number().int().min(1).max(72),
    locationRetentionDays: z.number().int().min(7).max(365),
    photoRetentionDays: z.number().int().min(30).max(1095),
    /** Whether sales managers (SALES_ADMIN) may open Field Intelligence, or only admins and co-founders. */
    salesManagersCanView: z.boolean(),
  })
  .strict()
  .refine((s) => minutesOf(s.workEnd) > minutesOf(s.workStart), { message: "Work must end after it starts, on the same day.", path: ["workEnd"] })
  .refine((s) => s.interruptionMinutes * 60 > s.uploadIntervalSec + s.stationaryIntervalSec, {
    message: "The interruption alert must be longer than the upload and stationary intervals together.",
    path: ["interruptionMinutes"],
  })
  .refine((s) => s.offlineMinutes * 60 > s.uploadIntervalSec + s.stationaryIntervalSec, {
    message: "The offline limit must be longer than the upload and stationary intervals together.",
    path: ["offlineMinutes"],
  });
export type FieldSettings = z.infer<typeof fieldSettingsSchema>;

export const FIELD_DEFAULT_SETTINGS: FieldSettings = {
  workStart: FIELD_EARLIEST_START,
  workEnd: FIELD_LATEST_END,
  workDays: [1, 2, 3, 4, 5, 6],
  movingIntervalSec: 45,
  stationaryIntervalSec: 180,
  uploadIntervalSec: 60,
  geofenceMeters: 75,
  maxAccuracyMeters: 100,
  maxSpeedKmh: 150,
  offlineMinutes: 10,
  interruptionMinutes: 20,
  repeatVisitHours: 4,
  locationRetentionDays: 90,
  photoRetentionDays: 180,
  salesManagersCanView: true,
};

export const fieldEnrollmentSchema = z
  .object({
    enabled: z.boolean(),
    /** Null = use the company working hours. */
    hours: z.object({ start: hhmm, end: hhmm, days }).strict().refine((h) => minutesOf(h.end) > minutesOf(h.start), "Work must end after it starts, on the same day.").nullable().optional(),
  })
  .strict();
export type FieldEnrollmentInput = z.infer<typeof fieldEnrollmentSchema>;

// ---------- Employee app ----------

export const FIELD_PERMISSIONS = ["GRANTED", "APPROXIMATE", "DENIED"] as const;
export type FieldPermission = (typeof FIELD_PERMISSIONS)[number];
export const FIELD_MOTIONS = ["MOVING", "STATIONARY"] as const;
export type FieldMotion = (typeof FIELD_MOTIONS)[number];
export const FIELD_END_REASONS = ["LOGOUT", "WORK_HOURS_END", "SWITCHED_OFF", "REPLACED"] as const;
export type FieldEndReason = (typeof FIELD_END_REASONS)[number];

/** Events the phone may report about itself. */
export const FIELD_DEVICE_EVENTS = ["PERMISSION_REVOKED", "PERMISSION_REDUCED", "PERMISSION_GRANTED", "GPS_DISABLED", "GPS_ENABLED"] as const;
export type FieldDeviceEvent = (typeof FIELD_DEVICE_EVENTS)[number];
export type FieldEventType = FieldDeviceEvent | "SESSION_STARTED" | "SESSION_ENDED" | "INTERRUPTED" | "RESUMED";

const lat = z.number().finite().min(-90).max(90);
const lng = z.number().finite().min(-180).max(180);
const iso = z.string().datetime({ offset: true });

export const fieldStartSchema = z
  .object({
    deviceId: z.string().min(8).max(80),
    platform: z.enum(["android", "ios"]),
    appVersion: z.string().max(40).optional(),
    permission: z.enum(FIELD_PERMISSIONS),
    gpsEnabled: z.boolean(),
  })
  .strict();
export type FieldStartInput = z.infer<typeof fieldStartSchema>;

export const fieldEndSchema = z.object({ reason: z.enum(["LOGOUT", "WORK_HOURS_END"]) }).strict();

export const fieldPointSchema = z
  .object({
    at: iso,
    lat,
    lng,
    accuracy: z.number().finite().min(0).max(100_000).nullable(),
    speed: z.number().finite().min(0).max(500).nullable().optional(),
    heading: z.number().finite().min(0).max(360).nullable().optional(),
    mocked: z.boolean().optional(),
    motion: z.enum(FIELD_MOTIONS),
  })
  .strict();
export type FieldPointInput = z.infer<typeof fieldPointSchema>;

export const FIELD_MAX_BATCH = 200;
export const fieldIngestSchema = z
  .object({
    /** Phone clock at the moment of sending: lets the server spot a changed clock. */
    sentAt: iso,
    points: z.array(fieldPointSchema).max(FIELD_MAX_BATCH),
    events: z.array(z.object({ type: z.enum(FIELD_DEVICE_EVENTS), at: iso }).strict()).max(50).default([]),
  })
  .strict();
export type FieldIngestInput = z.infer<typeof fieldIngestSchema>;
export interface FieldIngestResult {
  accepted: number;
  ignored: number;
  /** False once the session is over: the phone must stop collecting. */
  active: boolean;
}

export const FIELD_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
/** Multipart fields that go with the photo (all arrive as text). */
export const fieldVisitMetaSchema = z
  .object({
    /** Made on the phone; the same capture sent twice creates one visit. */
    captureId: z.string().uuid(),
    lat: z.coerce.number().pipe(lat),
    lng: z.coerce.number().pipe(lng),
    accuracy: z.coerce.number().finite().min(0).max(100_000),
    capturedAt: iso,
    sentAt: iso,
    mocked: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  })
  .strict();
export type FieldVisitMeta = z.infer<typeof fieldVisitMetaSchema>;

export interface FieldMeDto {
  enrolled: boolean;
  notice: { version: string; points: string[]; accepted: boolean; locationRetentionDays: number };
  hours: FieldWorkHours;
  withinHours: boolean;
  endsAt: string | null;
  nextStartAt: string | null;
  intervals: { movingSec: number; stationarySec: number; uploadSec: number };
}
export interface FieldSessionStartDto {
  sessionId: string;
  /** Upload-only secret: can add locations to this one session and nothing else. */
  token: string;
  endsAt: string;
  intervals: FieldMeDto["intervals"];
}
export interface FieldVisitResultDto {
  visitId: string;
  shopName: string;
  matched: "SALON" | "LEAD" | "NONE";
  distanceMeters: number | null;
  capturedAt: string;
}

// ---------- Admin ----------

export const FIELD_STATUSES = ["ACTIVE", "TRAVELLING", "STATIONARY", "OFFLINE", "TRACKING_DISABLED", "OFF_DUTY"] as const;
export type FieldStatus = (typeof FIELD_STATUSES)[number];
export const FIELD_STATUS_LABELS: Record<FieldStatus, string> = {
  ACTIVE: "Active",
  TRAVELLING: "Travelling",
  STATIONARY: "Stationary",
  OFFLINE: "Offline",
  TRACKING_DISABLED: "Tracking disabled",
  OFF_DUTY: "Off duty",
};

export const FIELD_FLAG_TYPES = [
  "MOCK_LOCATION",
  "IMPOSSIBLE_SPEED",
  "ABNORMAL_MOVEMENT",
  "CLOCK_MISMATCH",
  "DUPLICATE_PHOTO",
  "SIMILAR_PHOTO",
  "REPEATED_VISIT",
  "RAPID_VISITS",
  "OUTSIDE_GEOFENCE",
  "ROUTE_MISMATCH",
  "LOW_ACCURACY_VISIT",
  "OUTSIDE_HOURS_VISIT",
  "NAME_MISMATCH",
  "PERMISSION_REVOKED",
  "GPS_DISABLED",
  "TRACKING_INTERRUPTED",
] as const;
export type FieldFlagType = (typeof FIELD_FLAG_TYPES)[number];
export const FIELD_FLAG_LABELS: Record<FieldFlagType, string> = {
  MOCK_LOCATION: "Possible fake GPS app",
  IMPOSSIBLE_SPEED: "Impossible travel speed",
  ABNORMAL_MOVEMENT: "Unusual movement pattern",
  CLOCK_MISMATCH: "Phone clock looks wrong",
  DUPLICATE_PHOTO: "Same photo used before",
  SIMILAR_PHOTO: "Photo very similar to an earlier one",
  REPEATED_VISIT: "Same salon visited again soon",
  RAPID_VISITS: "Visits too close together in time",
  OUTSIDE_GEOFENCE: "Photo taken away from the salon",
  ROUTE_MISMATCH: "Visit location differs from the route",
  LOW_ACCURACY_VISIT: "Weak GPS at the visit",
  OUTSIDE_HOURS_VISIT: "Visit outside working hours",
  NAME_MISMATCH: "Name on the photo differs from the salon",
  PERMISSION_REVOKED: "Location permission removed",
  GPS_DISABLED: "Phone location switched off",
  TRACKING_INTERRUPTED: "Tracking interrupted",
};
export const FIELD_FLAG_STATUSES = ["OPEN", "CLEARED", "CONFIRMED"] as const;
export type FieldFlagStatus = (typeof FIELD_FLAG_STATUSES)[number];
export type FieldSeverity = "LOW" | "MEDIUM" | "HIGH";

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Use a real date.");
const text = (n: number) => z.string().trim().min(1).max(n).optional();
const filterShape = { from: dateKey.optional(), to: dateKey.optional(), employeeId: z.string().uuid().optional(), city: text(120), territory: text(80) };
/** Longest range a request may ask for, in days. */
export const FIELD_MAX_RANGE_DAYS = 366;
export const fieldFilterSchema = z.object(filterShape).strict();
export type FieldFilters = z.infer<typeof fieldFilterSchema>;
export const fieldRouteQuerySchema = z.object({ date: dateKey }).strict();
export const fieldFlagQuerySchema = z.object({ ...filterShape, status: z.enum(FIELD_FLAG_STATUSES).optional(), type: z.enum(FIELD_FLAG_TYPES).optional() }).strict();
export type FieldFlagQuery = z.infer<typeof fieldFlagQuerySchema>;
export const fieldFlagReviewSchema = z.object({ status: z.enum(FIELD_FLAG_STATUSES), note: z.string().trim().max(1000).optional() }).strict();
export type FieldFlagReview = z.infer<typeof fieldFlagReviewSchema>;
export const FIELD_REPORT_PERIODS = ["daily", "weekly", "monthly"] as const;
export type FieldReportPeriod = (typeof FIELD_REPORT_PERIODS)[number];
export const fieldReportQuerySchema = z.object({ ...filterShape, period: z.enum(FIELD_REPORT_PERIODS).default("daily") }).strict();
export type FieldReportQuery = z.infer<typeof fieldReportQuerySchema>;
export const fieldExportQuerySchema = z.object({ ...filterShape, period: z.enum(FIELD_REPORT_PERIODS).default("daily"), dataset: z.enum(["performance", "visits", "flags"]).default("performance"), format: z.enum(["xlsx", "csv"]).default("xlsx") }).strict();
export type FieldExportQuery = z.infer<typeof fieldExportQuerySchema>;

export interface FieldEmployeeRef {
  id: string;
  name: string;
  code: string;
  territory: string | null;
}
export interface FieldLiveEmployeeDto {
  employee: FieldEmployeeRef;
  status: FieldStatus;
  /** Plain-language reason for the status ("Location permission removed", "Has not opened the app today"). */
  reason: string | null;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  city: string | null;
  lastLocationAt: string | null;
  lastSeenAt: string | null;
  onDutySince: string | null;
  distanceMetersToday: number;
  visitsToday: number;
  suspectedMock: boolean;
}
export interface FieldAlertDto {
  id: string;
  type: FieldEventType;
  employee: FieldEmployeeRef;
  at: string;
  detail: string | null;
}
export interface FieldLiveDto {
  generatedAt: string;
  employees: FieldLiveEmployeeDto[];
  alerts: FieldAlertDto[];
}
export interface FieldVisitDto {
  id: string;
  employee: FieldEmployeeRef;
  shopName: string;
  salonId: string | null;
  leadId: string | null;
  leadStatus: string | null;
  city: string | null;
  lat: number;
  lng: number;
  accuracy: number;
  capturedAt: string;
  receivedAt: string;
  hasPhoto: boolean;
  distanceMeters: number | null;
  withinGeofence: boolean;
  /** Time spent near the visit location, from tracked points. Null when tracking has too little data. */
  durationMinutes: number | null;
  ocr: { status: string; text: string | null; matchPercent: number | null };
  openFlags: number;
}
export interface FieldRoutePointDto {
  at: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  speedKmh: number | null;
  motion: FieldMotion;
  mocked: boolean;
}
export interface FieldRouteDto {
  employee: FieldEmployeeRef;
  date: string;
  distanceMeters: number;
  points: FieldRoutePointDto[];
  visits: FieldVisitDto[];
  events: FieldAlertDto[];
}
export interface FieldFlagDto {
  id: string;
  type: FieldFlagType;
  severity: FieldSeverity;
  status: FieldFlagStatus;
  employee: FieldEmployeeRef;
  visitId: string | null;
  shopName: string | null;
  at: string;
  detail: string;
  reviewNote: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
}
export interface FieldPerformanceRow {
  period: string;
  employee: FieldEmployeeRef;
  trackedMinutes: number;
  distanceMeters: number;
  visits: number;
  uniqueSalons: number;
  visitMinutes: number;
  newLeads: number;
  onboarded: number;
  activated: number;
  openFlags: number;
}
export interface FieldOverviewDto {
  from: string;
  to: string;
  totals: Omit<FieldPerformanceRow, "period" | "employee"> & {
    averageVisitMinutes: number | null;
    /** Of the leads visited in this period, how many are onboarded today (percent). */
    visitedLeads: number;
    visitedLeadsOnboarded: number;
    visitConversionPercent: number | null;
  };
}
export interface FieldEmployeeAdminDto extends FieldEmployeeRef {
  enabled: boolean;
  hours: FieldWorkHours | null;
  noticeAcceptedAt: string | null;
}
export interface FieldAdminMetaDto {
  canConfigure: boolean;
  settings: FieldSettings;
  employees: FieldEmployeeAdminDto[];
  cities: string[];
  territories: string[];
  ocrEnabled: boolean;
}

// ---------- Salon names on photographs ----------

/** Words that appear on most salon boards and therefore prove nothing about which salon it is. */
const GENERIC = new Set("the and salon saloon saloons salons hair beauty parlour parlor unisex mens men gents ladies women family spa studio barber barbers barbershop shop cut cuts cutting makeup academy professional since open".split(" "));

export function fieldNameTokens(name: string): string[] {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1);
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/** 0–1: how much of `name` can be read in the OCR text. Tolerates small OCR mistakes; generic words count little. */
export function fieldNameMatch(name: string, ocrText: string): number {
  const wanted = [...new Set(fieldNameTokens(name))];
  const seen = fieldNameTokens(ocrText);
  if (!wanted.length || !seen.length) return 0;
  const distinctive = wanted.filter((t) => !GENERIC.has(t));
  const weight = (t: string) => (distinctive.length && GENERIC.has(t) ? 0.15 : 1) * Math.min(t.length, 8);
  let got = 0;
  let total = 0;
  for (const t of wanted) {
    total += weight(t);
    // Neighbouring words are also tried joined, because boards and OCR split names differently.
    const best = seen.reduce((m, w, i) => {
      const pair = i + 1 < seen.length ? w + seen[i + 1] : w;
      const score = Math.max(...[w, pair].map((x) => 1 - editDistance(t, x) / Math.max(t.length, x.length)));
      return Math.max(m, score);
    }, 0);
    if (best >= 0.7) got += weight(t) * best;
  }
  return Math.round((got / total) * 100) / 100;
}
