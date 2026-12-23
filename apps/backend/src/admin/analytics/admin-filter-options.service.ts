import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AdminFilterOptionsQuery,
  AdminLocationOptionDto,
  AdminSalonOptionDto,
} from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { SALON_AREA_SQL, likeLiteral, salonScopeSql } from './admin-scope';

export const FILTER_OPTIONS_LIMIT = 10;

/** Type-ahead suggestions for the analytics filters. Shop names and places only: no contact details. */
@Injectable()
export class AdminFilterOptionsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Salons by name or Shop ID ("BC-SHOP-000012", "000012" or just "12"), best match first. */
  async salons(query: AdminFilterOptionsQuery): Promise<AdminSalonOptionDto[]> {
    const text = likeLiteral(query.q);
    const contains = `%${text}%`;
    const starts = `${text}%`;
    // "12" means shop number 12 before it means "any id containing 12".
    const number = /^\d+$/.test(query.q) ? query.q.replace(/^0+/, '') : '';
    return this.prisma.$queryRaw<AdminSalonOptionDto[]>`
      SELECT s."id", s."publicId", s."name", s."status"::text AS status,
             s."cityId", c."name" AS city, ${SALON_AREA_SQL} AS area
        FROM "salons" s
        JOIN "cities" c ON c."id" = s."cityId"
        LEFT JOIN "localities" l ON l."id" = s."localityId"
       WHERE (s."name" ILIKE ${contains} OR s."publicId" ILIKE ${contains})
         ${salonScopeSql('s."id"', { cityId: query.cityId, area: query.area })}
       ORDER BY (upper(s."publicId") = upper(${query.q}::text)) DESC,
                (${number}::text <> '' AND ltrim(regexp_replace(s."publicId", '^.*-', ''), '0') = ${number}::text) DESC,
                (s."name" ILIKE ${starts}) DESC,
                lower(s."name"), s."publicId"
       LIMIT ${FILTER_OPTIONS_LIMIT}`;
  }

  /** Cities and areas that have at least one salon; cities first, busiest first. */
  async locations(
    query: AdminFilterOptionsQuery,
  ): Promise<AdminLocationOptionDto[]> {
    const text = likeLiteral(query.q);
    const contains = `%${text}%`;
    const starts = `${text}%`;
    return this.prisma.$queryRaw<AdminLocationOptionDto[]>(Prisma.sql`
      WITH placed AS (
        SELECT c."id" AS "cityId", c."name" AS city, c."state" AS state, ${SALON_AREA_SQL} AS area
          FROM "salons" s
          JOIN "cities" c ON c."id" = s."cityId"
          LEFT JOIN "localities" l ON l."id" = s."localityId"
      ), options AS (
        SELECT 0 AS rank, "cityId", city, state, NULL::text AS area, COUNT(*)::int AS salons, city AS label
          FROM placed GROUP BY "cityId", city, state
        UNION ALL
        SELECT 1, "cityId", city, state, MIN(area), COUNT(*)::int, MIN(area)
          FROM placed WHERE area IS NOT NULL GROUP BY "cityId", city, state, lower(area)
      )
      SELECT "cityId", city, state, area, salons FROM options
       WHERE label ILIKE ${contains}
       ORDER BY (label ILIKE ${starts}) DESC, rank, salons DESC, lower(label), city
       LIMIT ${FILTER_OPTIONS_LIMIT}`);
  }
}
