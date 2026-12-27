import { Injectable } from '@nestjs/common';
import {
  BookingSource,
  BookingStatus,
  CancellationActor,
  computeCancellationCharge,
  computePercentageDiscountPaise,
  decimalStringToPaise,
  normalizeContactPhone,
  type BookingDetailDto,
} from '@barbercue/shared';
import { matchByName, normalizeText } from '../assistant/assistant-parser';
import { CryptoService } from '../auth/services/crypto.service';
import { AvailabilityService } from '../bookings/availability.service';
import { BookingsService } from '../bookings/bookings.service';
import { CancellationPolicyService } from '../bookings/cancellation-policy.service';
import { ServicePopularityService } from '../bookings/service-popularity.service';
import { AppException } from '../common/exceptions/app.exception';
import {
  addZonedCalendarDays,
  resolveSalonTimeZone,
  utcToZonedDateStr,
  zonedDateToDayOfWeek,
} from '../common/timezone/timezone';
import { CustomerCreditsService } from '../credits/customer-credits.service';
import { OffersService } from '../offers/offers.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { SalonsService } from '../salons/salons.service';
import { ShopPackagesService } from '../shop-packages/shop-packages.service';
import { cgError } from './concierge-config.service';
import type { Actor, Pending } from './concierge-support';

export interface SalonFacts {
  id: string;
  name: string;
  ownerUserId: string;
  zone: string;
  address: string;
  phone: string | null;
  lat: number | null;
  lng: number | null;
  path: string;
  slug: string;
  closedToday: boolean;
  bookingsPaused: boolean;
  queuePaused: boolean;
  onlineDiscountPercent: number;
  /** Null until the owner has chosen it; the stored default says nothing about the salon. */
  serves: 'men only' | 'women only' | 'men and women' | null;
  hours: { dow: number; closed: boolean; open: string; close: string }[];
}
export interface ServiceFact {
  id: string;
  name: string;
  paise: number;
  minutes: number;
  category: string | null;
  /** The owner's own words about the service. */
  about: string | null;
}
export interface Slot {
  start: string;
  hm: string;
}
export interface MyBooking {
  id: string;
  salonId: string;
  salonName: string;
  zone: string;
  start: string;
  services: { id: string; name: string }[];
  staffId: string | null;
  staffName: string | null;
  status: string;
  payablePaise: number;
  slug: string;
}
export type Outcome =
  | { ok: true; kind: 'BOOKED'; bookings: MyBooking[]; needsPayment: boolean }
  | { ok: true; kind: 'RESCHEDULED'; booking: MyBooking }
  | { ok: true; kind: 'CANCELLED'; bookingId: string; chargePaise: number }
  | {
      ok: true;
      kind: 'QUEUED';
      entryId: string;
      token: number;
      ahead: number | null;
      waitMinutes: number | null;
    }
  | { ok: true; kind: 'LEFT_QUEUE' }
  | { ok: false; code: string; message: string };

const ACTIVE = [BookingStatus.CONFIRMED, BookingStatus.PENDING_PAYMENT];
/** A WhatsApp visitor without a FastQue account can hold this many future bookings at one salon. */
const GUEST_MAX_OPEN = 4;

/**
 * Everything the Concierge can look up or change. Each call takes the server-built Actor, so a
 * customer (or a model) can never name another salon, another customer or another conversation.
 * Nothing here writes a booking table directly: bookings and queue places go through the same
 * services as the website and the app, with their own locks and rules.
 */
/** Names people use for a city whose name on FastQue is different. */
const OTHER_CITY_NAMES: [string, string][] = [
  ['bangalore', 'bengaluru'],
  ['gurgaon', 'gurugram'],
  ['bombay', 'mumbai'],
  ['calcutta', 'kolkata'],
  ['madras', 'chennai'],
  ['allahabad', 'prayagraj'],
  ['poona', 'pune'],
  ['दिल्ली', 'delhi'],
  ['मुंबई', 'mumbai'],
  ['बेंगलुरु', 'bengaluru'],
  ['गुरुग्राम', 'gurugram'],
  ['गुड़गांव', 'gurugram'],
  ['नोएडा', 'noida'],
  ['गाज़ियाबाद', 'ghaziabad'],
  ['गाजियाबाद', 'ghaziabad'],
  ['लखनऊ', 'lucknow'],
  ['जयपुर', 'jaipur'],
  ['पुणे', 'pune'],
  ['कोलकाता', 'kolkata'],
];

