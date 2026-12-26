import * as zlib from 'zlib';
import { leadDistanceKm, type LeadBusinessCategory } from '@barbercue/shared';
import {
  getJson,
  localityOf,
  type BusinessRecord,
  type FetchMeter,
  type Fetcher,
  type SearchArea,
} from './source-types';

/**
 * Overture Maps places: open business listings (Meta, Microsoft, Foursquare and others) published
 * about once a month as large files. The files are never downloaded whole: their index says which
 * small blocks cover an area, and only the needed columns of those blocks are read. Licences:
 * CDLA-Permissive-2.0, Apache-2.0 (Foursquare), CC0; each record's own licence is kept with it.
 */
const CATALOG = 'https://stac.overturemaps.org/';
const DATA_HOST = 'overturemaps-us-west-2.s3.us-west-2.amazonaws.com';
/** Overture itself advises that very low confidence places probably do not exist. */
const MIN_CONFIDENCE = 0.2;

const CATEGORY: Record<string, LeadBusinessCategory> = {
  hair_salon: 'UNISEX_SALON',
  hair_stylist: 'UNISEX_SALON',
  barber: 'BARBER',
  beauty_salon: 'BEAUTY_SALON',
  personal_or_beauty_service: 'BEAUTY_SALON',
  skin_care_and_makeup: 'BEAUTY_SALON',
  hair_removal: 'BEAUTY_SALON',
  nail_salon: 'NAIL_SALON',
  makeup_artist: 'MAKEUP_ARTIST',
  spa: 'SPA',
  day_spa: 'SPA',
  health_spa: 'SPA',
  beauty_supply_store: 'SUPPLIER',
  hair_supply_store: 'SUPPLIER',
  beauty_product_supplier: 'SUPPLIER',
};
const STATE: Record<string, string> = {
  'IN-UP': 'Uttar Pradesh',
  'IN-DL': 'Delhi',
  'IN-HR': 'Haryana',
  'IN-MP': 'Madhya Pradesh',
  'IN-BR': 'Bihar',
  'IN-OR': 'Odisha',
  'IN-OD': 'Odisha',
};
const NOT_SALON =
  /\b(pet|dog|cat|clinic|hospital|dental|physio\w*|tattoo|furniture|garage|car (wash|spa)|automobile)\b/i;

export interface OverturePlace {
  id: string;
  confidence: number | null;
  websites?: string[] | null;
  socials?: string[] | null;
  emails?: string[] | null;
  phones?: string[] | null;
  names?: { primary?: string | null } | null;
  addresses?: Array<{
    freeform?: string | null;
    locality?: string | null;
    postcode?: string | null;
    region?: string | null;
    country?: string | null;
  }> | null;
  sources?: Array<{
    property?: string | null;
    dataset?: string | null;
    license?: string | null;
    update_time?: string | null;
  }> | null;
  operating_status?: string | null;
  taxonomy?: { primary?: string | null } | null;
  bbox: { xmin: number; ymin: number };
}

export function overtureCategory(
  primary: string | null | undefined,
  name: string,
): LeadBusinessCategory | null {
  const c = CATEGORY[primary ?? ''];
  if (!c || NOT_SALON.test(name)) return null;
  return c !== 'SUPPLIER' && /\bbarber/i.test(name) ? 'BARBER' : c;
}

