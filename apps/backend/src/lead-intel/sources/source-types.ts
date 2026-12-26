import type {
  LeadBusinessCategory,
  LeadOwnerStatus,
  LeadSource,
} from '@barbercue/shared';

/** One business as an outside source describes it. Missing facts stay null; nothing is guessed. */
export interface BusinessRecord {
  source: LeadSource;
  externalId: string;
  url: string | null;
  license: string | null;
  name: string;
  category: LeadBusinessCategory;
  phones: string[];
  email: string | null;
  website: string | null;
  socials: string[];
  addressLine: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  lat: number | null;
  lng: number | null;
  operatingStatus: 'OPEN' | 'CLOSED' | 'TEMP_CLOSED' | 'UNKNOWN';
  /** 0–1: how sure the source is that the business exists. */
  existence: number;
  ownerName?: string | null;
  ownerStatus?: LeadOwnerStatus;
  branches?: number | null;
  data: Record<string, unknown>;
}

export interface SearchArea {
  id: string;
  name: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  radiusKm: number;
}

/** A public text found in a social source. The author's name is deliberately not kept. */
export interface PublicText {
  source: LeadSource;
  externalId: string;
  url: string | null;
  text: string;
  postedAt: Date | null;
}

export class RateLimitedError extends Error {
  constructor(readonly retryAfterMs: number) {
    super('The source asked us to slow down.');
  }
}

export interface FetchMeter {
  requests: number;
  bytes: number;
}

export type Fetcher = typeof fetch;

/** JSON from a fixed, trusted host. Never used with an address that came from data. */
export async function getJson<T>(
  fetcher: Fetcher,
  meter: FetchMeter,
  url: string,
  init: RequestInit = {},
  timeoutMs = 30_000,
): Promise<T> {
  meter.requests += 1;
  const res = await fetcher(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 429 || res.status === 503) {
    const after = Number(res.headers.get('retry-after'));
    throw new RateLimitedError(after > 0 ? after * 1000 : 0);
  }
  // The body can echo a key or token, so only the status is reported.
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  meter.bytes += text.length;
  return JSON.parse(text) as T;
}

/** "Sector 62", "Alpha 1", from a free-text Indian address. */
export function localityOf(address: string | null): string | null {
  if (!address) return null;
  const s = /\bsec(?:tor)?[\s.-]*(\d{1,3}[a-z]?)\b/i.exec(address);
  if (s) return `Sector ${s[1].toUpperCase()}`;
  const g =
    /\b(alpha|beta|gamma|delta|omicron|chi|phi|swarn nagari|jagat farm|raj nagar(?: extension)?|vaishali|vasundhara|kaushambi|indirapuram|crossings? republik|gaur city|kavi nagar|shastri nagar|sahibabad|dadri|surajpur|kasna)[\s-]*(i{1,3}|[1-3])?\b/i.exec(
      address,
    );
  if (!g) return null;
  const n = { i: '1', ii: '2', iii: '3' }[(g[2] ?? '').toLowerCase()] ?? g[2];
  const name = g[1]
    .toLowerCase()
    .replace(/crossing /, 'crossings ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return n ? `${name} ${n}` : name;
}
