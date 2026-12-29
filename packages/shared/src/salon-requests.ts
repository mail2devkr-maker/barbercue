import { z } from 'zod';

/**
 * Salons that have not joined FastQue ("non-partner"): a customer asks for a time, FastQue's team phones
 * the salon, and only the salon's own yes confirms it. docs/salon-requests/README.md
 */

/** Which listed businesses may appear. No spas (owner's decision, 28 Dec 2026). */
export const SALON_REQUEST_CATEGORIES = ['UNISEX_SALON', 'BEAUTY_SALON', 'BARBER', 'NAIL_SALON'] as const;

const SALON_WORD = /salon|saloon|parlou?r|parlaur|barber|unisex|hair ?(cut|dress|styl)/i;
const BEAUTY_WORD = /make ?-?over|make ?-?up|\bhair|\bnail|\blash|beauty|\blooks?\b|scissor|\bcut\b|kenchi|geetanjali|habib|toni ?(&|and) ?guy|naturals|lakme|glam|mehndi|\bgroom/i;
const NEVER = /\bdr\b|doctor|clinic|hospital|surger|pa?ediatric|dental|dermatolog|fertility|motorcycle|propert|boutique|private limited|pvt|\boyo\b|training institute|transplant|\bwig|raw hair/i;
const NOT_ALONE = /academy|training|institute|cosmetics|products|health ?care|home services|\bgym|gym$|\bspa\b|massage|slimming|on wheels/i;
/**
 * The lists of businesses also hold doctors, academies and shops filed as salons. A customer sees only
 * a name that reads like a salon; the team can still show any other one after a call.
 */
export function looksLikeSalon(name: string): boolean {
  if (NEVER.test(name)) return false;
  return SALON_WORD.test(name) || (BEAUTY_WORD.test(name) && !NOT_ALONE.test(name));
}

/**
 * The number to dial in India, or null for a number of another country. The lists often leave out the 91
 * or put +1 before an Indian mobile or toll-free number; those are repaired.
 */
export function indianPhone(phone: string | null | undefined): string | null {
  const d = (phone ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (/^(91)?18[06]0\d{6,7}$/.test(d)) return d.replace(/^91/, '');
  if (/^91[1-9]\d{9}$/.test(d)) return `+${d}`;
  if (/^[1-9]\d{9}$/.test(d)) return `+91${d}`;
  return /^1[6-9]\d{9}$/.test(d) ? `+91${d.slice(1)}` : null;
}

const ABROAD = /^(usa|u\.s\.a?\.?|united states( of america)?|america|canada|uk|united kingdom|england|australia|uae|united arab emirates|dubai|saudi arabia|qatar|oman|kuwait|bahrain|pakistan|lahore|karachi|islamabad|nepal|kathmandu|bangladesh|dhaka|sri lanka|singapore|malaysia|philippines|portugal|nigeria|south africa)$/i;
/** True when one whole part of the address is another country: "USA", not "beside California Burrito". */
export function addressAbroad(address: string | null | undefined): boolean {
  return (address ?? '').split(/[,\n|]/).some((x) => ABROAD.test(x.trim()));
}

export const SALON_LISTING_STATUSES = ['TO_CHECK', 'LISTED', 'HIDDEN'] as const;
export type SalonListingStatus = (typeof SALON_LISTING_STATUSES)[number];

/** What the team can record after calling a salon to check its details (not needed before it is shown). */
export const SALON_CHECK_OUTCOMES = {
  YES: 'Yes, show my salon',
  REFUSED: 'Does not want to be shown',
  NO_ANSWER: 'No answer',
  CLOSED_DOWN: 'Wrong number or closed down',
  DO_NOT_CALL: 'Never call us',
} as const;
export type SalonCheckOutcome = keyof typeof SALON_CHECK_OUTCOMES;

/** What the team can record after a call about one customer's request. */
export const SALON_REQUEST_OUTCOMES = {
  YES: 'Yes, confirmed',
  OTHER_TIME: 'Offers another time',
  REFUSED: 'Cannot do it',
  NO_ANSWER: 'No answer',
  CLOSED_DOWN: 'Wrong number or closed down',
  DO_NOT_CALL: 'Never call us',
} as const;
export type SalonRequestOutcome = keyof typeof SALON_REQUEST_OUTCOMES;

export const SALON_REQUEST_STATUSES = ['ASKING', 'OTHER_TIME', 'CONFIRMED', 'DECLINED', 'NO_REPLY', 'CANCELLED'] as const;
export type SalonRequestStatus = (typeof SALON_REQUEST_STATUSES)[number];
export const SALON_REQUEST_OPEN: readonly SalonRequestStatus[] = ['ASKING', 'OTHER_TIME'];

/** At most this many calls to a salon for one request, then the customer is told. */
export const SALON_REQUEST_MAX_CALLS = 2;
export const SALON_REQUEST_MAX_OPEN = 3;
export const SALON_REQUEST_DAYS_AHEAD = 14;
/** Calls are made from 10 AM to 7 PM Indian time. */
export const SALON_CALL_HOURS = { from: 10, to: 19 } as const;
const LEAD_MS = 2 * 3_600_000;
const IST_MS = 330 * 60_000;

/** Minutes since midnight in India. */
export const istMinute = (d: Date): number => Math.floor((d.getTime() + IST_MS) / 60_000) % 1440;
/** 0 = Sunday, in India. */
export const istWeekday = (d: Date): number => new Date(d.getTime() + IST_MS).getUTCDay();

export function salonCallsOpen(now: Date): boolean {
  const m = istMinute(now);
  return m >= SALON_CALL_HOURS.from * 60 && m < SALON_CALL_HOURS.to * 60;
}

/** The earliest time a customer may ask for: two hours of calling time are left to reach the salon. */
export function earliestSalonRequest(now: Date): Date {
  if (salonCallsOpen(now)) return new Date(now.getTime() + LEAD_MS);
  const midnight = now.getTime() - ((now.getTime() + IST_MS) % 86_400_000);
  const today = midnight + SALON_CALL_HOURS.from * 3_600_000;
  return new Date((today > now.getTime() ? today : today + 86_400_000) + LEAD_MS);
}

export interface SalonHours { openMinute: number | null; closeMinute: number | null; closedDays: number[] }

/** Why this time cannot be asked for, or null. Hours the salon has not told us never refuse a time. */
export function salonTimeProblem(at: Date, now: Date, h: SalonHours): 'TOO_SOON' | 'TOO_FAR' | 'CLOSED_DAY' | 'CLOSED_HOURS' | null {
  if (at.getTime() < earliestSalonRequest(now).getTime()) return 'TOO_SOON';
  if (at.getTime() > now.getTime() + SALON_REQUEST_DAYS_AHEAD * 86_400_000) return 'TOO_FAR';
  if (h.closedDays.includes(istWeekday(at))) return 'CLOSED_DAY';
  const m = istMinute(at);
  if (h.openMinute !== null && h.closeMinute !== null && (m < h.openMinute || m >= h.closeMinute)) return 'CLOSED_HOURS';
  return null;
}
export const SALON_TIME_PROBLEMS = {
  TOO_SOON: 'Please choose a later time, so that we can reach the salon by phone first.',
  TOO_FAR: `Please choose a time in the next ${SALON_REQUEST_DAYS_AHEAD} days.`,
  CLOSED_DAY: 'The salon is closed on that day.',
  CLOSED_HOURS: 'The salon is closed at that time.',
} as const;

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).nullish().transform((v) => v || null);
const minute = z.number().int().min(0).max(1439).nullish().transform((v) => v ?? null);

