import { SearchResponseCache, searchCacheKey, searchCacheTtlMs } from './search-response-cache';

describe('SearchResponseCache (public salon list)', () => {
  it('serves an identical query from cache within the TTL and reloads after it', async () => {
    let now = 0;
    const cache = new SearchResponseCache<number>(() => 20_000, () => now);
    const load = jest.fn(async () => 7);
    expect(await cache.get('k', load)).toBe(7);
    now = 19_000;
    expect(await cache.get('k', load)).toBe(7);
    expect(load).toHaveBeenCalledTimes(1);
    now = 21_000;
    await cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight load between concurrent identical requests', async () => {
    const cache = new SearchResponseCache<number>(() => 20_000);
    let resolve!: (n: number) => void;
    const load = jest.fn(() => new Promise<number>((r) => (resolve = r)));
    const a = cache.get('k', load);
    const b = cache.get('k', load);
    resolve(3);
    expect(await Promise.all([a, b])).toEqual([3, 3]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('never caches a failure', async () => {
    const cache = new SearchResponseCache<number>(() => 20_000);
    await expect(cache.get('k', async () => Promise.reject(new Error('db down')))).rejects.toThrow('db down');
    expect(await cache.get('k', async () => 5)).toBe(5);
  });

  it('is off when the TTL is 0 (default under Jest)', async () => {
    expect(searchCacheTtlMs({ NODE_ENV: 'test' })).toBe(0);
    expect(searchCacheTtlMs({ NODE_ENV: 'production' })).toBe(20_000);
    expect(searchCacheTtlMs({ NODE_ENV: 'production', SALON_SEARCH_CACHE_TTL_MS: '0' })).toBe(0);
    const cache = new SearchResponseCache<number>(() => 0);
    const load = jest.fn(async () => 1);
    await cache.get('k', load);
    await cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('builds the same key for the same parameters in any order, and different keys otherwise', () => {
    expect(searchCacheKey({ city: 'pune', q: 'cut', limit: 20 })).toBe(searchCacheKey({ limit: 20, q: 'cut', city: 'pune' }));
    expect(searchCacheKey({ city: 'pune' })).not.toBe(searchCacheKey({ city: 'delhi' }));
    expect(searchCacheKey({ city: 'pune', q: undefined })).toBe(searchCacheKey({ city: 'pune' }));
  });
});
