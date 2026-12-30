import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, type SrListing, type SrRequest } from '@prisma/client';
import {
  NotificationCategory,
  Role,
  SALON_REQUEST_CATEGORIES,
  SALON_REQUEST_MAX_CALLS,
  SALON_REQUEST_MAX_OPEN,
  SALON_REQUEST_OPEN,
  SALON_TIME_PROBLEMS,
  SALON_WINDOW_TEXT,
  haversineDistanceKm,
  addressAbroad,
  indianPhone,
  looksLikeSalon,
  parseSalonMenu,
  salonCallsOpen,
  salonTimeProblem,
  salonWindowProblem,
  type CityDto,
  type SalonAlternativesDto,
  type SalonCheckInput,
  type SalonDeskCheckDto,
  type SalonDeskDto,
  type SalonDeskRequestDto,
  type SalonListingDto,
  type SalonListingStatus,
  type SalonListingsQuery,
  type SalonRequestCallInput,
  type SalonRequestCreateInput,
  type SalonRequestDto,
  type SalonRequestStatus,
  SALON_WHATSAPP,
} from '@barbercue/shared';
import { IdleGate } from '../common/idle-gate/idle-gate';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service';
import { PrismaService } from '../prisma/prisma.service';
import { SalonsService } from '../salons/salons.service';
import { SrHooterService } from './sr-hooter.service';
import { SrPhotosService } from './sr-photos.service';
import { srDeskOn, srFail } from './sr-support';

const OPEN = [...SALON_REQUEST_OPEN];
const DESK_LINK = '/dashboard/admin/salon-desk';
const MINE_LINK = '/account/salon-requests';

/** A lead that may be phoned or shown: right kind of business, has a number, not on FastQue already. */
const USABLE: Prisma.LiProspectWhereInput = {
  category: { in: [...SALON_REQUEST_CATEGORIES] },
  status: { in: ['NEW', 'REVIEWED', 'IN_CRM'] },
  matchedSalonId: null,
  phone: { not: null },
};
const leadInclude = {
  requestListing: true,
  ownPhotos: { orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }] },
  menu: { orderBy: [{ position: 'asc' as const }, { name: 'asc' as const }] },
} satisfies Prisma.LiProspectInclude;
type LeadRow = Prisma.LiProspectGetPayload<{ include: typeof leadInclude }>;
const FIT_SELECT = {
  name: true,
  phone: true,
  addressLine: true,
  requestListing: { select: { status: true } },
} satisfies Prisma.LiProspectSelect;
/** For lists: a lead also holds scores and a whole price list, which only the page of one salon needs. */
export const cardSelect = {
  ...FIT_SELECT,
  id: true,
  category: true,
  brandKey: true,
  locality: true,
  city: true,
  postalCode: true,
  lat: true,
  lng: true,
  requestListing: {
    select: {
      status: true,
      openMinute: true,
      closeMinute: true,
      closedDays: true,
      priceNote: true,
    },
  },
  ownPhotos: { select: { url: true }, orderBy: leadInclude.ownPhotos.orderBy },
} satisfies Prisma.LiProspectSelect;
export type CardRow = Prisma.LiProspectGetPayload<{
  select: typeof cardSelect;
}>;
type Entry = Pick<
  LeadRow,
  'phone' | 'brandKey' | 'addressLine' | 'lat' | 'lng'
>;
/** Not from the all-India list, which only admins and co-founders may see. */
export const NOT_TEAM_ONLY = {
  OR: [{ requestListing: null }, { requestListing: { teamOnly: false } }],
} satisfies Prisma.LiProspectWhereInput;
/** Shown unless the salon refused, asked to be removed, the number was wrong, or it is for the team only. */
export const NOT_HIDDEN: Prisma.LiProspectWhereInput = {
  ...USABLE,
  OR: [
    { requestListing: null },
    { requestListing: { status: { not: 'HIDDEN' }, teamOnly: false } },
  ],
};
/** What customers may see: only salons with a real photo (owner's decision, 29 Dec 2026). */
const SHOWN: Prisma.LiProspectWhereInput = {
  ...NOT_HIDDEN,
  ownPhotos: { some: {} },
};
/** The last ten digits, the same however the number was typed. */
const digits = (phone: string | null) =>
  (phone ?? '').replace(/\D/g, '').slice(-10);
/** Two entries of one outlet: same number and brand, almost the same place. */
const DOUBLE_KM = 0.3;
const ALTERNATIVES_KM = 10;
/** How far "near me" looks when no distance is chosen. */
const NEAR_KM = 33;
/** So many of the nearest are read in full; doubles and other shops are taken out afterwards. */
const NEAR_READ = 1200;
/** A city is offered in the city list once it has this many salons with a photo. */
const CITY_MIN = 1;

const istText = (d: Date) =>
  d.toLocaleString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
/** "Tue, 5 Jan, 4:00 pm to 6:00 pm", or one exact time. */
const whenText = (r: Pick<SrRequest, 'wantedAt' | 'wantedUntil'>) =>
  istText(r.wantedAt) +
  (r.wantedUntil
    ? ` to ${r.wantedUntil.toLocaleString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`
    : '');
