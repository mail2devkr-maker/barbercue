import type { AdminLocationOptionDto, AdminSalonOptionDto } from "@barbercue/shared";

/** What the analytics page is narrowed to. Both empty = every salon. */
export interface AnalyticsScope {
  salon: AdminSalonOptionDto | null;
  place: AdminLocationOptionDto | null;
}

export const ALL_SALONS: AnalyticsScope = { salon: null, place: null };

const same = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export function salonIsIn(salon: AdminSalonOptionDto, place: AdminLocationOptionDto): boolean {
  return salon.cityId === place.cityId && (place.area === null || same(salon.area, place.area));
}

/** Choosing a place drops a salon that is somewhere else, so the two filters can never contradict. */
export function withPlace(scope: AnalyticsScope, place: AdminLocationOptionDto | null): AnalyticsScope {
  return { place, salon: scope.salon && place && !salonIsIn(scope.salon, place) ? null : scope.salon };
}

export const placeText = (p: AdminLocationOptionDto) => (p.area ? `${p.area}, ${p.city}` : p.city);
export const salonText = (s: AdminSalonOptionDto) => `${s.name} · ${s.publicId}`;

export const placeParams = (place: AdminLocationOptionDto | null): Record<string, string> =>
  place ? { cityId: place.cityId, ...(place.area ? { area: place.area } : {}) } : {};

export const scopeParams = (scope: AnalyticsScope): Record<string, string> => ({
  ...(scope.salon ? { salonId: scope.salon.id } : {}),
  ...placeParams(scope.place),
});

/** "Glow Salon · BC-SHOP-000012, Alpha 1, Greater Noida"; the salon already says where it is. */
export function scopeLabel(scope: AnalyticsScope): string {
  if (scope.salon) {
    const { area, city } = scope.salon;
    return `${salonText(scope.salon)}, ${area ? `${area}, ` : ""}${city}`;
  }
  return scope.place ? placeText(scope.place) : "All salons";
}

/** Short, file-name-safe tag for downloads, e.g. "bc-shop-000012" or "alpha-1-greater-noida". */
export function scopeSlug(scope: AnalyticsScope): string {
  const text = scope.salon ? scope.salon.publicId : scope.place ? placeText(scope.place) : "";
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
