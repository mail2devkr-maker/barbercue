import { z } from 'zod';
import { TALENT_PROFESSION_SLUGS, type TalentPublicProfile } from './talent';

/* FastQue Talent Phase 3: instant hiring, attendance, offline payment records and disputes. */

export const TALENT_SHIFT_KINDS = ['HOURLY', 'HALF_DAY', 'FULL_DAY', 'WEEKEND', 'FESTIVAL', 'WEDDING', 'EMERGENCY', 'SEASONAL', 'MULTI_DAY'] as const;
export const TALENT_SHIFT_STATUS = ['DRAFT', 'PUBLISHED', 'FILLED', 'EXPIRED', 'CANCELLED', 'CLOSED'] as const;
export const TALENT_BOOKING_STATUS = [
  'APPLIED', 'SELECTED', 'ACCEPTED', 'ARRIVAL_PENDING', 'CHECKED_IN', 'STARTED', 'COMPLETED', 'PAYMENT_PENDING', 'CLOSED',
  'DECLINED', 'WITHDRAWN', 'EXPIRED', 'CANCELLED_BY_EMPLOYER', 'CANCELLED_BY_PROFESSIONAL', 'NO_SHOW_PROFESSIONAL', 'NO_SHOW_EMPLOYER', 'DISPUTED', 'DISPUTE_RESOLVED',
] as const;
export const TALENT_PAYMENT_STATUS = ['PENDING', 'EMPLOYER_MARKED_PAID', 'PARTIAL', 'CONFIRMED', 'DISPUTED', 'RESOLVED'] as const;
export const TALENT_PAYMENT_METHODS = ['CASH', 'UPI_DIRECT', 'BANK_TRANSFER', 'OTHER'] as const;
export const TALENT_DISPUTE_REASONS = ['NOT_PAID', 'HOURS_WRONG', 'NO_SHOW_WRONG', 'UNSAFE_WORK', 'HARASSMENT', 'WORK_NOT_DONE', 'CANCELLATION', 'OTHER'] as const;
export type TalentShiftKind = (typeof TALENT_SHIFT_KINDS)[number];
export type TalentShiftStatus = (typeof TALENT_SHIFT_STATUS)[number];
export type TalentBookingStatus = (typeof TALENT_BOOKING_STATUS)[number];
export type TalentPaymentStatus = (typeof TALENT_PAYMENT_STATUS)[number];
export type TalentParty = 'EMPLOYER' | 'PROFESSIONAL';

/** These hold the professional's time; the database refuses two that overlap. */
export const TALENT_BOOKING_LOCKING: TalentBookingStatus[] = ['ACCEPTED', 'ARRIVAL_PENDING', 'CHECKED_IN', 'STARTED'];
export const TALENT_BOOKING_CANCELLABLE: TalentBookingStatus[] = ['ACCEPTED', 'ARRIVAL_PENDING'];
export const TALENT_BOOKING_DISPUTABLE: TalentBookingStatus[] = ['CHECKED_IN', 'STARTED', 'COMPLETED', 'PAYMENT_PENDING', 'CLOSED', 'CANCELLED_BY_EMPLOYER', 'CANCELLED_BY_PROFESSIONAL', 'NO_SHOW_PROFESSIONAL', 'NO_SHOW_EMPLOYER'];

export interface TalentShiftPayInput { payType: 'HOURLY' | 'FIXED'; ratePaise: number; overtimeRatePaise: number; travelPaise: number; scheduledMinutes: number; workedMinutes: number; approvedOvertimeMinutes: number }
/** Overtime is paid only when both sides agreed to it; hourly work is paid for the minutes worked, up to the agreed shift. */
export function talentShiftPay(i: TalentShiftPayInput): { basePaise: number; overtimePaise: number; travelPaise: number; payablePaise: number } {
  const regular = Math.max(0, Math.min(i.workedMinutes, i.scheduledMinutes));
  const overtime = Math.max(0, Math.min(i.workedMinutes - i.scheduledMinutes, i.approvedOvertimeMinutes));
  const basePaise = i.payType === 'FIXED' ? i.ratePaise : Math.round((i.ratePaise * regular) / 60);
  const overtimePaise = Math.round((i.overtimeRatePaise * overtime) / 60);
  return { basePaise, overtimePaise, travelPaise: i.travelPaise, payablePaise: basePaise + overtimePaise + i.travelPaise };
}
export function talentWorkedMinutes(inAt: Date, outAt: Date, startsAt: Date, breakMinutes: number): number {
  const from = Math.max(inAt.getTime(), startsAt.getTime());
  return Math.max(0, Math.floor((outAt.getTime() - from) / 60_000) - breakMinutes);
}
/** Minutes since midnight in India. */
export const istMinutes = (d: Date) => (Math.floor(d.getTime() / 60_000) + 330) % 1440;
export const istDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).getUTCDay();
export function inQuietHours(now: Date, from: number, to: number): boolean {
  if (from === to) return false;
  const m = istMinutes(now);
  return from < to ? m >= from && m < to : m >= from || m < to;
}