@Injectable()
export class ConciergeToolsService {
  private readonly cache = new Map<string, { at: number; value: unknown }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly availability: AvailabilityService,
    private readonly policy: CancellationPolicyService,
    private readonly popularity: ServicePopularityService,
    private readonly queue: QueueService,
    private readonly offers: OffersService,
    private readonly packages: ShopPackagesService,
    private readonly credits: CustomerCreditsService,
    private readonly salons: SalonsService,
    private readonly crypto: CryptoService,
  ) {}

  /** Catalogue text only. Availability, queue, offers and bookings are always read fresh. */
  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 30_000) return hit.value as T;
    const value = await load();
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  async salon(salonId: string): Promise<SalonFacts> {
    const s = await this.prisma.salon.findFirst({
      where: { id: salonId, status: 'ACTIVE' },
      include: { city: true, operatingHours: true },
    });
    const zone =
      s &&
      resolveSalonTimeZone({
        timezone: s.timezone,
        countryCode: s.city.countryCode,
      });
    if (!s || !zone)
      throw cgError(
        'CONCIERGE_SALON_UNAVAILABLE',
        'This salon is not available.',
      );
    return {
      id: s.id,
      name: s.name,
      ownerUserId: s.ownerUserId,
      zone,
      address: [s.addressLine, s.landmark, s.city.name]
        .filter(Boolean)
        .join(', '),
      phone: s.showPhoneToCustomers ? s.phone : null,
      lat: s.lat,
      lng: s.lng,
      path: `/${s.city.countryCode.toLowerCase()}/${s.city.slug}/${s.slug}`,
      slug: s.slug,
      closedToday: s.isClosedForToday,
      bookingsPaused: s.bookingsPaused,
      queuePaused:
        s.queuePaused ||
        (!!s.queueClosedUntil && s.queueClosedUntil > new Date()),
      onlineDiscountPercent: s.onlineBookingDiscountPercent,
      serves: s.salonTypeConfirmed
        ? (
            {
              GENTS: 'men only',
              LADIES: 'women only',
              UNISEX: 'men and women',
            } as const
          )[s.salonType]
        : null,
      hours: s.operatingHours.map((h) => ({
        dow: h.dayOfWeek,
        closed: h.isClosed,
        open: h.openTime,
        close: h.closeTime,
      })),
    };
  }

  services(salonId: string): Promise<ServiceFact[]> {
    return this.cached(`svc:${salonId}`, async () => {
      const rows = await this.prisma.service.findMany({
        where: { salonId, isActive: true },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          price: true,
          durationMinutes: true,
          category: true,
          description: true,
        },
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        paise: decimalStringToPaise(r.price.toString()),
        minutes: r.durationMinutes,
        category: r.category,
        about: r.description?.trim().slice(0, 200) || null,
      }));
    });
  }

  async pickServices(salonId: string, ids: string[]): Promise<ServiceFact[]> {
    const all = await this.services(salonId);
    return ids.flatMap((id) => all.find((s) => s.id === id) ?? []);
  }

  /** Services named in a sentence: "haircut and beard trim" gives both, "hair" gives the choices. */
  async findServices(
    salonId: string,
    text: string,
  ): Promise<{ exact: ServiceFact[]; maybe: ServiceFact[] }> {
    const all = await this.services(salonId);
    const exact: ServiceFact[] = [];
    let hay = ` ${normalizeText(text)} `;
    for (const s of [...all].sort((a, b) => b.name.length - a.name.length)) {
      const name = ` ${normalizeText(s.name)} `;
      if (name.trim() && hay.includes(name)) {
        exact.push(s);
        hay = hay.replace(name, ' , ');
      }
    }
    if (exact.length) return { exact: exact.slice(0, 5), maybe: [] };
    const maybe = matchByName(text, all, (s) => s.name);
    return maybe.length === 1
      ? { exact: maybe, maybe: [] }
      : { exact: [], maybe };
  }

  popular(salonId: string) {
    return this.cached(`pop:${salonId}`, () =>
      this.popularity.popularForSalon(salonId),
    );
  }

  async staff(salonId: string, serviceIds: string[]) {
    const rows = await this.availability.listQualifiedStaffForServices(
      salonId,
      serviceIds,
    );
    return rows.map((r) => ({ id: r.id, name: r.displayName }));
  }

  today = (zone: string) => utcToZonedDateStr(new Date(), zone);
  addDays = addZonedCalendarDays;
  dow = zonedDateToDayOfWeek;

  /** Free, future times on one day. Read live every time, never cached. */
  async slots(
    salon: SalonFacts,
    serviceIds: string[],
    day: string,
    staffId?: string | null,
  ): Promise<Slot[]> {
    if (salon.bookingsPaused) return [];
    const rows = await this.availability.getAvailability(
      salon.id,
      serviceIds,
      day,
      staffId ?? undefined,
    );
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: salon.zone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    return rows
      .filter((r) => r.available && Date.parse(r.slotStart) > Date.now())
      .map((r) => ({
        start: r.slotStart,
        hm: fmt.format(new Date(r.slotStart)),
      }));
  }

  async nextFreeDay(
    salon: SalonFacts,
    serviceIds: string[],
    from: string,
    staffId?: string | null,
  ): Promise<{ day: string; slots: Slot[] } | null> {
    for (let i = 1; i <= 7; i++) {
      const day = addZonedCalendarDays(from, i);
      const slots = await this.slots(salon, serviceIds, day, staffId);
      if (slots.length) return { day, slots };
    }
    return null;
  }

  async liveOffers(salonId: string) {
    const now = new Date();
    const rows = await this.prisma.offer.findMany({
      where: {
        salonId,
        status: 'ACTIVE',
        validFrom: { lte: now },
        validTo: { gt: now },
      },
      include: { services: { select: { serviceId: true } } },
      orderBy: { validTo: 'asc' },
      take: 10,
    });
    return rows.map((o) => ({
      id: o.id,
      title: o.title,
      description: o.description,
      validTo: o.validTo,
      serviceIds: o.services.map((s) => s.serviceId),
    }));
  }

  /** The best offer the existing offer rules accept for exactly this visit, or null. */
  async bestOffer(
    salonId: string,
    customerId: string,
    services: ServiceFact[],
    slotStart: string,
  ): Promise<{ id: string; title: string; discountPaise: number } | null> {
    const priced = await this.availability.getServicesOrThrow(
      salonId,
      services.map((s) => s.id),
    );
    let best: { id: string; title: string; discountPaise: number } | null =
      null;
    for (const o of await this.liveOffers(salonId)) {
      const a = await this.offers
        .previewForBooking(
          salonId,
          customerId,
          o.id,
          priced,
          BookingSource.WEB,
          new Date(),
          new Date(slotStart),
        )
        .catch((err: unknown) => {
          if (err instanceof AppException) return null; // the rules said no
          throw err;
        });
      if (a && a.discountAmountPaise > (best?.discountPaise ?? 0))
        best = {
          id: o.id,
          title: a.title,
          discountPaise: a.discountAmountPaise,
        };
    }
    return best;
  }

  packagesFor = (salonId: string) => this.packages.forVisitors(salonId);

  queueStatus = (salonId: string) => this.queue.getQueueStatus(salonId);

  async searchSalons(q: {
    text?: string;
    city?: string;
    lat?: number;
    lng?: number;
    maxPrice?: number;
    cheapest?: boolean;
  }) {
    const page = await this.salons.search({
      ...(q.text ? { service: q.text } : {}),
      ...(q.city ? { city: q.city } : {}),
      ...(q.lat !== undefined && q.lng !== undefined
        ? { lat: q.lat, lng: q.lng }
        : {}),
      ...(q.maxPrice ? { priceMax: q.maxPrice } : {}),
      ...(q.cheapest ? { sort: 'price' as const } : {}),
      limit: 5,
    });
    return page.items;
  }

  async cityIn(text: string) {
    const cities = await this.cities();
    let hay = ` ${normalizeText(text)} `;
    for (const [other, name] of OTHER_CITY_NAMES)
      hay = hay.replace(` ${other} `, ` ${name} `);
    return (
      cities.find((c) => hay.includes(` ${normalizeText(c.name)} `)) ?? null
    );
  }
  /** Cities where FastQue has an open salon, most salons first. */
  cities(): Promise<{ slug: string; name: string }[]> {
    return this.cached('cities', () =>
      this.prisma.city.findMany({
        where: { salons: { some: { status: 'ACTIVE' } } },
        select: { slug: true, name: true },
        orderBy: { salons: { _count: 'desc' } },
      }),
    );
  }

  async faq(salonId: string, text: string) {
    const rows = await this.prisma.cgFaq.findMany({
      where: { salonId, approved: true },
      take: 100,
    });
    // Common words say nothing about the subject, so they do not count on either side.
    const plain = new Set([
      'there',
      'have',
      'does',
      'your',
      'you',
      'what',
      'when',
      'where',
      'which',
      'with',
      'this',
      'that',
      'available',
      'please',
      'salon',
      'shop',
      'kya',
      'hota',
      'hoti',
      'milta',
      'milti',
      'wahan',
      'yahan',
    ]);
    const words = (t: string) =>
      new Set(
        normalizeText(t)
          .split(' ')
          .filter((w) => w.length >= 4 && !plain.has(w)),
      );
    const asked = words(text);
    let best: (typeof rows)[number] | null = null;
    let score = 0;
    for (const r of rows) {
      const known = words(r.question);
      const hits = [...known].filter((w) => asked.has(w)).length;
      const s = known.size ? hits / known.size : 0;
      // Most of what was asked must be covered: "is parking free of charge" is not "is there parking".
      if (s > score && hits / asked.size > 0.5) [best, score] = [r, s];
    }
    return score >= 0.5 ? best : null;
  }

  /** Everything the owner has answered, for the AI to read by meaning instead of by word. */
  async answers(salonId: string) {
    const rows = await this.prisma.cgFaq.findMany({
      where: { salonId, approved: true },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      select: { id: true, question: true, answer: true },
    });
    return rows;
  }

  /** Everybody a customer could be given, whatever the service. */
  async team(salonId: string) {
    const seen = new Map<string, { id: string; name: string }>();
    for (const s of (await this.services(salonId)).slice(0, 12))
      for (const p of await this.staff(salonId, [s.id])) seen.set(p.id, p);
    return [...seen.values()].slice(0, 20);
  }

  async payment(salonId: string) {
    const p = await this.prisma.salonPaymentPolicy.findUnique({
      where: { salonId },
      select: { prepaymentRequirement: true, prepaymentPercentage: true },
    });
    return {
      advanceForOnlineBooking: {
        NONE: 'not required',
        OPTIONAL: 'optional',
        PARTIAL: `${p?.prepaymentPercentage ?? 100}% of the total`,
        FULL: 'full amount',
      }[p?.prepaymentRequirement ?? 'NONE'],
      waysToPay: 'not known here; see salon_answers',
    };
  }

  async styles(salonId: string, text = '') {
    const rows = await this.prisma.cgStyle.findMany({
      where: { salonId, approved: true },
      take: 60,
      orderBy: { updatedAt: 'desc' },
    });
    const photos = await this.prisma.photo.findMany({
      where: { salonId, id: { in: rows.flatMap((r) => r.photoId ?? []) } },
      select: { id: true, url: true },
    });
    const asked = new Set(normalizeText(text).split(' '));
    const active = new Set((await this.services(salonId)).map((s) => s.id));
    return rows
      .map((r) => ({
        ...r,
        serviceIds: r.serviceIds.filter((id) => active.has(id)),
        photoUrl: photos.find((p) => p.id === r.photoId)?.url ?? null,
        score: [r.kind, ...r.tags, ...r.occasions]
          .flatMap((t) => normalizeText(t).split(' '))
          .filter((t) => asked.has(t)).length,
      }))
      .filter((r) => r.serviceIds.length)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }

  async products(salonId: string) {
    const rows = await this.prisma.shopListing.findMany({
      where: {
        salonId,
        status: 'APPROVED',
        inventoryProduct: { isActive: true, stockOnHand: { gt: 0 } },
      },
      select: {
        id: true,
        price: true,
        inventoryProduct: { select: { name: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.inventoryProduct.name,
      paise: decimalStringToPaise(r.price.toString()),
    }));
  }

  // ---------- the customer's own records ----------

  private toMine(b: BookingDetailDto, zone: string): MyBooking {
    return {
      id: b.id,
      salonId: b.salonId,
      salonName: b.salonName,
      zone: b.salonTimezone ?? zone,
      start: b.slotStart,
      services: b.services.map((s) => ({ id: s.serviceId, name: s.name })),
      staffId: b.preferredStaffId ?? null,
      staffName: b.preferredStaffName,
      status: b.status,
      payablePaise: Math.round(b.payableAmount * 100),
      slug: b.salonSlug,
    };
  }

  private async guestBookings(
    ids: string[],
    past = false,
  ): Promise<MyBooking[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.booking.findMany({
      where: {
        id: { in: ids },
        ...(past
          ? { status: BookingStatus.COMPLETED }
          : { status: { in: ACTIVE }, slotStart: { gt: new Date() } }),
      },
      include: {
        salon: { include: { city: true } },
        services: { orderBy: { sortOrder: 'asc' } },
        preferredStaff: { select: { displayName: true } },
      },
      orderBy: { slotStart: past ? 'desc' : 'asc' },
      take: 10,
    });
    return rows.map((b) => ({
      id: b.id,
      salonId: b.salonId,
      salonName: b.salon.name,
      zone:
        resolveSalonTimeZone({
          timezone: b.salon.timezone,
          countryCode: b.salon.city.countryCode,
        }) ?? 'Asia/Kolkata',
      start: b.slotStart.toISOString(),
      services: b.services.map((s) => ({
        id: s.serviceId,
        name: s.serviceName,
      })),
      staffId: b.preferredStaffId,
      staffName: b.preferredStaff?.displayName ?? null,
      status: b.status,
      payablePaise: Math.max(
        0,
        b.services.reduce(
          (n, s) => n + decimalStringToPaise(s.price.toString()),
          0,
        ) - decimalStringToPaise(b.onlineBookingDiscountAmount.toString()),
      ),
      slug: b.salon.slug,
    }));
  }

  /**
   * Ids of the account-less bookings this person made here: on WhatsApp the same number at the same
   * business account (contactKey), on the website only this very conversation.
   */
  private async guestIds(a: Actor): Promise<string[]> {
    const rows = await this.prisma.cgBooking.findMany({
      where: {
        bookingId: { not: null },
        ...(a.salonId ? { salonId: a.salonId } : {}),
        ...(a.contactKey
          ? { contactKey: a.contactKey, channel: 'WHATSAPP' }
          : { conversationId: a.conversationId }),
      },
      select: { bookingId: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.flatMap((r) => r.bookingId ?? []);
  }

  async myBookings(a: Actor): Promise<MyBooking[]> {
    const own = a.customerId
      ? (
          await this.bookings.listMine(a.customerId, undefined, 20, {
            status: ACTIVE,
            ...(a.salonId ? { salonId: a.salonId } : {}),
          })
        ).items.filter((b) => Date.parse(b.slotStart) > Date.now())
      : [];
    const mine = own.map((b) => this.toMine(b, 'Asia/Kolkata'));
    const guest = await this.guestBookings(await this.guestIds(a));
    return [
      ...mine,
      ...guest.filter((g) => !mine.some((m) => m.id === g.id)),
    ].sort((x, y) => x.start.localeCompare(y.start));
  }

  async lastVisit(a: Actor): Promise<MyBooking | null> {
    if (a.customerId) {
      const page = await this.bookings.listMine(a.customerId, undefined, 20, {
        status: [BookingStatus.COMPLETED],
        ...(a.salonId ? { salonId: a.salonId } : {}),
      });
      const last = [...page.items].sort((x, y) =>
        y.slotStart.localeCompare(x.slotStart),
      )[0];
      if (last) return this.toMine(last, 'Asia/Kolkata');
    }
    return (await this.guestBookings(await this.guestIds(a), true))[0] ?? null;
  }

  async displayName(customerId: string): Promise<string | null> {
    const p = await this.prisma.userProfile.findUnique({
      where: { userId: customerId },
      select: { displayName: true },
    });
    return p?.displayName?.trim() || null;
  }

  /** Used only when the customer switched "remember me" on. */
  async preferences(customerId: string) {
    const p = await this.prisma.cgPreference.findUnique({
      where: { userId: customerId },
    });
    return p?.personalization ? p : null;
  }

  creditBalance = async (customerId: string) =>
    (await this.credits.getBalance(customerId)).balance;

  // ---------- proposals ----------

  private expires = () => Date.now() + 10 * 60_000;

  async proposeBooking(
    a: Actor,
    salon: SalonFacts,
    input: {
      serviceIds: string[];
      baseServiceIds?: string[];
      slotStart: string;
      staffId: string | null;
      people: number;
      guestName: string | null;
      styleName: string | null;
    },
  ): Promise<{
    pending: Extract<Pending, { type: 'BOOK' }>;
    fullPaise: number;
    discountPaise: number;
    offerTitle: string | null;
  }> {
    const services = await this.pickServices(salon.id, input.serviceIds);
    if (services.length !== input.serviceIds.length || !services.length)
      throw cgError(
        'CONCIERGE_SERVICE_CHANGED',
        'That service is no longer offered.',
      );
    const one = services.reduce((n, s) => n + s.paise, 0);
    const fullPaise = one * input.people;
    let discountPaise = 0;
    let offer: { id: string; title: string; discountPaise: number } | null =
      null;
    // Discounts belong to account bookings only; guests are booked like at the counter.
    if (a.customerId && input.people === 1) {
      offer = await this.bestOffer(
        salon.id,
        a.customerId,
        services,
        input.slotStart,
      );
      const online = computePercentageDiscountPaise(
        one,
        salon.onlineDiscountPercent,
      );
      if (online >= (offer?.discountPaise ?? 0)) offer = null;
      discountPaise = offer?.discountPaise ?? online;
    } else if (a.customerId) {
      discountPaise = computePercentageDiscountPaise(
        one,
        salon.onlineDiscountPercent,
      );
    }
    const base = input.baseServiceIds;
    return {
      fullPaise,
      discountPaise,
      offerTitle: offer?.title ?? null,
      pending: {
        type: 'BOOK',
        salonId: salon.id,
        serviceIds: services.map((s) => s.id),
        slotStart: input.slotStart,
        staffId: input.staffId,
        offerId: offer?.id ?? null,
        people: input.people,
        guestName: input.guestName,
        styleName: input.styleName,
        creditsRupees: 0,
        totalPaise: fullPaise - discountPaise,
        upsellPaise: base
          ? services
              .filter((s) => !base.includes(s.id))
              .reduce((n, s) => n + s.paise, 0)
          : 0,
        expiresAt: this.expires(),
      },
    };
  }

  async proposeCancel(
    b: MyBooking,
  ): Promise<Extract<Pending, { type: 'CANCEL' }>> {
    const policy = await this.policy.getEffectivePolicy(b.salonId);
    const charge = computeCancellationCharge(
      policy,
      b.payablePaise / 100,
      (Date.parse(b.start) - Date.now()) / 60_000,
      false,
    );
    return {
      type: 'CANCEL',
      salonId: b.salonId,
      bookingId: b.id,
      chargePaise: Math.round(charge * 100),
      expiresAt: this.expires(),
    };
  }

  // ---------- the only writes ----------

  /**
   * Runs one change the customer has just confirmed. Everything is checked again first; success is
   * returned only after the booking engine has committed. `proposalId` is the idempotency key, so a
   * repeated tap or a redelivered message cannot book twice.
   */
  async commit(a: Actor, p: Pending, proposalId: string): Promise<Outcome> {
    if (a.salonId && a.salonId !== p.salonId)
      return {
        ok: false,
        code: 'WRONG_SALON',
        message: 'That request was for another salon.',
      };
    if (p.expiresAt < Date.now())
      return {
        ok: false,
        code: 'EXPIRED',
        message: 'That took a while, so the time was not kept.',
      };
    try {
      switch (p.type) {
        case 'BOOK':
          return await this.commitBooking(a, p, proposalId);
        case 'RESCHEDULE': {
          const own = await this.ownBooking(a, p.bookingId);
          if (a.customerId && own.account)
            await this.bookings.reschedule(a.customerId, p.bookingId, {
              slotStart: p.slotStart,
            });
          else
            await this.bookings.rescheduleByShop({
              salonId: p.salonId,
              bookingId: p.bookingId,
              actorUserId: own.ownerUserId,
              input: { slotStart: p.slotStart },
            });
          const booking = (await this.myBookings(a)).find(
            (b) => b.id === p.bookingId,
          );
          if (!booking)
            return {
              ok: false,
              code: 'NOT_FOUND',
              message: 'I could not read the booking back.',
            };
          return { ok: true, kind: 'RESCHEDULED', booking };
        }
        case 'CANCEL': {
          const own = await this.ownBooking(a, p.bookingId);
          if (a.customerId && own.account) {
            const mine = (await this.myBookings(a)).find(
              (b) => b.id === p.bookingId,
            );
            if (
              mine &&
              (await this.proposeCancel(mine)).chargePaise > p.chargePaise
            )
              return {
                ok: false,
                code: 'CHARGE_CHANGED',
                message: 'The cancellation charge has changed.',
              };
            const r = await this.bookings.cancel(a.customerId, p.bookingId);
            return {
              ok: true,
              kind: 'CANCELLED',
              bookingId: p.bookingId,
              chargePaise: Math.round(r.chargeAmount * 100),
            };
          }
          await this.bookings.cancelByShop({
            salonId: p.salonId,
            bookingId: p.bookingId,
            actorUserId: own.ownerUserId,
            actor: CancellationActor.CUSTOMER,
            reason: 'Cancelled by the customer in the FastQue chat',
          });
          return {
            ok: true,
            kind: 'CANCELLED',
            bookingId: p.bookingId,
            chargePaise: 0,
          };
        }
        case 'QUEUE':
          return await this.commitQueue(a, p, proposalId);
        case 'QUEUE_LEAVE': {
          const row = await this.prisma.cgBooking.findFirst({
            where: {
              queueEntryId: p.queueEntryId,
              conversationId: a.conversationId,
            },
          });
          if (row?.queueToken)
            await this.queue.cancelGuestEntry(
              p.queueEntryId,
              this.crypto.decrypt(row.queueToken),
            );
          else if (a.customerId)
            await this.queue.cancelByCustomer(a.customerId, p.queueEntryId);
          else
            return {
              ok: false,
              code: 'NOT_FOUND',
              message: 'I could not find your token.',
            };
          return { ok: true, kind: 'LEFT_QUEUE' };
        }
      }
    } catch (err) {
      // The engine refused, with its own customer-readable reason. Anything else is a real failure.
      if (err instanceof AppException) {
        const body = err.getResponse() as { code?: string; message?: string };
        return {
          ok: false,
          code: body.code ?? 'REFUSED',
          message: body.message ?? err.message,
        };
      }
      throw err;
    }
  }

  /** Proves the booking is this person's own, by account or by the chat that made it. */
  private async ownBooking(a: Actor, bookingId: string) {
    const b = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { customerId: true, salon: { select: { ownerUserId: true } } },
    });
    const account = !!b?.customerId && b.customerId === a.customerId;
    const guest =
      !!b && !b.customerId && (await this.guestIds(a)).includes(bookingId);
    if (!b || (!account && !guest))
      throw cgError('BOOKING_NOT_FOUND', 'Booking not found.');
    return { account, ownerUserId: b.salon.ownerUserId };
  }

  private async commitBooking(
    a: Actor,
    p: Extract<Pending, { type: 'BOOK' }>,
    proposalId: string,
  ): Promise<Outcome> {
    const key = (n: number) => `cg:${proposalId}:${n}`;
    const already = await this.prisma.booking.findMany({
      where: {
        idempotencyKey: {
          in: Array.from({ length: p.people }, (_, i) => key(i)),
        },
        status: { in: ACTIVE },
      },
      select: { id: true, status: true },
    });
    // A repeated yes, or a crash after the engine committed: report the bookings that exist.
    if (already.length === p.people) {
      const ids = already.map((b) => b.id);
      await this.recordBookings(a, p, proposalId, ids);
      return {
        ok: true,
        kind: 'BOOKED',
        bookings: await this.guestBookings(ids),
        needsPayment: already.some((b) => b.status === 'PENDING_PAYMENT'),
      };
    }

    const salon = await this.salon(p.salonId);
    if (salon.bookingsPaused)
      return {
        ok: false,
        code: 'BOOKINGS_PAUSED',
        message: 'The salon is not taking new bookings right now.',
      };
    this.cache.delete(`svc:${p.salonId}`);
    const again = await this.proposeBooking(a, salon, {
      serviceIds: p.serviceIds,
      slotStart: p.slotStart,
      staffId: p.staffId,
      people: p.people,
      guestName: p.guestName,
      styleName: p.styleName,
    });
    if (again.pending.totalPaise !== p.totalPaise)
      return {
        ok: false,
        code: 'PRICE_CHANGED',
        message: 'The price has changed.',
      };
    const day = utcToZonedDateStr(new Date(p.slotStart), salon.zone);
    const free = await this.slots(salon, p.serviceIds, day, p.staffId);
    if (!free.some((s) => Date.parse(s.start) === Date.parse(p.slotStart)))
      return {
        ok: false,
        code: 'SLOT_FULL',
        message: 'Someone just took that time.',
      };

    const guestsNeeded = a.customerId ? p.people - 1 : p.people;
    const phone = normalizeContactPhone(
      a.contactPhone ? `+${a.contactPhone.replace(/^\+/, '')}` : null,
    );
    if (!a.customerId) {
      if (a.channel !== 'WHATSAPP')
        return {
          ok: false,
          code: 'SIGN_IN',
          message: 'Please sign in to book.',
        };
      const open = (await this.guestBookings(await this.guestIds(a))).length;
      if (open + guestsNeeded > GUEST_MAX_OPEN)
        return {
          ok: false,
          code: 'TOO_MANY',
          message: 'You already have several bookings here.',
        };
    }
    const name = p.guestName ?? a.contactName ?? 'WhatsApp customer';
    const made: string[] = [];
    let needsPayment = false;
    try {
      if (a.customerId) {
        const b = await this.bookings.create(
          a.customerId,
          {
            salonId: p.salonId,
            serviceIds: p.serviceIds,
            slotStart: p.slotStart,
            ...(p.staffId ? { preferredStaffId: p.staffId } : {}),
            ...(p.offerId ? { offerId: p.offerId } : {}),
            ...(p.styleName ? { selectedStyleName: p.styleName } : {}),
          },
          BookingSource.WEB,
          key(0),
        );
        made.push(b.id);
        needsPayment = b.status === BookingStatus.PENDING_PAYMENT;
      }
      for (let i = made.length; i < p.people; i++) {
        const r = await this.bookings.createInShop({
          salonId: p.salonId,
          actorUserId: salon.ownerUserId,
          input: {
            guestName: (p.people > 1
              ? `${name} (${i + 1} of ${p.people})`
              : name
            ).slice(0, 60),
            ...(phone ? { guestPhone: phone } : {}),
            contactConsent: !!phone,
            serviceIds: p.serviceIds,
            slotStart: p.slotStart,
            ...(p.staffId && p.people === 1
              ? { preferredStaffId: p.staffId }
              : {}),
            note: `Booked in the FastQue chat${p.styleName ? `. Style: ${p.styleName}` : ''}`,
          },
          idempotencyKey: key(i),
        });
        made.push(r.bookingId);
      }
    } catch (err) {
      // A group is booked together or not at all: undo the places already taken.
      for (const id of made)
        await this.bookings
          .cancelByShop({
            salonId: p.salonId,
            bookingId: id,
            actorUserId: salon.ownerUserId,
            actor: CancellationActor.CUSTOMER,
            reason: 'The whole group did not fit at this time',
          })
          .catch(() => undefined);
      throw err;
    }
    await this.recordBookings(a, p, proposalId, made);
    return {
      ok: true,
      kind: 'BOOKED',
      bookings: await this.guestBookings(made),
      needsPayment,
    };
  }

  private recordBookings(
    a: Actor,
    p: Extract<Pending, { type: 'BOOK' }>,
    proposalId: string,
    ids: string[],
  ) {
    const each = Math.floor(p.totalPaise / p.people);
    return this.prisma.cgBooking.createMany({
      data: ids.map((bookingId, i) => ({
        bookingId,
        proposalId,
        salonId: p.salonId,
        conversationId: a.conversationId,
        channel: a.channel,
        contactKey: a.contactKey,
        customerId: a.customerId,
        valuePaise: i === 0 ? p.totalPaise - each * (p.people - 1) : each,
        upsellPaise: p.upsellPaise,
      })),
      skipDuplicates: true,
    });
  }

  private async commitQueue(
    a: Actor,
    p: Extract<Pending, { type: 'QUEUE' }>,
    proposalId: string,
  ): Promise<Outcome> {
    const record = (queueEntryId: string, queueToken: string | null) =>
      this.prisma.cgBooking.createMany({
        data: [
          {
            queueEntryId,
            queueToken,
            proposalId,
            salonId: p.salonId,
            conversationId: a.conversationId,
            channel: a.channel,
            contactKey: a.contactKey,
            customerId: a.customerId,
          },
        ],
        skipDuplicates: true,
      });
    if (a.customerId) {
      const e = await this.queue.joinWalkIn(
        a.customerId,
        p.salonId,
        p.serviceIds,
      );
      await record(e.id, null);
      return {
        ok: true,
        kind: 'QUEUED',
        entryId: e.id,
        token: e.tokenNumber,
        ahead: e.position ? e.position - 1 : null,
        waitMinutes: e.estimatedWaitMinutes ?? null,
      };
    }
    const phone = normalizeContactPhone(
      a.contactPhone ? `+${a.contactPhone.replace(/^\+/, '')}` : null,
    );
    if (a.channel !== 'WHATSAPP' || !phone)
      return {
        ok: false,
        code: 'SIGN_IN',
        message: 'Please sign in to join the queue.',
      };
    const e = await this.queue.joinGuestWalkIn(
      p.salonId,
      p.serviceIds,
      p.guestName ?? a.contactName ?? 'WhatsApp customer',
      phone,
    );
    await record(e.id, this.crypto.encrypt(e.guestAccessToken));
    return {
      ok: true,
      kind: 'QUEUED',
      entryId: e.id,
      token: e.tokenNumber,
      ahead: e.position ? e.position - 1 : null,
      waitMinutes: e.estimatedWaitMinutes ?? null,
    };
  }

  /** This person's live queue place: account, or the guest token kept for this chat. */
  async myQueue(a: Actor) {
    if (a.customerId) {
      const e = await this.queue.getActiveForCustomer(a.customerId);
      if (e && (!a.salonId || e.salonId === a.salonId)) return e;
    }
    const row = await this.prisma.cgBooking.findFirst({
      where: {
        conversationId: a.conversationId,
        queueToken: { not: null },
        createdAt: { gt: new Date(Date.now() - 86_400_000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!row?.queueToken || !row.queueEntryId) return null;
    const e = await this.queue
      .getGuestEntry(row.queueEntryId, this.crypto.decrypt(row.queueToken))
      .catch(() => null);
    return e && ['WAITING', 'CALLED', 'IN_SERVICE'].includes(e.status)
      ? e
      : null;
  }
}
