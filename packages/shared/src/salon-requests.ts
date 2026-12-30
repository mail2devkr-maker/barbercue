import { z } from 'zod';

/**
 * Salons that have not joined FastQue ("non-partner"): a customer asks for a time, FastQue's team phones
 * the salon, and only the salon's own yes confirms it. docs/salon-requests/README.md
 */

/** Which listed businesses may appear. No spas (owner's decision, 28 Dec 2026). */
export const SALON_REQUEST_CATEGORIES = ['UNISEX_SALON', 'BEAUTY_SALON', 'BARBER', 'NAIL_SALON'] as const;

const SALON_WORD = /salon|saloon|parlou?r|parlaur|barber|unisex|hair ?(cut|dress|styl)/i;
const BEAUTY_WORD = /make ?-?over|make ?-?up|\bhair|\bnail|\blash|beauty|\blooks?\b|scissor|\bcut\b|kenchi|geetanjali|habib|ton[iy] ?(&|and) ?guy|naturals|lakme|glam|mehndi|\bgroom/i;
/** Salon chains of Delhi NCR, and names that say it in another way or in one word. */
const SALON_NAME = /truefitt|[bd] ?blunt|green trends|head ?master|rawls|noi ?tre|dessange|franck provost|rossano ferretti|marco aldany|bella madonna|affinity|ivory ?room|grace ?(&|n|and) ?blonds|barbar|\b(super)?[ck]uts\b|cutandstyle|cut2cut|spalo+n|nails|hair ?cabin|_hair_|\bsnip\b|\bshave\b|under the dryer|studio11/i;
const NEVER = /\bdr\b|doctor|clinic|hospital|surger|pa?ediatric|dental|dermatolog|fertility|motorcycle|propert|boutique|private limited|pvt|\boyo\b|training institute|transplant|\bwig|raw hair/i;
const NOT_ALONE = /academy|training|institute|cosmetics|products|health ?care|home services|\bgym|gym$|\bspa\b|massage|slimming|on wheels/i;
/**
 * The lists of businesses also hold doctors, academies and shops filed as salons. A customer sees only
 * a name that reads like a salon; the team can still show any other one after a call.
 */
export function looksLikeSalon(name: string): boolean {
  if (NEVER.test(name)) return false;
  return SALON_WORD.test(name) || ((BEAUTY_WORD.test(name) || SALON_NAME.test(name)) && !NOT_ALONE.test(name));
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
/** Kept next to the calls: somebody of the team opened the WhatsApp message for the salon. */
export const SALON_WHATSAPP = 'WHATSAPP';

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
  TOO_SOON: 'Please choose a later time.',
  TOO_FAR: `Please choose a time in the next ${SALON_REQUEST_DAYS_AHEAD} days.`,
  CLOSED_DAY: 'The salon is closed on that day.',
  CLOSED_HOURS: 'The salon is closed at that time.',
} as const;

/** A customer gives a span of time, so that the salon can pick a free moment in it. */
export const SALON_WINDOW_HOURS = { min: 0.5, max: 4 } as const;
export function salonWindowProblem(at: Date, until: Date, h: SalonHours): 'WINDOW' | 'CLOSED_HOURS' | null {
  const len = (until.getTime() - at.getTime()) / 3_600_000;
  if (len < SALON_WINDOW_HOURS.min || len > SALON_WINDOW_HOURS.max || istWeekday(at) !== istWeekday(until)) return 'WINDOW';
  return h.closeMinute !== null && istMinute(until) > h.closeMinute ? 'CLOSED_HOURS' : null;
}
export const SALON_WINDOW_TEXT = 'Please choose from half an hour to four hours on one day.';