// ---------- Schemas ----------
const text = (max: number, min = 1) => z.string().trim().min(min).max(max);
const opt = (max: number) => z.string().trim().max(max).optional().nullable();
const instant = z.string().datetime({ offset: true });
const money = z.number().int().min(0).max(100_000_000);
const minute = z.number().int().min(0).max(1439);
export const talentInstantProfileSchema = z.object({
  enabled: z.boolean(), days: z.array(z.number().int().min(0).max(6)).max(7), fromMinute: minute, toMinute: minute,
  travelKm: z.number().int().min(1).max(100), cities: z.array(text(80, 2)).max(10), lat: z.number().min(-90).max(90).optional().nullable(), lng: z.number().min(-180).max(180).optional().nullable(),
  emergency: z.boolean(), alertsPerDay: z.number().int().min(0).max(20), quietFrom: minute, quietTo: minute,
}).refine((v) => v.toMinute > v.fromMinute, { message: 'The end of the day must be after the start.', path: ['toMinute'] })
  .refine((v) => (v.lat == null) === (v.lng == null), { message: 'Location is incomplete.', path: ['lat'] });
export type TalentInstantProfileInput = z.infer<typeof talentInstantProfileSchema>;
export const talentAvailableNowSchema = z.object({ hours: z.number().int().min(0).max(12) });
export const talentTimeOffSchema = z.object({ startsAt: instant, endsAt: instant }).refine((v) => v.endsAt > v.startsAt, { message: 'End must be after start.', path: ['endsAt'] });
export const talentShiftSchema = z.object({
  kind: z.enum(TALENT_SHIFT_KINDS), title: text(120, 4), profession: z.enum(TALENT_PROFESSION_SLUGS), skills: z.array(text(60)).max(12).default([]), description: text(2000, 20),
  city: text(80, 2), locality: opt(120), addressLine: text(240, 5), startsAt: instant, endsAt: instant, breakMinutes: z.number().int().min(0).max(180).default(0),
  positions: z.number().int().min(1).max(20).default(1), payType: z.enum(['HOURLY', 'FIXED']), ratePaise: money.min(100), overtimeRatePaise: money.default(0), travelPaise: money.default(0), lateCancelPaise: money.default(0),
  freeCancelHours: z.number().int().min(0).max(72).default(6), meals: z.boolean().default(false), mode: z.enum(['SELECT', 'INSTANT']), acceptMinutes: z.number().int().min(10).max(1440).default(120),
  repeatDays: z.number().int().min(1).max(14).default(1),
}).superRefine((v, c) => {
  const mins = (Date.parse(v.endsAt) - Date.parse(v.startsAt)) / 60_000;
  if (mins < 60 || mins > 720) c.addIssue({ code: 'custom', path: ['endsAt'], message: 'A shift lasts 1 to 12 hours. Use repeat for several days.' });
  if (v.breakMinutes >= mins) c.addIssue({ code: 'custom', path: ['breakMinutes'], message: 'The break is longer than the shift.' });
  if (mins > 300 && v.breakMinutes < 30) c.addIssue({ code: 'custom', path: ['breakMinutes'], message: 'A shift longer than 5 hours needs a break of at least 30 minutes.' });
  if (v.payType === 'HOURLY' && v.overtimeRatePaise && v.overtimeRatePaise < v.ratePaise) c.addIssue({ code: 'custom', path: ['overtimeRatePaise'], message: 'Overtime cannot pay less than the normal rate.' });
});
export type TalentShiftInput = z.infer<typeof talentShiftSchema>;
export const talentShiftSearchSchema = z.object({ city: z.string().trim().max(80).optional(), profession: z.string().max(60).optional(), emergency: z.enum(['true', 'false']).optional(), page: z.coerce.number().int().min(1).max(500).default(1) });
export const talentShiftApplySchema = z.object({ sharePhone: z.boolean().default(false), confirmCurrentEmployer: z.boolean().default(false) });
export const talentBookingReasonSchema = z.object({ reason: text(600, 5) });
export const talentScanSchema = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z2-7]{10}$/, 'Enter the 10-character code.'), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() });
export const talentHoursSchema = z.object({ breakMinutes: z.number().int().min(0).max(240) });
export const talentExtensionSchema = z.object({ minutes: z.number().int().min(15).max(240) });
export const talentCorrectionSchema = z.object({ inAt: instant, outAt: instant.optional().nullable(), breakMinutes: z.number().int().min(0).max(240).default(0), reason: text(400, 5) }).refine((v) => !v.outAt || v.outAt > v.inAt, { message: 'Out time must be after in time.', path: ['outAt'] });
export const talentDecisionSchema = z.object({ approve: z.boolean() });
export const talentPaySchema = z.object({ amountPaise: money.min(100), method: z.enum(TALENT_PAYMENT_METHODS), reference: opt(80) });
export const talentIncentiveSchema = z.object({ incentivePaise: money });
export const talentDisputeSchema = z.object({ reason: z.enum(TALENT_DISPUTE_REASONS), details: text(1500, 10) });
export const talentResolveSchema = z.object({ payablePaise: money, note: text(1000, 5) });