const flat = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The street, area, city and PIN code, each once: "Street Number 2" alone says nothing about where it is. */
export const fullAddress = (p: {
  addressLine: string | null;
  locality: string | null;
  city: string | null;
  postalCode: string | null;
}): string => {
  const parts: string[] = [];
  for (const x of [p.addressLine, p.locality, p.city, p.postalCode]) {
    const v = x?.trim().replace(/[\s,]+$/, '');
    if (v && !flat(parts.join('')).includes(flat(v) || v)) parts.push(v);
  }
  return parts.join(', ');
};
/** Written alike, or one is the start of the other. A short one ("12") must be the same. */
const sameAddress = (a: string | null, b: string | null): boolean => {
  const [x, y] = [flat(a ?? ''), flat(b ?? '')].sort(
    (m, n) => m.length - n.length,
  );
  // "Sector 1" is not the start of "Sector 104".
  const cut = !/\d$/.test(x) || !/\d/.test(y.charAt(x.length));
  return x !== '' && (x === y || (x.length > 5 && y.startsWith(x) && cut));
};
export const area = (p: { locality: string | null; city: string | null }) =>
  [p.locality, p.city].filter(Boolean).join(', ').slice(0, 200) || null;
export const hours = (
  l: Pick<SrListing, 'openMinute' | 'closeMinute' | 'closedDays'> | null,
) => ({
  openMinute: l?.openMinute ?? null,
  closeMinute: l?.closeMinute ?? null,
  closedDays: l?.closedDays ?? [],
});