/** One service of a salon that has not joined, with the price it shows itself or told us. */
export interface SalonMenuItemDto { id: string; name: string; group: string | null; price: number; /** "from" this price */ from: boolean }
export const SALON_SERVICES_MAX = 8;
export const SALON_MENU_MAX = 300;
/** "Haircut 150" or "Facial from ₹799" on each line, as the caller writes it down. */
export function parseSalonMenu(text: string | null | undefined): Array<{ name: string; price: number; from: boolean }> {
  const seen = new Set<string>();
  const out: Array<{ name: string; price: number; from: boolean }> = [];
  for (const line of (text ?? '').split('\n')) {
    const m = /^(.*?)[\s:=–-]*(?:₹|\brs\.?)?\s*(\d[\d,]*)(?:\.00?)?\s*(?:\/-|rs\.?)?\s*(onwards?|\+)?\s*$/i.exec(line.trim());
    if (!m) continue;
    const from = /\b(from|starting( at)?)$/i.test(m[1].trim()) || Boolean(m[3]);
    const name = m[1].replace(/\b(from|starting( at)?)\s*$/i, '').replace(/[\s:=–-]+$/, '').trim().slice(0, 120);
    const price = Number(m[2].replace(/,/g, ''));
    if (name.length < 2 || price < 1 || price > 500_000 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, price, from });
  }
  return out.slice(0, SALON_MENU_MAX);
}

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
  .object({ /** SalonListingDto.id */ listingId: z.string().uuid(),
    /** From the salon's own price list; `service` is used only for a salon without one. */
    serviceIds: z.array(z.string().uuid()).max(SALON_SERVICES_MAX).default([]),
    service: optional(120),
    wantedAt: z.string().datetime(),
    wantedUntil: z.string().datetime().nullish().transform((v) => v ?? null),
    customerName: text(80).min(2),
    /** We call or message this number with the salon's answer. The salon never gets it. */
    customerPhone: z.string().trim().max(20).transform((v, c) => {
      const n = indianPhone(v);
      if (n && /^\+91[6-9]\d{9}$/.test(n)) return n;
      c.addIssue({ code: 'custom', message: 'Please enter a 10-digit mobile number.' });
      return z.NEVER;
    }),
    note: optional(300),
  })
  .strict()
  .refine((v) => v.serviceIds.length > 0 || (v.service?.length ?? 0) >= 2, 'Please choose a service.');
export type SalonRequestCreateInput = z.infer<typeof salonRequestCreateSchema>;

export const salonRemovalSchema = z.object({ reason: optional(300) }).strict();

export const salonCheckSchema = z
  .object({
    outcome: z.enum(Object.keys(SALON_CHECK_OUTCOMES) as [SalonCheckOutcome, ...SalonCheckOutcome[]]),
    openMinute: minute,
    closeMinute: minute,
    closedDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    priceNote: optional(300),
    /** One service and price on each line; it replaces the salon's price list. Empty leaves the list alone. */
    menu: optional(12_000),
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
    /** With a yes: the exact time the salon chose inside the customer's span. */
    visitAt: z.string().datetime().nullish().transform((v) => v ?? null),
    priceNote: optional(120),
    note: optional(500),
  })
  .strict()
  .refine((v) => (v.outcome === 'OTHER_TIME') === (v.otherTime !== null), 'Give the other time the salon offers.')
  .refine((v) => v.visitAt === null || v.outcome === 'YES', 'An exact time goes with a yes only.');
export type SalonRequestCallInput = z.infer<typeof salonRequestCallSchema>;

/** A photo as Google gives it now. It is shown with its author and "Google Maps", and never kept. */
/** Who made a photo that our team adds. Photos from Google or other websites are not allowed. */
export const SALON_OWN_PHOTO_SOURCES = {
  SALON: 'The salon sent it and agrees to show it on FastQue',
  TEAM: 'Our team took it',
} as const;
export type SalonOwnPhotoSource = keyof typeof SALON_OWN_PHOTO_SOURCES;
export const SALON_OWN_PHOTOS_MAX = 10;
export interface SalonDeskPhotoDto { id: string; url: string }

export interface SalonPhotoDto {
  url: string;
  width: number | null;
  height: number | null;
  author: string | null;
  authorUrl: string | null;
}
/** `more`: how many further photos can be asked for. */
export interface SalonPhotosDto {
  photos: SalonPhotoDto[];
  more: number;
  /** Real photos from the salon or our team, not from Google. */
  own?: boolean;
}

/**
 * Information pages for people who look for such a salon on Google (owner's decision, 29 Dec 2026). They say that
 * the salon is not on FastQue, and offer partner salons nearby. Search and the app never show these salons.
 */
