import type { LeadBusinessCategory } from '@barbercue/shared';
import {
  getJson,
  localityOf,
  type BusinessRecord,
  type FetchMeter,
  type Fetcher,
  type SearchArea,
} from './source-types';

/**
 * OpenStreetMap through an Overpass server. The public server is a shared volunteer service, so the
 * default settings read an area at most once a week; set LEAD_INTEL_OVERPASS_URL to use another one.
 */
interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export function osmRecord(e: OsmElement): BusinessRecord | null {
  const t = e.tags ?? {};
  const name = (t.name ?? t['name:en'])?.trim();
  const lat = e.lat ?? e.center?.lat;
  const lng = e.lon ?? e.center?.lon;
  if (!name || lat == null || lng == null) return null;
  let category: LeadBusinessCategory;
  if (t.shop === 'hairdresser')
    category =
      t.hairdresser === 'barber' || /\bbarber/i.test(name)
        ? 'BARBER'
        : 'UNISEX_SALON';
  else if (t.shop === 'beauty')
    category = /nail/.test(t.beauty ?? '')
      ? 'NAIL_SALON'
      : /spa/.test(t.beauty ?? '')
        ? 'SPA'
        : 'BEAUTY_SALON';
  else if (t.shop === 'hairdresser_supply') category = 'SUPPLIER';
  else if (t.leisure === 'spa' || t.amenity === 'spa') category = 'SPA';
  else return null;
  const address =
    [
      t['addr:housenumber'],
      t['addr:housename'],
      t['addr:street'],
      t['addr:suburb'],
    ]
      .filter(Boolean)
      .join(', ') || null;
  const social = [t['contact:instagram'], t['contact:facebook']].filter(
    (u): u is string => /^https?:\/\//.test(u ?? ''),
  );
  return {
    source: 'OSM',
    externalId: `${e.type}/${e.id}`,
    url: `https://www.openstreetmap.org/${e.type}/${e.id}`,
    license: 'ODbL-1.0 (© OpenStreetMap contributors)',
    name,
    category,
    phones: [t.phone, t['contact:phone'], t['contact:mobile']].flatMap((p) =>
      p ? p.split(/[;,]/) : [],
    ),
    email: t.email ?? t['contact:email'] ?? null,
    website: t.website ?? t['contact:website'] ?? null,
    socials: social,
    addressLine: address,
    locality: localityOf(address) ?? t['addr:suburb'] ?? null,
    city: t['addr:city'] ?? null,
    state: t['addr:state'] ?? null,
    postalCode: t['addr:postcode'] ?? null,
    lat,
    lng,
    operatingStatus: 'UNKNOWN',
    existence: 0.7,
    data: { shop: t.shop ?? null, brand: t.brand ?? null },
  };
}

export class OsmSource {
  constructor(private readonly fetcher: Fetcher = fetch) {}

  async read(area: SearchArea, meter: FetchMeter): Promise<BusinessRecord[]> {
    const around = `(around:${Math.round(area.radiusKm * 1000)},${area.lat},${area.lng})`;
    const query = `[out:json][timeout:60];(nwr["shop"~"^(hairdresser|beauty|hairdresser_supply)$"]${around};nwr["leisure"="spa"]${around};);out center tags;`;
    const body = await getJson<{ elements?: OsmElement[] }>(
      this.fetcher,
      meter,
      process.env.LEAD_INTEL_OVERPASS_URL?.trim() ||
        'https://overpass-api.de/api/interpreter',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': 'FastQueLeadBot/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
      },
      75_000,
    );
    return (body.elements ?? [])
      .map(osmRecord)
      .filter((r): r is BusinessRecord => !!r);
  }
}