export const requestDto = (r: SrRequest): SalonRequestDto => ({
  id: r.id,
  salonName: r.salonName,
  salonArea: r.salonArea,
  service: r.service,
  wantedAt: r.wantedAt.toISOString(),
  wantedUntil: r.wantedUntil?.toISOString() ?? null,
  listPrice: r.listPrice,
  listPriceFrom: r.listPriceFrom,
  otherTime: r.otherTime?.toISOString() ?? null,
  status: r.status as SalonRequestStatus,
  priceNote: r.priceNote,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Customers ask for a time at a salon that has not joined FastQue, as they would by phoning it
 * themselves; a person from the team phones the salon and
 * records the answer. Nothing is ever confirmed without the salon's yes.
 */
@Injectable()
export class SalonRequestsService {
  private readonly logger = new Logger(SalonRequestsService.name);
  private readonly gate = new IdleGate();
  /** Leads that are no salon or a double, kept until a lead or a partner's number changes. */
  private others: { key: string; ids: string[] } = { key: '', ids: [] };

  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotificationDeliveryService,
    private readonly hooter: SrHooterService,
    private readonly salons: SalonsService,
    private readonly ownPhotos: SrPhotosService,
  ) {}

  // ---------- Customers ----------

  /** Salons near a place, in a city or by name. The phone number is never sent to customers. */
  async listings(q: SalonListingsQuery): Promise<SalonListingDto[]> {
    const near = q.lat !== undefined && q.lng !== undefined;
    if (!near && !q.city && !q.q) return [];
    const at = near ? { lat: q.lat!, lng: q.lng! } : null;
    const reach = Math.min(q.radiusKm ?? NEAR_KM, NEAR_KM);
    const dLat = reach / 110;
    const dLng = at
      ? reach / (111 * Math.max(Math.cos((at.lat * Math.PI) / 180), 0.1))
      : 0;
    const where: Prisma.LiProspectWhereInput = {
      ...SHOWN,
      ...(q.city
        ? { city: { equals: q.city, mode: 'insensitive' as const } }
        : {}),
      ...(q.q
        ? { name: { contains: q.q, mode: 'insensitive' as const } }
        : {}),
      // In a chosen city every salon counts, however far the customer is from it.
      ...(at && !q.city
        ? {
            lat: { gte: at.lat - dLat, lte: at.lat + dLat },
            lng: { gte: at.lng - dLng, lte: at.lng + dLng },
          }
        : {}),
    };
    const [rows, partners] = await Promise.all([
      this.prisma.liProspect.findMany({
        where: at ? { id: { in: await this.nearest(where, at) } } : where,
        select: cardSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 2000,
      }),
      this.partnerPhones(),
    ]);
    const seen = new Map<string, Entry[]>();
    const out: SalonListingDto[] = [];
    for (const p of rows) {
      if (!this.fits(p, partners) || this.double(seen, p)) continue;
      out.push(this.listingDto(p, at, null));
    }
    if (near) out.sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9));
    const found = out
      .filter(
        (x) =>
          !near ||
          q.radiusKm === undefined ||
          (x.distanceKm ?? 1e9) <= q.radiusKm,
      )
      .slice(0, q.limit);
    const menus = await this.menus(found.map((x) => x.id));
    return found.map((x) => ({
      ...x,
      minPrice: menus.get(x.id)?.minPrice ?? null,
    }));
  }

  /** How many services a salon's price list has, the lowest price and when it was checked. */
  async menus(
    ids: string[],
  ): Promise<
    Map<string, { services: number; minPrice: number; checkedAt: Date }>
  > {
    if (!ids.length) return new Map();
    const rows = await this.prisma.srService.groupBy({
      by: ['prospectId'],
      where: { prospectId: { in: ids } },
      _count: { _all: true },
      _min: { price: true },
      _max: { checkedAt: true },
    });
    return new Map(
      rows.map((r) => [
        r.prospectId,
        {
          services: r._count._all,
          minPrice: r._min.price!,
          checkedAt: r._max.checkedAt!,
        },
      ]),
    );
  }

  /** The ids of the closest salons. A big region holds thousands, so only their places are read first. */
  private async nearest(
    where: Prisma.LiProspectWhereInput,
    at: { lat: number; lng: number },
  ): Promise<string[]> {
    const spots = await this.prisma.liProspect.findMany({
      where,
      select: { id: true, lat: true, lng: true },
    });
    return spots
      .map((s) => ({
        id: s.id,
        km:
          s.lat === null || s.lng === null
            ? Infinity
            : haversineDistanceKm(at.lat, at.lng, s.lat, s.lng),
      }))
      .sort((a, b) => (a.km === b.km ? 0 : a.km - b.km))
      .slice(0, NEAR_READ)
      .map((s) => s.id);
  }

  /** Cities with enough of these salons to choose them in the city list, also without a partner there. */
  async cities(): Promise<CityDto[]> {
    const counts = await this.prisma.liProspect.groupBy({
      by: ['city'],
      where: { ...SHOWN, city: { not: null } },
      _count: { _all: true },
    });
    const names = counts
      .filter((c) => c._count._all >= CITY_MIN)
      .map((c) => c.city!);
    if (!names.length) return [];
    const found = await this.prisma.city.findMany({
      where: { countryCode: 'IN', name: { in: names } },
      orderBy: [{ name: 'asc' }, { slug: 'asc' }],
    });
    // Two Indian cities can share a name: the main one has the plain address name.
    const plain = (name: string) => name.toLowerCase().replace(/ /g, '-');
    return names
      .map(
        (n) =>
          found.find((c) => c.name === n && c.slug === plain(n)) ??
          found.find((c) => c.name === n),
      )
      .filter((c) => c !== undefined)
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        countryCode: c.countryCode,
        regionCode: c.regionCode,
        state: c.state,
        country: c.country,
      }));
  }

  async listing(id: string): Promise<SalonListingDto> {
    const p = await this.shown(id);
    return {
      ...this.listingDto(
        p,
        null,
        p.menu.length ? Math.min(...p.menu.map((m) => m.price)) : null,
      ),
      menu: p.menu.map((m) => ({
        id: m.id,
        name: m.name,
        group: m.groupName,
        price: m.price,
        from: m.priceFrom,
      })),
      menuCheckedAt: p.menu[0]?.checkedAt.toISOString() ?? null,
    };
  }

  /** Other salons for a request that did not work out: partners first, they confirm at once. */
  async alternatives(
    customerId: string,
    id: string,
  ): Promise<SalonAlternativesDto> {
    const r = await this.own(customerId, id);
    const lead = r.listingId
      ? (
          await this.prisma.srListing.findUnique({
            where: { id: r.listingId },
            include: { prospect: true },
          })
        )?.prospect
      : null;
    if (!lead || lead.lat === null || lead.lng === null)
      return { partners: [], others: [] };
    const at = { lat: lead.lat, lng: lead.lng };
    const [partners, others] = await Promise.all([
      this.salons.search({ ...at, radiusKm: ALTERNATIVES_KM, limit: 3 }),
      this.listings({ ...at, limit: 6 }),
    ]);
    return {
      partners: partners.items.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        citySlug: p.citySlug,
        countryCode: p.countryCode,
        area: p.addressLine || null,
        distanceKm: p.distanceKm,
      })),
      others: others
        .filter(
          (o) => o.id !== lead.id && (o.distanceKm ?? 1e9) <= ALTERNATIVES_KM,
        )
        .slice(0, 3),
    };
  }

  /** The salon (or someone for it) asks to be taken off: hidden at once, and the team is told. */
  async askRemoval(
    id: string,
    reason: string | null,
    where: Prisma.LiProspectWhereInput = SHOWN,
  ): Promise<{ ok: true }> {
    const row = await this.shown(id, where);
    const data = {
      status: 'HIDDEN',
      removalAskedAt: new Date(),
      removalReason: reason,
    };
    await this.prisma.srListing.upsert({
      where: { prospectId: id },
      create: { prospectId: id, ...data },
      update: data,
    });
    await this.tellTeam(
      `removal:${id}:${Date.now()}`,
      `${row.name} asked to be removed`,
      'It is hidden now. Please call the salon to check.',
    );
    return { ok: true };
  }

  async create(
    customerId: string,
    b: SalonRequestCreateInput,
    now = new Date(),
  ): Promise<SalonRequestDto> {
    const lead = await this.shown(b.listingId);
    const wantedAt = new Date(b.wantedAt);
    const problem = salonTimeProblem(
      wantedAt,
      now,
      hours(lead.requestListing),
    );
    if (problem) throw srFail(problem, SALON_TIME_PROBLEMS[problem]);
    const wantedUntil = b.wantedUntil ? new Date(b.wantedUntil) : null;
    const span =
      wantedUntil &&
      salonWindowProblem(wantedAt, wantedUntil, hours(lead.requestListing));
    if (span)
      throw srFail(
        span,
        span === 'WINDOW' ? SALON_WINDOW_TEXT : SALON_TIME_PROBLEMS[span],
      );
    // Names and prices are always read here, never taken from the customer's screen.
    const ids = [...new Set(b.serviceIds)];
    const chosen = ids.map((id) => lead.menu.find((m) => m.id === id));
    if (chosen.some((m) => !m) || (lead.menu.length > 0 && !chosen.length))
      throw srFail(
        'SERVICE',
        'Please choose the service again: the price list of this salon has changed.',
        HttpStatus.CONFLICT,
      );
    const service = chosen.length
      ? chosen.map((m) => m!.name).join(', ')
      : b.service!;
    if (service.length > 400)
      throw srFail('SERVICE', 'Please choose fewer services.');
    const row = await this.prisma
      .$transaction(async (tx) => {
        // The customer's own row is locked, so requests sent together are counted one after another.
        await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${customerId} FOR UPDATE`;
        const open = await tx.srRequest.count({
          where: { customerId, status: { in: OPEN }, wantedAt: { gt: now } },
        });
        if (open >= SALON_REQUEST_MAX_OPEN)
          throw srFail(
            'TOO_MANY',
            `You already have ${SALON_REQUEST_MAX_OPEN} open requests. Please wait for an answer or cancel one.`,
            HttpStatus.CONFLICT,
          );
        const l = await tx.srListing.upsert({
          where: { prospectId: lead.id },
          create: { prospectId: lead.id },
          update: {},
        });
        return tx.srRequest.create({
          data: {
            listingId: l.id,
            salonName: lead.name,
            salonArea: area(lead),
            customerId,
            service,
            listPrice: chosen.length
              ? chosen.reduce((n, m) => n + m!.price, 0)
              : null,
            listPriceFrom: chosen.some((m) => m!.priceFrom),
            note: b.note,
            wantedAt,
            wantedUntil,
            customerName: b.customerName,
            customerPhone: b.customerPhone,
          },
        });
      })
      .catch((e: unknown) => {
        if (
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2002'
        )
          throw srFail(
            'ALREADY_ASKED',
            'You already have an open request at this salon.',
            HttpStatus.CONFLICT,
          );
        throw e;
      });
    this.gate.arm(wantedAt);
    this.hooter.changed();
    await this.tellTeam(
      `new:${row.id}`,
      `Call ${row.salonName}`,
      `${row.service}, ${whenText(row)}`,
    );
    return requestDto(row);
  }

  async mine(customerId: string): Promise<SalonRequestDto[]> {
    await this.closeOverdue();
    const rows = await this.prisma.srRequest.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map(requestDto);
  }

  /** Accepting another time asks the salon once more: only its own yes confirms the visit. */
  async acceptOtherTime(
    customerId: string,
    id: string,
    now = new Date(),
  ): Promise<SalonRequestDto> {
    const r = await this.own(customerId, id);
    if (r.status !== 'OTHER_TIME' || !r.otherTime || r.otherTime <= now)
      throw srFail(
        'NOT_OPEN',
        'This time can no longer be accepted.',
        HttpStatus.CONFLICT,
      );
    await this.move(r, ['OTHER_TIME'], {
      status: 'ASKING',
      wantedAt: r.otherTime,
      wantedUntil: null,
      otherTime: null,
      calls: 0,
      // Whoever is free calls again.
      takenById: null,
      takenByName: null,
      takenHooterId: null,
      takenAt: null,
    });
    this.gate.arm(r.otherTime);
    this.hooter.changed();
    await this.tellTeam(
      `accepted:${id}:${r.otherTime.getTime()}`,
      `Call ${r.salonName}`,
      `The customer accepts ${istText(r.otherTime)} for ${r.service}. Please confirm it with the salon.`,
    );
    return requestDto(await this.own(customerId, id));
  }

  async cancel(
    customerId: string,
    id: string,
    now = new Date(),
  ): Promise<SalonRequestDto> {
    const r = await this.own(customerId, id);
    if (r.status === 'CANCELLED') return requestDto(r);
    const confirmed = r.status === 'CONFIRMED';
    if (!confirmed && !OPEN.includes(r.status as SalonRequestStatus))
      throw srFail('NOT_OPEN', 'This request is closed.', HttpStatus.CONFLICT);
    if (r.wantedAt <= now)
      throw srFail(
        'PAST',
        'The time of this visit has passed.',
        HttpStatus.CONFLICT,
      );
    // A salon that already said yes, or is holding another time, has to be told.
    const tellSalon = confirmed || r.status === 'OTHER_TIME';
    await this.move(r, [r.status as SalonRequestStatus], {
      status: 'CANCELLED',
      tellSalon,
    });
    if (tellSalon)
      await this.tellTeam(
        `cancelled:${id}`,
        `Tell ${r.salonName}: cancelled`,
        `${r.service}, ${whenText(r)}`,
      );
    return requestDto(await this.own(customerId, id));
  }

  // ---------- The team's calling screen ----------

  /** `allIndia`: an admin or co-founder, who also sees the salons that are for the team only. */
  async desk(
    canCall: boolean,
    allIndia: boolean,
    now = new Date(),
  ): Promise<SalonDeskDto> {
    await this.closeOverdue(now);
    const [rows, leads, partners, hidden, toCheck, asking, confirmed, notDone] =
      await Promise.all([
        this.prisma.srRequest.findMany({
          where: {
            OR: [
              { status: { in: ['ASKING', 'OTHER_TIME'] } },
              { status: 'CONFIRMED', wantedAt: { gt: now } },
              { tellSalon: true, wantedAt: { gt: now } },
            ],
          },
          include: {
            listing: { include: { prospect: true } },
            customer: { select: { profile: { select: { displayName: true } } } },
          },
          orderBy: { wantedAt: 'asc' },
          take: 200,
        }),
        this.prisma.liProspect.findMany({
          where: SHOWN,
          select: FIT_SELECT,
        }),
        this.partnerPhones(),
        this.prisma.srListing.count({
          where: { status: 'HIDDEN', ...(allIndia ? {} : { teamOnly: false }) },
        }),
        this.toCheck().then((where) =>
          this.prisma.liProspect.count({
            where: { AND: [where, ...(allIndia ? [] : [NOT_TEAM_ONLY])] },
          }),
        ),
        this.prisma.srRequest.count({ where: { status: { in: OPEN } } }),
        this.prisma.srRequest.count({ where: { status: 'CONFIRMED' } }),
        this.prisma.srRequest.count({
          where: { status: { in: ['DECLINED', 'NO_REPLY'] } },
        }),
      ]);
    return {
      canCall,
      allIndia,
      callsOpen: salonCallsOpen(now),
      counts: {
        toCheck,
        shown: leads.filter((p) => this.fits(p, partners)).length,
        hidden,
        asking,
        confirmed,
        notDone,
      },
      requests: rows.map(
        (r): SalonDeskRequestDto => ({
          ...requestDto(r),
          phone: r.listing?.noCalls
            ? null
            : indianPhone(r.listing?.prospect.phone),
          customerName:
            r.customerName ||
            r.customer.profile?.displayName?.trim().split(/\s+/)[0] ||
            null,
          customerPhone: r.customerPhone,
          note: r.note,
          calls: r.calls,
          tellSalon: r.tellSalon,
          takenBy: r.takenByName,
          takenAt: r.takenAt?.toISOString() ?? null,
        }),
      ),
    };
  }

  /** Salons for the first call. Removal requests come first, then those called least. */
  async checks(
    status: SalonListingStatus,
    q: {
      city?: string;
      locality?: string;
      name?: string;
      photos?: string;
      whatsapp?: string;
      page: number;
    },
    allIndia: boolean,
  ): Promise<{ items: SalonDeskCheckDto[]; total: number }> {
    const where: Prisma.LiProspectWhereInput = {
      ...(status === 'TO_CHECK'
        ? await this.toCheck()
        : { requestListing: { status } }),
      ...(q.city
        ? { city: { equals: q.city, mode: 'insensitive' as const } }
        : {}),
      ...(q.locality
        ? { locality: { contains: q.locality, mode: 'insensitive' as const } }
        : {}),
      ...(q.name
        ? { name: { contains: q.name, mode: 'insensitive' as const } }
        : {}),
      ...(q.photos ? { ownPhotos: { some: {} } } : {}),
      AND: [
        ...(allIndia ? [] : [NOT_TEAM_ONLY]),
        ...(q.whatsapp
          ? [
              {
                OR: [
                  { requestListing: null },
                  {
                    requestListing: {
                      calls: { none: { outcome: SALON_WHATSAPP } },
                    },
                  },
                ],
              },
            ]
          : []),
      ],
    };
    const [rows, total, partners] = await Promise.all([
      this.prisma.liProspect.findMany({
        where,
        include: {
          ownPhotos: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
          requestListing: {
            include: {
              calls: {
                where: { outcome: { not: SALON_WHATSAPP } },
                orderBy: { createdAt: 'desc' },
                take: 1,
              },
              _count: {
                select: {
                  calls: { where: { outcome: { not: SALON_WHATSAPP } } },
                },
              },
            },
          },
        },
        orderBy: [
          {
            requestListing: {
              removalAskedAt: { sort: 'desc', nulls: 'last' },
            },
          },
          { fit: 'desc' },
          { id: 'asc' },
        ],
        skip: (q.page - 1) * 25,
        take: 25,
      }),
      this.prisma.liProspect.count({ where }),
      this.partnerPhones(),
    ]);
    const messages = await this.messages(
      rows.flatMap((p) => (p.requestListing ? [p.requestListing.id] : [])),
    );
    return {
      total,
      items: rows.map((p) => {
        const l = p.requestListing;
        return {
          prospectId: p.id,
          name: p.name,
          category: p.category,
          phone: l?.noCalls ? '' : (indianPhone(p.phone) ?? ''),
          addressLine: p.addressLine,
          locality: p.locality,
          city: p.city,
          calls: l?._count.calls ?? 0,
          lastOutcome: l?.calls[0]?.outcome ?? null,
          lastCallAt: l?.calls[0]?.createdAt.toISOString() ?? null,
          removalAsked: l?.removalAskedAt
            ? (l.removalReason ?? 'No reason given')
            : null,
          status: (l?.status ?? 'TO_CHECK') as SalonListingStatus,
          hours: hours(l),
          priceNote: l?.priceNote ?? null,
          whatsapp: (l && messages.get(l.id)) ?? null,
          photos: p.ownPhotos.map((x) => ({ id: x.id, url: x.url })),
          live:
            p.ownPhotos.length > 0 &&
            l?.status !== 'HIDDEN' &&
            !l?.teamOnly &&
            this.fits(p, partners),
          teamOnly: l?.teamOnly ?? false,
        };
      }),
    };
  }

  /** The last WhatsApp message opened for each of these salons. */
  private async messages(
    listingIds: string[],
  ): Promise<Map<string, { at: string; by: string | null }>> {
    const rows = await this.prisma.srCall.findMany({
      where: { listingId: { in: listingIds }, outcome: SALON_WHATSAPP },
      orderBy: { createdAt: 'desc' },
      distinct: ['listingId'],
    });
    const people = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.actorUserId) } },
      select: { id: true, profile: { select: { displayName: true } } },
    });
    const names = new Map(people.map((u) => [u.id, u.profile?.displayName]));
    return new Map(
      rows.map((r) => [
        r.listingId,
        {
          at: r.createdAt.toISOString(),
          by: names.get(r.actorUserId) ?? null,
        },
      ]),
    );
  }

  /**
   * Somebody of the team opened the ready WhatsApp message for a salon. We send nothing ourselves: the
   * person presses Send in their own WhatsApp. This only keeps two people from writing to the same salon.
   */
  async recordWhatsApp(
    prospectId: string,
    actorUserId: string,
  ): Promise<{ ok: true }> {
    const p = await this.prisma.liProspect.findFirst({
      where: { id: prospectId, ...USABLE },
      include: { requestListing: true },
    });
    if (!p)
      throw srFail('NOT_FOUND', 'Salon not found.', HttpStatus.NOT_FOUND);
    if (p.requestListing?.noCalls || p.requestListing?.status === 'HIDDEN')
      throw srFail(
        'NO_MESSAGES',
        'This salon does not want to hear from us.',
        HttpStatus.CONFLICT,
      );
    const l = await this.prisma.srListing.upsert({
      where: { prospectId },
      create: { prospectId },
      update: {},
    });
    await this.prisma.srCall.create({
      data: { listingId: l.id, outcome: SALON_WHATSAPP, actorUserId },
    });
    return { ok: true };
  }

  /** Result of a call that checks a salon's details, or asks whether it may stay shown. */
  async recordCheck(
    prospectId: string,
    b: SalonCheckInput,
    actorUserId: string,
    now = new Date(),
  ): Promise<{ status: SalonListingStatus }> {
    const p = await this.prisma.liProspect.findFirst({
      where: { id: prospectId, ...USABLE },
      include: { requestListing: true },
    });
    if (!p)
      throw srFail('NOT_FOUND', 'Salon not found.', HttpStatus.NOT_FOUND);
    if (p.requestListing?.noCalls)
      throw srFail(
        'NO_CALLS',
        'This salon asked never to be called.',
        HttpStatus.CONFLICT,
      );
    const yes = b.outcome === 'YES';
    const data = yes
      ? {
          status: 'LISTED',
          openMinute: b.openMinute,
          closeMinute: b.closeMinute,
          closedDays: [...new Set(b.closedDays)].sort(),
          priceNote: b.priceNote,
          agreedAt: now,
          removalAskedAt: null,
          removalReason: null,
        }
      : b.outcome === 'NO_ANSWER'
        ? {}
        : {
            status: 'HIDDEN',
            removalAskedAt: null,
            removalReason: null,
            noCalls: b.outcome === 'DO_NOT_CALL',
          };
    const row = await this.prisma.$transaction(async (tx) => {
      const l = await tx.srListing.upsert({
        where: { prospectId },
        create: { prospectId, ...data },
        update: data,
      });
      await tx.srCall.create({
        data: {
          listingId: l.id,
          outcome: b.outcome,
          note: b.note,
          actorUserId,
        },
      });
      const menu = yes ? parseSalonMenu(b.menu) : [];
      if (menu.length) {
        await tx.srService.deleteMany({ where: { prospectId } });
        await tx.srService.createMany({
          data: menu.map((m, position) => ({
            prospectId,
            name: m.name,
            price: m.price,
            priceFrom: m.from,
            position,
            source: 'Told by the salon on the phone',
            checkedAt: now,
          })),
        });
      }
      return l;
    });
    if (row.status === 'HIDDEN' && b.outcome !== 'NO_ANSWER') {
      await this.closeForHidden(row.id);
      await this.ownPhotos.removeAll(prospectId);
    }
    return { status: row.status as SalonListingStatus };
  }

  /** Result of a call about one customer's request. */
  async recordCall(
    id: string,
    b: SalonRequestCallInput,
    actorUserId: string,
    now = new Date(),
  ): Promise<SalonRequestDto> {
    const r = await this.prisma.srRequest.findUnique({ where: { id } });
    if (!r)
      throw srFail('NOT_FOUND', 'Request not found.', HttpStatus.NOT_FOUND);
    if (
      r.status !== 'ASKING' ||
      r.wantedAt <= now ||
      r.wantedAt.getTime() !== Date.parse(b.askedAt)
    )
      throw srFail(
        'CHANGED',
        'This request has changed. Please look at it again.',
        HttpStatus.CONFLICT,
      );
    const otherTime = b.otherTime ? new Date(b.otherTime) : null;
    if (otherTime && otherTime <= now)
      throw srFail('PAST', 'The other time must be in the future.');
    const visitAt = b.visitAt ? new Date(b.visitAt) : null;
    if (
      visitAt &&
      (visitAt < r.wantedAt || visitAt > (r.wantedUntil ?? r.wantedAt))
    )
      throw srFail(
        'WINDOW',
        'This time is outside what the customer asked for. Record it as another time.',
      );
    const calls = r.calls + 1;
    const status: SalonRequestStatus =
      b.outcome === 'YES'
        ? 'CONFIRMED'
        : b.outcome === 'OTHER_TIME'
          ? 'OTHER_TIME'
          : b.outcome === 'NO_ANSWER'
            ? calls >= SALON_REQUEST_MAX_CALLS
              ? 'NO_REPLY'
              : 'ASKING'
            : 'DECLINED';
    await this.move(r, ['ASKING'], {
      status,
      calls,
      otherTime,
      ...(visitAt ? { wantedAt: visitAt, wantedUntil: null } : {}),
      // A price told in an earlier call stays unless a new one is given.
      ...(b.priceNote ? { priceNote: b.priceNote } : {}),
      ...(status === 'ASKING' ? {} : { answeredAt: now }),
      // Called straight from this screen: nobody's hooter has to sound for it any more.
      ...(r.takenAt ? {} : await this.hooter.takenBy(id, actorUserId, now)),
    });
    if (r.listingId) {
      await this.prisma.srCall.create({
        data: {
          listingId: r.listingId,
          requestId: id,
          outcome: b.outcome,
          note: b.note,
          actorUserId,
        },
      });
      if (b.outcome === 'CLOSED_DOWN' || b.outcome === 'DO_NOT_CALL') {
        await this.prisma.srListing.update({
          where: { id: r.listingId },
          data: {
            status: 'HIDDEN',
            noCalls: b.outcome === 'DO_NOT_CALL',
            removalAskedAt: null,
            removalReason: null,
          },
        });
        await this.closeForHidden(r.listingId);
        const l = await this.prisma.srListing.findUnique({
          where: { id: r.listingId },
          select: { prospectId: true },
        });
        if (l) await this.ownPhotos.removeAll(l.prospectId);
      }
    }
    const after = await this.prisma.srRequest.findUniqueOrThrow({
      where: { id },
    });
    if (status !== 'ASKING') await this.tellCustomer(after);
    return requestDto(after);
  }

  async salonTold(id: string): Promise<{ ok: true }> {
    await this.prisma.srRequest.updateMany({
      where: { id, tellSalon: true },
      data: { tellSalon: false },
    });
    return { ok: true };
  }

  // ---------- Requests nobody could answer in time ----------

  @Cron('*/10 * * * *')
  async tick(): Promise<void> {
    if (!srDeskOn()) return;
    await this.gate.run(async () => {
      await this.closeOverdue();
      const next = await this.prisma.srRequest.findFirst({
        where: { status: { in: OPEN } },
        orderBy: { wantedAt: 'asc' },
        select: { wantedAt: true },
      });
      return next?.wantedAt ?? null;
    });
  }

  async closeOverdue(now = new Date()): Promise<number> {
    const rows = await this.prisma.srRequest.findMany({
      where: { status: { in: OPEN }, wantedAt: { lte: now } },
      take: 200,
    });
    return this.closeUnanswered(rows, 'NO_REPLY');
  }

  /** The salon left the list: customers still waiting for it are told. */
  private async closeForHidden(listingId: string): Promise<void> {
    const rows = await this.prisma.srRequest.findMany({
      where: { listingId, status: { in: OPEN } },
    });
    await this.closeUnanswered(rows, 'DECLINED');
  }

  private async closeUnanswered(
    rows: SrRequest[],
    status: SalonRequestStatus,
  ): Promise<number> {
    let done = 0;
    for (const r of rows) {
      const { count } = await this.prisma.srRequest.updateMany({
        where: { id: r.id, status: r.status, wantedAt: r.wantedAt },
        data: { status, answeredAt: new Date() },
      });
      if (!count) continue;
      done++;
      await this.tellCustomer({ ...r, status });
    }
    return done;
  }

  // ---------- Helpers ----------

  /** Real salons nobody has phoned yet. Whoever asked to be removed is always there. */
  private async toCheck(): Promise<Prisma.LiProspectWhereInput> {
    return {
      ...USABLE,
      OR: [
        {
          id: { notIn: await this.notSalons() },
          OR: [
            { requestListing: null },
            { requestListing: { status: 'TO_CHECK' } },
          ],
        },
        { requestListing: { removalAskedAt: { not: null } } },
      ],
    };
  }

  /**
   * The lists of businesses also hold clinics, academies, foreign numbers and doubles. The team's list
   * leaves out what a customer would never be shown; those leads stay under Lead Intelligence. Salons of
   * the all-India list were checked before they were loaded.
   */
  private async notSalons(): Promise<string[]> {
    const [state, partners] = await Promise.all([
      this.prisma.liProspect.aggregate({
        where: { ...USABLE, ...NOT_TEAM_ONLY },
        _count: { _all: true },
        _max: { updatedAt: true },
      }),
      this.partnerPhones(),
    ]);
    const key = [
      state._count._all,
      state._max.updatedAt?.getTime(),
      ...[...partners].sort(),
    ].join();
    if (key !== this.others.key) {
      const rows = await this.prisma.liProspect.findMany({
        where: { ...USABLE, ...NOT_TEAM_ONLY },
        select: {
          id: true,
          name: true,
          phone: true,
          brandKey: true,
          addressLine: true,
          lat: true,
          lng: true,
          requestListing: { select: { id: true } },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      // Of a double, the entry the team has worked on stays: it holds the salon's answer.
      rows.sort((a, b) => +!a.requestListing - +!b.requestListing);
      const seen = new Map<string, Entry[]>();
      this.others = {
        key,
        ids: rows
          .filter(
            (p) =>
              !this.fits({ ...p, requestListing: null }, partners) ||
              this.double(seen, p),
          )
          .map((p) => p.id),
      };
    }
    return this.others.ids;
  }

  /** The numbers of salons already on FastQue: they are never offered as non-partners. */
  async partnerPhones(): Promise<Set<string>> {
    const rows = await this.prisma.salon.findMany({
      where: { status: 'ACTIVE', phone: { not: null } },
      select: { phone: true },
    });
    return new Set(rows.map((x) => digits(x.phone)).filter((x) => x.length > 9));
  }

  /** A salon the team checked by phone counts whatever its name says. */
  fits(
    p: Prisma.LiProspectGetPayload<{ select: typeof FIT_SELECT }>,
    partners: Set<string>,
  ): boolean {
    return (
      indianPhone(p.phone) !== null &&
      !partners.has(digits(p.phone)) &&
      (p.requestListing?.status === 'LISTED' ||
        (looksLikeSalon(p.name) && !addressAbroad(p.addressLine)))
    );
  }

  /** True for another entry of a shop in `seen`; otherwise it is added there. */
  private double(seen: Map<string, Entry[]>, p: Entry): boolean {
    const had = seen.get(digits(p.phone)) ?? [];
    if (
      had.some(
        (o) =>
          sameAddress(o.addressLine, p.addressLine) ||
          (o.brandKey === p.brandKey && this.sameSpot(o, p)),
      )
    )
      return true;
    seen.set(digits(p.phone), [...had, p]);
    return false;
  }

  private sameSpot(a: Entry, b: Entry): boolean {
    if (a.lat === null || a.lng === null || b.lat === null || b.lng === null)
      return a.addressLine === b.addressLine;
    return haversineDistanceKm(a.lat, a.lng, b.lat, b.lng) <= DOUBLE_KM;
  }

  private async shown(
    id: string,
    where: Prisma.LiProspectWhereInput = SHOWN,
  ): Promise<LeadRow> {
    const row = await this.prisma.liProspect.findFirst({
      where: { id, ...where },
      include: leadInclude,
    });
    if (!row || !this.fits(row, await this.partnerPhones()))
      throw srFail(
        'NOT_FOUND',
        'This salon is not listed any more.',
        HttpStatus.NOT_FOUND,
      );
    return row;
  }

  private async own(customerId: string, id: string): Promise<SrRequest> {
    const r = await this.prisma.srRequest.findFirst({
      where: { id, customerId },
    });
    if (!r)
      throw srFail('NOT_FOUND', 'Request not found.', HttpStatus.NOT_FOUND);
    return r;
  }

  /** Changes a request only if nobody else changed it meanwhile. */
  private async move(
    r: SrRequest,
    from: SalonRequestStatus[],
    data: Prisma.SrRequestUpdateManyMutationInput,
  ): Promise<void> {
    const { count } = await this.prisma.srRequest.updateMany({
      where: {
        id: r.id,
        status: { in: from },
        wantedAt: r.wantedAt,
        calls: r.calls,
      },
      data,
    });
    if (!count)
      throw srFail(
        'CHANGED',
        'This request has changed. Please look at it again.',
        HttpStatus.CONFLICT,
      );
  }

  private listingDto(
    p: CardRow,
    at: { lat: number; lng: number } | null,
    minPrice: number | null,
  ): SalonListingDto {
    return {
      id: p.id,
      name: p.name,
      category: p.category,
      addressLine: fullAddress(p),
      locality: p.locality,
      city: p.city,
      lat: p.lat,
      lng: p.lng,
      distanceKm:
        at && p.lat !== null && p.lng !== null
          ? Math.round(
              haversineDistanceKm(at.lat, at.lng, p.lat, p.lng) * 10,
            ) / 10
          : null,
      hours: hours(p.requestListing),
      priceNote: p.requestListing?.priceNote ?? null,
      coverPhotoUrl: p.ownPhotos[0]?.url ?? null,
      minPrice,
    };
  }

  private async tellCustomer(r: SrRequest): Promise<void> {
    const time = r.status === 'OTHER_TIME' ? istText(r.otherTime!) : whenText(r);
    const words: Partial<Record<SalonRequestStatus, [string, string]>> = {
      CONFIRMED: [
        `Booking confirmed: ${r.salonName}`,
        `${r.service}, ${time}.${r.priceNote ? ` Price: ${r.priceNote}` : ''}`,
      ],
      OTHER_TIME: [
        `${r.salonName} offers another time`,
        `${time}. Open the request to accept or cancel.`,
      ],
      DECLINED: [
        `${r.salonName} is not available`,
        'Open the request to see other salons nearby.',
      ],
      NO_REPLY: [
        `${r.salonName} is not available`,
        'Open the request to see other salons nearby.',
      ],
    };
    const w = words[r.status as SalonRequestStatus];
    if (!w) return;
    await this.deliver(
      r.customerId,
      `salon_request.update:${r.id}:${r.status}:${r.wantedAt.getTime()}:${r.otherTime?.getTime() ?? 0}`,
      'salon_request.update',
      MINE_LINK,
      w,
      { requestId: r.id },
    );
  }

  private async tellTeam(key: string, title: string, body: string) {
    const team = await this.prisma.userRole.findMany({
      where: {
        salonId: null,
        role: { in: [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.SALES_ADMIN] },
        user: { status: 'ACTIVE' },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    for (const { userId } of team)
      await this.deliver(
        userId,
        `salon_request.new:${key}:${userId}`,
        'salon_request.new',
        DESK_LINK,
        [title, body],
        {},
      );
  }

  private async deliver(
    userId: string,
    dedupeKey: string,
    type: 'salon_request.update' | 'salon_request.new',
    deepLink: string,
    [title, body]: [string, string],
    extra: Record<string, string>,
  ): Promise<void> {
    await this.notify
      .deliverToUser({
        dedupeKey,
        userId,
        type,
        inAppPayload: { title, body, message: `${title}. ${body}`, ...extra },
        deepLink,
        push: {
          title,
          body,
          data: { type, deepLink, ...extra },
          category: NotificationCategory.BOOKING_UPDATES,
        },
      })
      .catch((e: unknown) =>
        this.logger.warn(
          `Notice not sent: ${e instanceof Error ? e.message : 'unknown error'}`,
        ),
      );
  }
}
