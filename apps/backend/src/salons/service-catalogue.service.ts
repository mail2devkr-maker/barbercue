import { Injectable, Logger } from '@nestjs/common';
import {
  POPULARITY_WINDOW_DAYS,
  conceptMatches,
  inferServiceGender,
  numberToPaise,
  paiseToRupees,
  rankPopular,
  serviceConceptKey,
} from '@barbercue/shared';
import type {
  SalonServiceMatchDto,
  SalonServiceMatchesDto,
  ServiceCatalogueDto,
  ServiceCatalogueItemDto,
  ServiceCatalogueQueryInput,
  ServiceMatchesQueryInput,
} from '@barbercue/shared';
import { Prisma, SalonStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ServicePopularityService } from '../bookings/service-popularity.service';
import { SalonsService } from './salons.service';
import { SearchResponseCache, searchCacheKey } from './search-response-cache';

/** Bounded like every other in-memory discovery mode (names are matched in code, not SQL). */
const MAX_SERVICE_ROWS = 20_000;
const MAX_MATCHED_SALONS = 50;

interface OfferedService {
  id: string;
  salonId: string;
  key: string;
  gender: ServiceCatalogueItemDto['gender'];
  name: string;
  category: string;
  subcategory: string | null;
  price: number;
  durationMinutes: number;
}

/**
 * Service-first booking: which services salons in a city offer, and which salons offer the ones a
 * customer picked. Every price and duration is a real row of an ACTIVE salon; nothing is estimated.
 */
@Injectable()
export class ServiceCatalogueService {
  private readonly logger = new Logger(ServiceCatalogueService.name);
  // Public and user-independent, like the salon list: the same short cache (off outside production).
  private readonly offered = new SearchResponseCache<OfferedService[]>();
  private readonly catalogues = new SearchResponseCache<ServiceCatalogueDto>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly popularity: ServicePopularityService,
    private readonly salons: SalonsService,
  ) {}

  getCatalogue(
    scope: ServiceCatalogueQueryInput,
  ): Promise<ServiceCatalogueDto> {
    return this.catalogues.get(scopeKey(scope), () =>
      this.buildCatalogue(scope),
    );
  }

  async findSalons(
    query: ServiceMatchesQueryInput,
  ): Promise<SalonServiceMatchesDto> {
    const bySalon = new Map<string, OfferedService[]>();
    for (const service of await this.offeredServices(query)) {
      const list = bySalon.get(service.salonId);
      if (list) list.push(service);
      else bySalon.set(service.salonId, [service]);
    }
    const matches = [...bySalon]
      .map(([salonId, services]) => ({
        salonId,
        ...matchSalon(query.keys, services),
      }))
      .filter((match) => match.services.length > 0)
      // Salons offering everything first, then the lowest real total.
      .sort(
        (a, b) =>
          a.missingKeys.length - b.missingKeys.length ||
          a.totalPrice - b.totalPrice ||
          (a.salonId < b.salonId ? -1 : 1),
      )
      .slice(0, MAX_MATCHED_SALONS);
    const cards = new Map(
      (await this.salons.listItemsByIds(matches.map((m) => m.salonId))).map(
        (salon) => [salon.id, salon],
      ),
    );
    return {
      items: matches.flatMap(({ salonId, ...match }) => {
        const salon = cards.get(salonId);
        return salon ? [{ salon, ...match }] : [];
      }),
    };
  }

  private async buildCatalogue(
    scope: ServiceCatalogueQueryInput,
  ): Promise<ServiceCatalogueDto> {
    const [services, visits] = await Promise.all([
      this.offeredServices(scope),
      this.popularity.countVisits(salonScope(scope)),
    ]);
    const groups = new Map<string, OfferedService[]>();
    for (const service of services) {
      const group = groups.get(service.key);
      if (group) group.push(service);
      else groups.set(service.key, [service]);
    }
    const visitsByKey = new Map(
      [...groups].map(([key, rows]) => [
        key,
        rows.reduce((sum, s) => sum + (visits.get(s.id) ?? 0), 0),
      ]),
    );
    const items = [...groups].map(([key, rows]): ServiceCatalogueItemDto => {
      const prices = rows.map((s) => s.price);
      const minutes = rows.map((s) => s.durationMinutes);
      return {
        key,
        name: mostCommon(rows.map((s) => s.name)) ?? rows[0].name,
        category: mostCommon(rows.map((s) => s.category)) ?? '',
        subcategory: mostCommon(rows.map((s) => s.subcategory ?? '')),
        gender: rows[0].gender,
        priceMin: Math.min(...prices),
        priceMax: Math.max(...prices),
        durationMin: Math.min(...minutes),
        durationMax: Math.max(...minutes),
        salonCount: new Set(rows.map((s) => s.salonId)).size,
      };
    });
    // Widely offered services first: a stable, explainable default order.
    items.sort(
      (a, b) =>
        b.salonCount - a.salonCount ||
        a.name.localeCompare(b.name) ||
        (a.key < b.key ? -1 : 1),
    );
    return {
      items,
      popularKeys: rankPopular(visitsByKey),
      windowDays: POPULARITY_WINDOW_DAYS,
    };
  }

  private offeredServices(
    scope: ServiceCatalogueQueryInput,
  ): Promise<OfferedService[]> {
    return this.offered.get(scopeKey(scope), async () => {
      const rows = await this.prisma.service.findMany({
        where: { isActive: true, salon: salonScope(scope) },
        select: {
          id: true,
          salonId: true,
          name: true,
          category: true,
          subcategory: true,
          price: true,
          durationMinutes: true,
          salon: { select: { salonType: true, salonTypeConfirmed: true } },
        },
        orderBy: [{ salonId: 'asc' }, { id: 'asc' }],
        take: MAX_SERVICE_ROWS,
      });
      if (rows.length === MAX_SERVICE_ROWS)
        this.logger.warn(
          `Service catalogue for ${scopeKey(scope)} reached ${MAX_SERVICE_ROWS} rows; some salons are left out.`,
        );
      return rows.map(({ salon, price, category, ...row }) => {
        const gender = inferServiceGender(
          { ...row, category },
          salon.salonTypeConfirmed ? salon.salonType : null,
        );
        return {
          ...row,
          category: category ?? '',
          price: Number(price),
          gender,
          key: serviceConceptKey(row.name, gender),
        };
      });
    });
  }
}