export const SALON_INFO_PATH = 'salon-info';
/** A page needs enough of the salon's own price list to be useful. */
export const SALON_INFO_MIN_SERVICES = 3;
const slugPart = (v: string | null) => (v ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** "geet-salon-noida-44a0170e": the end is the start of the salon's id. */
export function salonInfoSlug(p: { id: string; name: string; city: string | null }): string {
  const full = slugPart(p.name);
  // Short, and never in the middle of a word.
  const name = (full.length > 36 ? full.slice(0, 37).replace(/-[^-]*$/, '') : full).slice(0, 36);
  const city = slugPart(p.city);
  return [name || 'salon', name.endsWith(city) ? '' : city, p.id.slice(0, 8)].filter(Boolean).join('-');
}
export interface SalonInfoCardDto { id: string; slug: string; name: string; area: string | null; city: string | null; services: number; minPrice: number; checkedAt: string }
export interface SalonInfoDto extends SalonInfoCardDto {
  category: string;
  addressLine: string;
  hours: SalonHours;
  menu: SalonMenuItemDto[];
  /** Salons on FastQue that can be booked, nearest first. */
  partners: Array<{ name: string; slug: string; citySlug: string; countryCode: string; area: string | null; distanceKm: number | null }>;
  /** Further information pages nearby. */
  others: SalonInfoCardDto[];
}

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
  /** Its first real photo. */
  coverPhotoUrl: string | null;
  /** The lowest price on the salon's list, null when we have no list. */
  minPrice: number | null;
  /** The price list, only on the salon's own page. */
  menu?: SalonMenuItemDto[];
  /** When the price list was last read or told, null without one. */
  menuCheckedAt?: string | null;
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
  /** The end of the span the customer gave, null for one exact time. */
  wantedUntil: string | null;
  /** Total of the chosen services on the salon's list, null without a list. */
  listPrice: number | null;
  /** One of them only has a "from" price. */
  listPriceFrom: boolean;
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
  /** The last time somebody opened the WhatsApp message for this salon, and who. */
  whatsapp: { at: string; by: string | null } | null;
  photos: SalonDeskPhotoDto[];
  /** Customers can see it. */
  live: boolean;
  /** From the all-India list: admins and co-founders see it, customers never. */
  teamOnly: boolean;
}

/** A state or union territory with its number of salons in the all-India list. */
export interface SalonIndiaStateDto { state: string; salons: number }

export interface SalonDeskRequestDto extends SalonRequestDto {
  phone: string | null;
  /** The salon is told the first name only. */
  customerName: string | null;
  /** For our team to tell the customer the answer. Never for the salon. */
  customerPhone: string | null;
  note: string | null;
  calls: number;
  /** The customer cancelled a confirmed visit and the salon does not know yet. */
  tellSalon: boolean;
  /** Who pressed OK on the booking hooter and calls the salon. */
  takenBy: string | null;
  takenAt: string | null;
}

/** A laptop with the booking hooter. */
export interface HooterDto {
  id: string;
  name: string;
  createdAt: string;
  /** Since the server started, null when it has not asked. */
  lastSeenAt: string | null;
}
/** What every hooter shows. The phone numbers come only to the person who takes the booking. */
export type HooterBookingDto = Pick<SalonRequestDto, 'id' | 'salonName' | 'salonArea' | 'service' | 'wantedAt' | 'wantedUntil' | 'listPrice' | 'listPriceFrom'>;
export interface HooterStateDto {
  name: string;
  bookings: HooterBookingDto[];
  /** Request id to the name of the person who took it, for the last hour. */
  taken: Record<string, string>;
}
export interface HooterTakeDto {
  mine: boolean;
  takenBy: string | null;
  booking: (HooterBookingDto & { address: string | null; salonPhone: string | null; customerName: string | null; customerPhone: string | null; note: string | null }) | null;
}

export interface SalonDeskDto {
  canCall: boolean;
  callsOpen: boolean;
  /** This person may open the all-India list. */
  allIndia: boolean;
  counts: { toCheck: number; shown: number; hidden: number; asking: number; confirmed: number; notDone: number };
  requests: SalonDeskRequestDto[];
}
