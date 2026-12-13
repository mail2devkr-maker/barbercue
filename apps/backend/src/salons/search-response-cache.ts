/**
 * Short-lived cache for the PUBLIC salon list (index & idempotency report, 3 Dec 2026).
 *
 * Every salon-list request ran ~6 aggregate queries (queue counts, staff, chairs, reviews, offers,
 * service prices). The response depends ONLY on the query string (the endpoint is public and reads
 * no user), so identical queries within a few seconds can share one result. Identical requests that
 * arrive while the first is still running share its promise (no thundering herd).
 *
 * TTL: SALON_SEARCH_CACHE_TTL_MS (default 20 s in production; 0 disables). Off outside production so
 * tests and CI always see fresh data. Bounded to MAX_ENTRIES, oldest evicted first.
 */
const DEFAULT_TTL_MS = 20_000;
const MAX_ENTRIES = 500;

export function searchCacheTtlMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.SALON_SEARCH_CACHE_TTL_MS?.trim();
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= 300_000 ? n : DEFAULT_TTL_MS;
  }
  // Only production caches by default; tests and local/CI runs (NODE_ENV=development) always see
  // fresh data (a just-published shop must appear in the very next list call there).
  return env.NODE_ENV === 'production' ? DEFAULT_TTL_MS : 0;
}

/** Stable key: same parameters in any order produce the same key. */
export function searchCacheKey(query: Record<string, unknown>): string {
  const entries = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => [k, Array.isArray(v) ? [...v].map(String).sort() : v] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}

export class SearchResponseCache<T> {
  private readonly entries = new Map<string, { at: number; value: Promise<T> }>();

  constructor(
    private readonly ttlMs: () => number = () => searchCacheTtlMs(),
    private readonly now: () => number = () => Date.now(),
  ) {}

  async get(key: string, load: () => Promise<T>): Promise<T> {
    const ttl = this.ttlMs();
    if (ttl <= 0) return load();
    const hit = this.entries.get(key);
    if (hit && this.now() - hit.at < ttl) return hit.value;

    const value = load();
    this.entries.set(key, { at: this.now(), value });
    // A failed load must not be served from the cache.
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
    return value;
  }

  clear(): void {
    this.entries.clear();
  }
}