function salonScope(scope: ServiceCatalogueQueryInput): Prisma.SalonWhereInput {
  return {
    status: SalonStatus.ACTIVE,
    city: {
      countryCode: scope.countryCode,
      ...(scope.city ? { slug: scope.city } : {}),
    },
  };
}

const scopeKey = ({ city, countryCode }: ServiceCatalogueQueryInput) =>
  searchCacheKey({ city, countryCode });

/** Most frequent non-empty value, ties alphabetical. */
function mostCommon(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values.map((v) => v.trim()).filter(Boolean))
    counts.set(value, (counts.get(value) ?? 0) + 1);
  return (
    [...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))[0]?.[0] ??
    null
  );
}

/**
 * The salon's own service for each chosen one: same audience first, then the cheapest. One service
 * may answer two choices ("Haircut" and "Haircut (Men)") but is only listed and charged once.
 */
export function matchSalon(
  keys: readonly string[],
  offered: readonly OfferedService[],
): Omit<SalonServiceMatchDto, 'salon'> {
  const services = new Map<string, SalonServiceMatchDto['services'][number]>();
  const missingKeys: string[] = [];
  for (const key of keys) {
    const candidates = offered
      .filter((service) => conceptMatches(key, service.key))
      .sort(
        (a, b) =>
          Number(b.key === key) - Number(a.key === key) ||
          a.price - b.price ||
          (a.id < b.id ? -1 : 1),
      );
    if (candidates.length === 0) {
      missingKeys.push(key);
      continue;
    }
    const best = candidates[0];
    if (!services.has(best.id))
      services.set(best.id, {
        key,
        id: best.id,
        name: best.name,
        price: best.price,
        durationMinutes: best.durationMinutes,
      });
  }
  const list = [...services.values()];
  return {
    services: list,
    missingKeys,
    totalPrice: paiseToRupees(
      list.reduce((sum, s) => sum + numberToPaise(s.price), 0),
    ),
    totalMinutes: list.reduce((sum, s) => sum + s.durationMinutes, 0),
  };
}