export function overtureRecord(
  p: OverturePlace,
  release: string,
): BusinessRecord | null {
  const name = p.names?.primary?.trim();
  if (!name || (p.confidence ?? 0) < MIN_CONFIDENCE) return null;
  const category = overtureCategory(p.taxonomy?.primary, name);
  if (!category) return null;
  const a = p.addresses?.[0];
  if (a?.country && a.country !== 'IN') return null;
  const origin = (p.sources ?? []).filter(
    (s) => s.dataset && s.dataset !== 'Overture',
  );
  const status = p.operating_status ?? '';
  return {
    source: 'OVERTURE',
    externalId: p.id,
    // Overture has no page per place; the map explorer opens at the spot.
    url: `https://explore.overturemaps.org/#18/${p.bbox.ymin.toFixed(5)}/${p.bbox.xmin.toFixed(5)}`,
    license:
      [...new Set(origin.map((s) => s.license).filter(Boolean))]
        .join(', ')
        .slice(0, 120) || 'CDLA-Permissive-2.0',
    name,
    category,
    phones: p.phones ?? [],
    email: p.emails?.[0] ?? null,
    website: p.websites?.[0] ?? null,
    socials: p.socials ?? [],
    addressLine: a?.freeform ?? null,
    locality: localityOf(a?.freeform ?? null),
    city: a?.locality ?? null,
    state: STATE[a?.region ?? ''] ?? null,
    postalCode: a?.postcode ?? null,
    lat: p.bbox.ymin,
    lng: p.bbox.xmin,
    operatingStatus: /perm/.test(status)
      ? 'CLOSED'
      : /temp/.test(status)
        ? 'TEMP_CLOSED'
        : status === 'open'
          ? 'OPEN'
          : 'UNKNOWN',
    existence: p.confidence ?? 0,
    data: {
      release,
      category: p.taxonomy?.primary ?? null,
      providers: [...new Set(origin.map((s) => s.dataset))],
      updated:
        origin
          .map((s) => s.update_time)
          .filter(Boolean)
          .sort()
          .pop() ?? null,
    },
  };
}

interface RowGroup {
  num_rows: bigint;
  columns: Array<{
    meta_data?: {
      path_in_schema: string[];
      statistics?: Record<string, unknown>;
    };
  }>;
}
interface AsyncBuffer {
  byteLength: number;
  slice(start: number, end?: number): Promise<ArrayBuffer>;
}

export interface OvertureBatch {
  /** Row group just finished: the place to continue from after a stop. */
  block: number;
  blocks: number;
  records: BusinessRecord[];
}

export class OvertureSource {
  /** File indexes (about 4 MB each) read lately, so the next city of the same run needs no download. */
  private indexes = new Map<string, ArrayBuffer>();

  constructor(private readonly fetcher: Fetcher = fetch) {}

  /** Frees the kept file indexes; called when a run is over. */
  forget() {
    this.indexes.clear();
  }

  private remembering(url: string, file: AsyncBuffer): AsyncBuffer {
    return {
      byteLength: file.byteLength,
      slice: async (start, end) => {
        const key = `${url}#${start}-${end ?? ''}`;
        const kept = this.indexes.get(key);
        if (kept) return kept;
        const body = await file.slice(start, end);
        if (this.indexes.size >= 6) this.indexes.clear();
        this.indexes.set(key, body);
        return body;
      },
    };
  }

  async latestRelease(meter: FetchMeter): Promise<string> {
    const c = await getJson<{
      latest?: string;
      links: Array<{ rel: string; href: string }>;
    }>(this.fetcher, meter, `${CATALOG}catalog.json`);
    const all = [
      c.latest,
      ...c.links
        .filter((l) => l.rel === 'child')
        .map((l) => l.href.split('/').slice(-2)[0]),
    ].filter((r): r is string => !!r && /^\d{4}-\d{2}-\d{2}\.\d+$/.test(r));
    if (!all.length) throw new Error('No Overture release found');
    return c.latest && all.includes(c.latest) ? c.latest : all.sort().pop()!;
  }

  private async files(
    release: string,
    box: number[],
    meter: FetchMeter,
  ): Promise<Array<{ url: string; size: number }>> {
    const base = `${CATALOG}${release}/places/place/`;
    const col = await getJson<{ links: Array<{ rel: string; href: string }> }>(
      this.fetcher,
      meter,
      `${base}collection.json`,
    );
    const items = await Promise.all(
      col.links
        .filter((l) => l.rel === 'item')
        .map((l) => {
          const u = new URL(l.href, base);
          if (u.origin !== new URL(CATALOG).origin)
            throw new Error('Unexpected Overture address');
          return getJson<{
            bbox: number[];
            assets: Record<string, { href: string; 'file:size'?: number }>;
          }>(this.fetcher, meter, u.toString());
        }),
    );
    return items
      .filter(
        (i) =>
          i.bbox[0] <= box[2] &&
          i.bbox[2] >= box[0] &&
          i.bbox[1] <= box[3] &&
          i.bbox[3] >= box[1],
      )
      .map((i) => {
        const a = i.assets.aws;
        const u = new URL(a.href);
        if (u.protocol !== 'https:' || u.hostname !== DATA_HOST)
          throw new Error('Unexpected Overture address');
        return { url: u.toString(), size: a['file:size'] ?? 0 };
      });
  }

