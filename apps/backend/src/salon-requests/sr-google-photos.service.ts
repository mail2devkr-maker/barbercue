import { Injectable, Logger } from '@nestjs/common';
import type { SalonPhotoDto, SalonPhotosDto } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SalonRequestsService } from './salon-requests.service';

const API = 'https://places.googleapis.com/v1/';
/** One photo when the page opens, the next ones only when the customer asks for them. */
const FIRST = 1;
/** Google gives ten at most. */
const MORE = 9;
const LOOK_AGAIN_MS = 30 * 86_400_000;
/** About 400 m each way: the salon itself, not a namesake elsewhere. */
const BOX = 0.004;
const NONE: SalonPhotosDto = { photos: [], more: 0 };

const key = () => (process.env.GOOGLE_PLACES_API_KEY ?? '').trim();
const cap = (name: string, normal: number) => {
  const v = (process.env[name] ?? '').trim();
  return /^\d+$/.test(v) ? Number(v) : normal;
};
/** Off unless switched on and a key is there. */
export const googlePhotosOn = () =>
  process.env.SALON_REQUESTS_GOOGLE_PHOTOS === 'true' && !!key();
/** India's free monthly amount is 7,000 photos; 220 a day stays below it. */
const photosPerDay = () => cap('SALON_GOOGLE_PHOTOS_PER_DAY', 220);
const searchesPerDay = () => cap('SALON_GOOGLE_SEARCHES_PER_DAY', 500);

const COMMON = new Set(
  'the and by of in at a n salon saloon salons unisex beauty parlour parlor hair cut cuts cutting studio makeover makeup spa men mens women ladies gents family luxury professional academy noida delhi ghaziabad greater gurugram gurgaon faridabad ncr sector'.split(
    ' ',
  ),
);
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
/** The words that make the name its own must be the same, from the first one (an area may follow): "Iconic Looks Salon" is "Iconic looks", not "New Looks". */
export function sameSalonName(a: string, b: string): boolean {
  const own = (s: string) => words(s).filter((w) => !COMMON.has(w));
  const [x, y] = [own(a), own(b)];
  if (!x.length || !y.length)
    return words(a).join('') === words(b).join('') && a.trim() !== '';
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.join('').length >= 3 && few.every((w, i) => many[i] === w);
}

interface GooglePhoto {
  name?: string;
  widthPx?: number;
  heightPx?: number;
  authorAttributions?: Array<{ displayName?: string; uri?: string }>;
}

/**
 * Photos of a salon: its real ones when we have them, otherwise straight from Google at the moment a customer opens its page. Google's rules: only the
 * place id may be kept; photos are never stored, and each is shown with its author and "Google Maps".
 */
@Injectable()
export class SrGooglePhotosService {
  private readonly log = new Logger(SrGooglePhotosService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: SalonRequestsService,
  ) {}

  async photos(prospectId: string, more: boolean): Promise<SalonPhotosDto> {
    const salon = await this.requests.listing(prospectId);
    const own = await this.prisma.srPhoto.findMany({
      where: { prospectId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (own.length)
      return {
        photos: more
          ? []
          : own.map((p) => ({
              url: p.url,
              width: p.width,
              height: p.height,
              author: null,
              authorUrl: null,
            })),
        more: 0,
        own: true,
      };
    if (!googlePhotosOn()) return NONE;
    try {
      const place = await this.place(salon);
      if (!place) return NONE;
      const found = await this.call<{ photos?: GooglePhoto[] }>(
        `places/${encodeURIComponent(place)}`,
        'photos',
      );
      const all = (found.photos ?? []).filter((p) => p.name);
      const wanted = more
        ? all.slice(FIRST, FIRST + MORE)
        : all.slice(0, FIRST);
      const photos = (
        await Promise.all(wanted.map((p) => this.photo(p)))
      ).filter((p) => p !== null);
      return {
        photos,
        more: more ? 0 : Math.max(0, Math.min(all.length - FIRST, MORE)),
      };
    } catch (e) {
      // The page works without photos; the key must never reach a log.
      this.log.warn(
        `No Google photos: ${e instanceof Error ? e.name : 'error'} ${(e as { status?: number }).status ?? ''}`,
      );
      return NONE;
    }
  }

  private async photo(p: GooglePhoto): Promise<SalonPhotoDto | null> {
    if (!(await this.reserve('photos', photosPerDay()))) return null;
    const r = await this.call<{ photoUri?: string }>(
      `${p.name}/media?maxWidthPx=1000&skipHttpRedirect=true`,
    );
    if (!r.photoUri?.startsWith('https://')) return null;
    const by = p.authorAttributions?.[0];
    const uri = by?.uri?.startsWith('//') ? `https:${by.uri}` : by?.uri;
    return {
      url: r.photoUri,
      width: p.widthPx ?? null,
      height: p.heightPx ?? null,
      author: by?.displayName ?? null,
      authorUrl: uri?.startsWith('https://') ? uri : null,
    };
  }

  /** Google's id of the salon. Looked up once and kept; a salon Google does not know is tried again after a month. */
  private async place(s: {
    id: string;
    name: string;
    addressLine: string | null;
    lat: number | null;
    lng: number | null;
  }): Promise<string | null> {
    const kept = await this.prisma.srGooglePlace.findUnique({
      where: { prospectId: s.id },
    });
    if (kept?.placeId) return kept.placeId;
    if (kept && Date.now() - kept.checkedAt.getTime() < LOOK_AGAIN_MS)
      return null;
    if (s.lat === null || s.lng === null) return null;
    if (!(await this.reserve('searches', searchesPerDay()))) return null;
    const r = await this.call<{
      places?: Array<{ id: string; displayName?: { text?: string } }>;
    }>('places:searchText', 'places.id,places.displayName', {
      textQuery: `${s.name}, ${s.addressLine ?? ''}`.slice(0, 200),
      regionCode: 'IN',
      pageSize: 5,
      locationRestriction: {
        rectangle: {
          low: { latitude: s.lat - BOX, longitude: s.lng - BOX },
          high: { latitude: s.lat + BOX, longitude: s.lng + BOX },
        },
      },
    });
    const placeId =
      r.places?.find((p) => sameSalonName(p.displayName?.text ?? '', s.name))
        ?.id ?? null;
    const data = { placeId, checkedAt: new Date() };
    await this.prisma.srGooglePlace.upsert({
      where: { prospectId: s.id },
      create: { prospectId: s.id, ...data },
      update: data,
    });
    return placeId;
  }

  /** Counts a call before it is made, so that a busy day can never cost more than planned. */
  private async reserve(
    what: 'photos' | 'searches',
    limit: number,
  ): Promise<boolean> {
    if (limit < 1) return false;
    const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const n =
      what === 'photos'
        ? await this.prisma
            .$executeRaw`INSERT INTO sr_google_use (day, photos) VALUES (${day}::date, 1) ON CONFLICT (day) DO UPDATE SET photos = sr_google_use.photos + 1 WHERE sr_google_use.photos < ${limit}`
        : await this.prisma
            .$executeRaw`INSERT INTO sr_google_use (day, searches) VALUES (${day}::date, 1) ON CONFLICT (day) DO UPDATE SET searches = sr_google_use.searches + 1 WHERE sr_google_use.searches < ${limit}`;
    return n === 1;
  }

  private async call<T>(
    path: string,
    fields?: string,
    body?: object,
  ): Promise<T> {
    const r = await fetch(API + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'x-goog-api-key': key(),
        ...(fields ? { 'x-goog-fieldmask': fields } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok)
      throw Object.assign(new Error('Google refused'), { status: r.status });
    return (await r.json()) as T;
  }
}
