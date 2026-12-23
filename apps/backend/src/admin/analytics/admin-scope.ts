import { Prisma } from '@prisma/client';
import type { AdminAnalyticsScope } from '@barbercue/shared';

/** The area a salon shows: what the owner typed, else its known locality. Needs aliases `s` and `l`. */
export const SALON_AREA_SQL = Prisma.sql`COALESCE(NULLIF(btrim(s."localityText"), ''), l."name")`;

/**
 * SQL condition limiting rows to one salon and/or one location, to append after an existing WHERE.
 * `column` is a hard-coded column name holding the salon id (never user text); values are bound.
 */
export function salonScopeSql(
  column: string,
  scope: AdminAnalyticsScope,
): Prisma.Sql {
  const salonId = Prisma.raw(column);
  const parts: Prisma.Sql[] = [];
  if (scope.salonId)
    parts.push(Prisma.sql` AND ${salonId} = ${scope.salonId}`);
  if (scope.cityId) {
    const area = scope.area
      ? Prisma.sql` AND lower(${SALON_AREA_SQL}) = lower(${scope.area}::text)`
      : Prisma.empty;
    parts.push(Prisma.sql` AND ${salonId} IN (
      SELECT s."id" FROM "salons" s LEFT JOIN "localities" l ON l."id" = s."localityId"
       WHERE s."cityId" = ${scope.cityId}${area})`);
  }
  return parts.length ? Prisma.join(parts, '') : Prisma.empty;
}

/** Text the user typed, as a literal inside a LIKE pattern. */
export const likeLiteral = (text: string) => text.replace(/[\\%_]/g, '\\$&');