// ---------- DTOs ----------
export interface TalentInstantProfileDto { enabled: boolean; days: number[]; fromMinute: number; toMinute: number; travelKm: number; cities: string[]; hasLocation: boolean; emergency: boolean; alertsPerDay: number; quietFrom: number; quietTo: number; availableNowUntil: string | null; expiresAt: string | null; timeOff: { id: string; startsAt: string; endsAt: string }[] }
export interface TalentShiftCard {
  id: string; kind: TalentShiftKind; title: string; profession: string; skills: string[]; description: string; employerName: string; employerId: string; verified: boolean; city: string; locality: string | null; startsAt: string; endsAt: string; breakMinutes: number; positions: number; placesLeft: number;
  payType: 'HOURLY' | 'FIXED'; ratePaise: number; overtimeRatePaise: number; travelPaise: number; lateCancelPaise: number; freeCancelHours: number; meals: boolean; mode: 'SELECT' | 'INSTANT'; status: TalentShiftStatus; distanceKm: number | null; urgent: boolean;
}
export interface TalentPaymentDto { id: string; basePaise: number; overtimePaise: number; travelPaise: number; incentivePaise: number; serviceFeePaise: number; payablePaise: number; confirmedPaise: number; markedPaise: number; balancePaise: number; status: TalentPaymentStatus; entries: { id: string; amountPaise: number; method: string; reference: string | null; status: string; at: string }[] }
export interface TalentBookingDto {
  id: string; status: TalentBookingStatus; shift: TalentShiftCard; addressLine: string | null; professional: TalentPublicProfile | null; phone: string | null; acceptBy: string | null; startsAt: string; endsAt: string; late: boolean; reason: string | null; createdAt: string;
  attendance: { inAt: string | null; outAt: string | null; breakMinutes: number; workedMinutes: number | null; employerStartConfirmed: boolean; employerHoursConfirmed: boolean; distanceM: number | null } | null;
  changes: { id: string; kind: string; proposedBy: TalentParty; minutes: number | null; inAt: string | null; outAt: string | null; breakMinutes: number | null; reason: string | null; status: string }[];
  payment: TalentPaymentDto | null; dispute: { id: string; openedBy: string; reason: string; details: string; status: string; resolution: string | null } | null; timeline: { status: string; at: string }[];
}
export interface TalentEarnings { confirmedPaise: number; awaitingPaise: number; completedShifts: number }