  private buffer(url: string, size: number, meter: FetchMeter): AsyncBuffer {
    return {
      byteLength: size,
      slice: async (start, end = size) => {
        for (let attempt = 1; ; attempt++) {
          try {
            meter.requests += 1;
            const res = await this.fetcher(url, {
              headers: { range: `bytes=${start}-${end - 1}` },
              redirect: 'error',
              signal: AbortSignal.timeout(90_000),
            });
            if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
            const body = await res.arrayBuffer();
            meter.bytes += body.byteLength;
            return body;
          } catch (e) {
            if (attempt >= 3) throw e;
            await new Promise((r) => setTimeout(r, 500 * attempt));
          }
        }
      },
    };
  }

  /** Salon businesses inside the area, one file block at a time so memory stays small. */
  async *read(
    release: string,
    area: SearchArea,
    meter: FetchMeter,
    fromBlock = 0,
  ): AsyncGenerator<OvertureBatch> {
    const dLat = area.radiusKm / 110.57;
    const dLng =
      area.radiusKm / (111.32 * Math.cos((area.lat * Math.PI) / 180));
    const box = [
      area.lng - dLng,
      area.lat - dLat,
      area.lng + dLng,
      area.lat + dLat,
    ];
    const unzstd = (
      zlib as unknown as { zstdDecompressSync?: (b: Uint8Array) => Buffer }
    ).zstdDecompressSync;
    if (!unzstd)
      throw new Error(
        'This Node version cannot read Overture files (needs 22.15 or newer).',
      );
    const compressors = {
      ZSTD: (input: Uint8Array) => new Uint8Array(unzstd(input)),
    };
    const files = await this.files(release, box, meter);
    const { parquetMetadataAsync, parquetReadObjects } =
      await import('hyparquet');
    const work: Array<{
      file: AsyncBuffer;
      metadata: unknown;
      start: number;
      end: number;
    }> = [];
    for (const f of files) {
      const file = this.buffer(f.url, f.size, meter);
      const metadata = await parquetMetadataAsync(
        this.remembering(f.url, file),
        { initialFetchSize: 4 * 1024 * 1024 },
      );
      let at = 0;
      for (const g of metadata.row_groups as unknown as RowGroup[]) {
        const rows = Number(g.num_rows);
        const stat = (path: string, k: 'min_value' | 'max_value') =>
          Number(
            g.columns.find(
              (c) => c.meta_data?.path_in_schema.join('.') === path,
            )?.meta_data?.statistics?.[k] ?? NaN,
          );
        // Unknown bounds must be read, not skipped.
        const apart =
          stat('bbox.xmin', 'min_value') > box[2] ||
          stat('bbox.xmax', 'max_value') < box[0] ||
          stat('bbox.ymin', 'min_value') > box[3] ||
          stat('bbox.ymax', 'max_value') < box[1];
        if (!apart) work.push({ file, metadata, start: at, end: at + rows });
        at += rows;
      }
    }
    for (let block = fromBlock; block < work.length; block++) {
      const w = work[block];
      const common = {
        file: w.file,
        metadata: w.metadata as never,
        compressors,
      };
      const light = (await parquetReadObjects({
        ...common,
        rowStart: w.start,
        rowEnd: w.end,
        columns: ['bbox', 'taxonomy'],
      })) as unknown as OverturePlace[];
      const wanted: number[] = [];
      light.forEach((p, i) => {
        if (
          CATEGORY[p.taxonomy?.primary ?? ''] &&
          leadDistanceKm(area.lat, area.lng, p.bbox.ymin, p.bbox.xmin) <=
            area.radiusKm
        )
          wanted.push(i);
      });
      const records: BusinessRecord[] = [];
      if (wanted.length) {
        const first = wanted[0];
        const rows = (await parquetReadObjects({
          ...common,
          rowStart: w.start + first,
          rowEnd: w.start + wanted[wanted.length - 1] + 1,
          columns: [
            'id',
            'confidence',
            'websites',
            'socials',
            'emails',
            'phones',
            'names',
            'addresses',
            'sources',
            'operating_status',
            'taxonomy',
            'bbox',
          ],
        })) as unknown as OverturePlace[];
        for (const i of wanted) {
          const r = overtureRecord(rows[i - first], release);
          if (r) records.push(r);
        }
      }
      yield { block, blocks: work.length, records };
    }
  }
}