export const salonListingsQuerySchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    city: text(80).optional(),
    q: text(80).optional(),
    /** Only with lat and lng. */
    radiusKm: z.coerce.number().positive().max(500).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(10),
  })
  .strict();
export type SalonListingsQuery = z.infer<typeof salonListingsQuerySchema>;

export const salonRequestCreateSchema = z
  .object({ /** SalonListingDto.id */ listingId: z.string().uuid(), service: text(120).min(2), wantedAt: z.string().datetime(), note: optional(300) })
  .strict();
export type SalonRequestCreateInput = z.infer<typeof salonRequestCreateSchema>;

export const salonRemovalSchema = z.object({ reason: optional(300) }).strict();

export const salonCheckSchema = z
  .object({
    outcome: z.enum(Object.keys(SALON_CHECK_OUTCOMES) as [SalonCheckOutcome, ...SalonCheckOutcome[]]),
    openMinute: minute,
    closeMinute: minute,
    closedDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    priceNote: optional(300),
    note: optional(500),
  })
  .strict()
  .refine((v) => (v.openMinute === null) === (v.closeMinute === null), 'Give both the opening and the closing time, or neither.')
  .refine((v) => v.openMinute === null || v.openMinute < v.closeMinute!, 'The closing time must be after the opening time.');
export type SalonCheckInput = z.infer<typeof salonCheckSchema>;

export const salonRequestCallSchema = z
  .object({
    outcome: z.enum(Object.keys(SALON_REQUEST_OUTCOMES) as [SalonRequestOutcome, ...SalonRequestOutcome[]]),
    /** Which time the salon was asked about, so an answer never lands on a time changed meanwhile. */
    askedAt: z.string().datetime(),
    otherTime: z.string().datetime().nullish().transform((v) => v ?? null),
    priceNote: optional(120),
    note: optional(500),
  })
  .strict()
  .refine((v) => (v.outcome === 'OTHER_TIME') === (v.otherTime !== null), 'Give the other time the salon offers.');
export type SalonRequestCallInput = z.infer<typeof salonRequestCallSchema>;

export interface SalonListingDto {
  id: string;
  name: string;
  category: string;
  addressLine: string | null;
  locality: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  hours: SalonHours;
  priceNote: string | null;
}

/** Offered when a salon cannot take the visit: partners first, then others that can be asked the same way. */
export interface SalonAlternativesDto {
  partners: Array<{ id: string; name: string; slug: string; citySlug: string; countryCode: string; area: string | null; distanceKm: number | null }>;
  others: SalonListingDto[];
}

export interface SalonRequestDto {
  id: string;
  salonName: string;
  salonArea: string | null;
  service: string;
  wantedAt: string;
  otherTime: string | null;
  status: SalonRequestStatus;
  priceNote: string | null;
  createdAt: string;
}

export interface SalonDeskCheckDto {
  prospectId: string;
  name: string;
  category: string;
  phone: string;
  addressLine: string | null;
  locality: string | null;
  city: string | null;
  calls: number;
  lastOutcome: string | null;
  lastCallAt: string | null;
  removalAsked: string | null;
  status: SalonListingStatus;
  hours: SalonHours;
  priceNote: string | null;
}

export interface SalonDeskRequestDto extends SalonRequestDto {
  phone: string | null;
  /** First name only, null when the customer gave none: the salon needs nobody's number. */
  customerName: string | null;
  note: string | null;
  calls: number;
  /** The customer cancelled a confirmed visit and the salon does not know yet. */
  tellSalon: boolean;
}

export interface SalonDeskDto {
  canCall: boolean;
  callsOpen: boolean;
  counts: { toCheck: number; shown: number; hidden: number; asking: number; confirmed: number; notDone: number };
  requests: SalonDeskRequestDto[];
}
