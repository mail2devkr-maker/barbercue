import type { SalonListingDto } from './salon-requests';
import type { CityDto, SalonListItemDto } from './types';

export type SearchCard = { partner: true; salon: SalonListItemDto } | { partner: false; salon: SalonListingDto };

/** Filters about facts we only have for partners: with one of them, no other salon can be shown honestly. */
const PARTNER_ONLY = ['priceMin', 'priceMax', 'salonType', 'minRating', 'openNow', 'offersOnly', 'maxWaitMinutes', 'q', 'locality'];
/** Partner cities whose other salons are listed under another name. */
const OTHER_NAME: Record<string, string> = { 'new-delhi': 'Delhi', 'gautam-buddha-nagar': 'Noida' };

/** The same search for salons that have not joined, or null when there is nothing to ask. */
export function nonPartnerQuery(params: { get(key: string): string | null }): string | null {
  if (PARTNER_ONLY.some((key) => params.get(key))) return null;
  const out: string[] = [];
  const add = (key: string, value: string) => out.push(`${key}=${encodeURIComponent(value)}`);
  const city = params.get('city');
  if (city) add('city', OTHER_NAME[city] ?? city.replace(/-/g, ' '));
  if (params.get('lat') && params.get('lng')) {
    add('lat', params.get('lat')!);
    add('lng', params.get('lng')!);
    if (params.get('radiusKm')) add('radiusKm', params.get('radiusKm')!);
  }
  const name = params.get('shopName');
  if (name) add('q', name.slice(0, 80));
  if (!out.length) return null;
  add('limit', '200');
  return out.join('&');
}

/**
 * One list, nearest first. A partner that has not set its map location has no distance; it takes every
 * third place instead of going under hundreds of others. Without `byDistance` the partners keep their
 * order and the others follow.
 */
export function mixByDistance(partners: SalonListItemDto[], others: SalonListingDto[], byDistance: boolean): SearchCard[] {
  const p = partners.map((salon): SearchCard => ({ partner: true, salon }));
  const o = others.map((salon): SearchCard => ({ partner: false, salon }));
  if (!o.length || !byDistance) return [...p, ...o];
  const far = (c: SearchCard) => c.salon.distanceKm ?? Infinity;
  const known = p.filter((c) => c.salon.distanceKm !== null);
  const unknown = p.filter((c) => c.salon.distanceKm === null);
  // A stable sort: at the same distance a partner comes first.
  const line = [...known, ...o].sort((a, b) => (far(a) === far(b) ? 0 : far(a) - far(b)));
  const out: SearchCard[] = [];
  let next = 0;
  // Nothing has a distance (no location given): a partner opens the list.
  if (far(line[0]) === Infinity && next < unknown.length) out.push(unknown[next++]);
  line.forEach((c, i) => {
    out.push(c);
    if (i % 2 === 1 && next < unknown.length) out.push(unknown[next++]);
  });
  return [...out, ...unknown.slice(next)];
}

/** The city list of the search: partner cities and the cities of the other salons, each once, A to Z. */
export function mixCities(partners: CityDto[], others: CityDto[]): CityDto[] {
  const known = new Set(partners.map((c) => c.id));
  return [...partners, ...others.filter((c) => !known.has(c.id))].sort((a, b) => a.name.localeCompare(b.name));
}
