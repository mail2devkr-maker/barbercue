import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  SALON_INFO_MIN_SERVICES,
  haversineDistanceKm,
  salonInfoSlug,
  type SalonInfoCardDto,
  type SalonInfoDto,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SalonsService } from '../salons/salons.service';
import {
  NOT_HIDDEN,
  SalonRequestsService,
  area,
  fullAddress,
  hours,
  cardSelect,
  type CardRow,
} from './salon-requests.service';
import { srFail } from './sr-support';

/** Only salons whose own price list we have; no photo is needed, none is shown. */
const WITH_LIST: Prisma.LiProspectWhereInput = {
  ...NOT_HIDDEN,
  menu: { some: {} },
};
type InfoRow = CardRow & {
  services: number;
  minPrice: number;
  checkedAt: Date;
};
const PARTNERS_KM = 15;
const PARTNERS = 6;
const OTHERS_KM = 10;
const OTHERS = 6;

/**
 * Information pages about salons that have not joined, for people who look for them on Google. Each
 * page says so, shows the salon's own price list and offers partner salons nearby. The phone number is
 * never sent.
 */
@Injectable()
export class SrInfoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: SalonRequestsService,
    private readonly salons: SalonsService,
  ) {}

  async list(): Promise<SalonInfoCardDto[]> {
    return (await this.rows()).map((p) => this.card(p));
  }

  async page(slug: string): Promise<SalonInfoDto> {
    const rows = await this.rows();
    // The end of the address finds the salon, so an old link still works after a new name.
    const p = rows.find((x) => x.id.slice(0, 8) === slug.slice(-8));
    if (!p) throw this.gone();
    const at =
      p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null;
    const far = (o: InfoRow) =>
      at && o.lat !== null && o.lng !== null
        ? haversineDistanceKm(at.lat, at.lng, o.lat, o.lng)
        : Infinity;
    const [partners, menu] = await Promise.all([
      at
        ? this.salons.search({
            ...at,
            radiusKm: PARTNERS_KM,
            limit: PARTNERS,
          })
        : { items: [] },
      this.prisma.srService.findMany({
        where: { prospectId: p.id },
        orderBy: [{ position: 'asc' }, { name: 'asc' }],
      }),
    ]);
    return {
      ...this.card(p),
      category: p.category,
      addressLine: fullAddress(p),
      hours: hours(p.requestListing),
      menu: menu.map((m) => ({
        id: m.id,
        name: m.name,
        group: m.groupName,
        price: m.price,
        from: m.priceFrom,
      })),
      partners: partners.items.map((s) => ({
        name: s.name,
        slug: s.slug,
        citySlug: s.citySlug,
        countryCode: s.countryCode,
        area: s.addressLine || null,
        distanceKm: s.distanceKm,
      })),
      others: rows
        .filter((o) => o.id !== p.id && far(o) <= OTHERS_KM)
        .sort((a, b) => far(a) - far(b))
        .slice(0, OTHERS)
        .map((o) => this.card(o)),
    };
  }

  /** The salon asks to be taken off: the page is gone at once, and the team is told. */
  async askRemoval(slug: string, reason: string | null): Promise<{ ok: true }> {
    const { id } = await this.page(slug);
    return this.requests.askRemoval(id, reason, WITH_LIST);
  }

  /** The price lists are counted in the database: only the page of one salon needs its whole list. */
  private async rows(): Promise<InfoRow[]> {
    const [rows, partners] = await Promise.all([
      this.prisma.liProspect.findMany({
        where: WITH_LIST,
        select: cardSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 2000,
      }),
      this.requests.partnerPhones(),
    ]);
    const menus = await this.requests.menus(rows.map((p) => p.id));
    return rows.flatMap((p) => {
      const menu = menus.get(p.id);
      return menu &&
        menu.services >= SALON_INFO_MIN_SERVICES &&
        this.requests.fits(p, partners)
        ? [{ ...p, ...menu }]
        : [];
    });
  }

  private card(p: InfoRow): SalonInfoCardDto {
    return {
      id: p.id,
      slug: salonInfoSlug(p),
      name: p.name,
      area: area(p),
      city: p.city,
      services: p.services,
      minPrice: p.minPrice,
      checkedAt: p.checkedAt.toISOString(),
    };
  }

  private gone() {
    return srFail(
      'NOT_FOUND',
      'This salon is not listed any more.',
      HttpStatus.NOT_FOUND,
    );
  }
}
