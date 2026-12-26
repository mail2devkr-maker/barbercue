import { knownCity } from '../li-prospects.service';
import {
  isPublicAddress,
  assertSafeUrl,
  robotsAllows,
  safeFetch,
} from '../safe-fetch';
import { osmRecord } from '../sources/osm.source';
import {
  overtureRecord,
  OvertureSource,
  type OverturePlace,
} from '../sources/overture.source';
import {
  InstagramSource,
  YouTubeSource,
  GooglePlacesCheck,
} from '../sources/social.sources';
import { RateLimitedError, localityOf } from '../sources/source-types';
import { WebsiteSource, readWebsite } from '../sources/website.source';
import { mapFormFields } from '../li-inbound.service';
import { retryDelayMs } from '../li-agent.service';
import { LiConfigService } from '../li-config.service';
import { leadFlag, webUrl } from '../li-support';

const meter = () => ({ requests: 0, bytes: 0 });
const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

describe('safe fetch', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fd00::1',
    '::ffff:127.0.0.1',
    '2002:7f00:1::',
    '64:ff9b::7f00:1',
  ])('refuses %s', (ip) => expect(isPublicAddress(ip)).toBe(false));
  it('accepts public addresses', () => {
    expect(isPublicAddress('8.8.8.8')).toBe(true);
    expect(isPublicAddress('2606:4700::1111')).toBe(true);
  });
  it.each([
    'http://localhost/',
    'http://127.1/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://[::1]/',
    'file:///etc/passwd',
    'http://user:pw@example.com/',
    'http://example.com:8080/',
    'http://metadata.internal/',
    'gopher://example.com/',
  ])('refuses %s', (u) => expect(() => assertSafeUrl(u)).toThrow());
  it('refuses a public name that points to a private address, when it connects', async () => {
    await expect(
      safeFetch('http://rebind.example.com/', {
        resolver: (_h, cb) =>
          cb(null, [{ address: '169.254.169.254', family: 4 }]),
      }),
    ).rejects.toThrow('Not a public address');
    await expect(
      safeFetch('http://rebind.example.com/', {
        resolver: (_h, cb) =>
          cb(null, [
            { address: '8.8.8.8', family: 4 },
            { address: '10.0.0.1', family: 4 },
          ]),
      }),
    ).rejects.toThrow('Not a public address');
  });
  it('follows robots.txt', () => {
    const r =
      'User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: FastQueLeadBot\nDisallow: /*.php$\n';
    expect(robotsAllows(r, '/private')).toBe(true); // our own group replaces the general one
    expect(robotsAllows(r, '/a/b.php')).toBe(false);
    expect(robotsAllows(r, '/a/b.php?x')).toBe(true);
    expect(robotsAllows(r, '/private/x', 'other')).toBe(false);
    expect(robotsAllows(r, '/private/ok', 'other')).toBe(true);
    expect(robotsAllows('User-agent: *\nDisallow: /', '/')).toBe(false);
    expect(robotsAllows('User-agent: *\nDisallow:', '/')).toBe(true);
    expect(robotsAllows('', '/')).toBe(true);
  });
});

describe('salon websites', () => {
  const html = `<html><script>var x='Owner: Fake Name'</script><a href="tel:+91 98123 45678">Call</a><a href="mailto:Hello@Looks.in?subject=x">m</a>
    <a href="https://www.instagram.com/looks/?hl=en">ig</a><a href="https://www.fresha.com/a/looks">Book</a><p>Priya Sharma, Founder</p><a href="/about-us">About</a></html>`;
  it('reads only what is there', () => {
    expect(readWebsite(html)).toEqual({
      phones: ['+919812345678'],
      email: 'hello@looks.in',
      socials: ['https://www.instagram.com/looks/'],
      software: 'Fresha',
      onlineBooking: true,
      ownerName: 'Priya Sharma',
      ownerDesignation: 'Founder',
    });
    expect(readWebsite('<p>Welcome to our salon</p>')).toMatchObject({
      phones: [],
      email: null,
      ownerName: null,
      onlineBooking: false,
    });
    expect(readWebsite('<p>Our Salon, Founder</p>').ownerName).toBeNull();
  });
  it('is not slowed down by a hostile page', () => {
    const t = Date.now();
    for (const s of [
      '<',
      '<script ',
      '<script>',
      'href="',
      'Aa ',
      '&amp;',
      'href ',
    ])
      readWebsite(s.repeat(Math.floor(600_000 / s.length)));
    expect(Date.now() - t).toBeLessThan(5000);
    const r = Date.now();
    robotsAllows(
      `User-agent: *\nDisallow: ${'*a'.repeat(200)}b`,
      '/' + 'a'.repeat(500),
    );
    expect(Date.now() - r).toBeLessThan(200);
  });
  it('stays away when robots.txt says so and does not leave the site', async () => {
    const seen: string[] = [];
    const site = (robots: string) =>
      new WebsiteSource((u) => {
        seen.push(u);
        return Promise.resolve({
          status: 200,
          url: u,
          body: u.endsWith('robots.txt')
            ? robots
            : `${html}<a href="https://evil.example/about">x</a>`,
          bytes: 10,
        });
      });
    expect(
      await site('User-agent: *\nDisallow: /').read(
        'https://looks.in/',
        meter(),
      ),
    ).toBe('BLOCKED');
    expect(seen).toEqual(['https://looks.in/robots.txt']);
    const m = meter();
    expect(await site('').read('https://looks.in/', m)).toMatchObject({
      software: 'Fresha',
    });
    expect(m.requests).toBeLessThanOrEqual(3);
    expect(seen.every((u) => u.startsWith('https://looks.in/'))).toBe(true);
  });
});

describe('map sources', () => {
  const place: OverturePlace = {
    id: 'x1',
    confidence: 0.8,
    names: { primary: 'Royal Barber Shop' },
    phones: ['+919812345678'],
    addresses: [
      {
        freeform: 'Shop 4, Sec-62',
        locality: 'Noida',
        region: 'IN-UP',
        country: 'IN',
        postcode: '201301',
      },
    ],
    sources: [{ dataset: 'meta', license: 'CDLA-Permissive-2.0' }],
    taxonomy: { primary: 'hair_salon' },
    bbox: { xmin: 77.37, ymin: 28.62 },
  };
  it('keeps the licence and where the fact came from', () => {
    expect(overtureRecord(place, '2026-12-16.0')).toMatchObject({
      category: 'BARBER',
      city: 'Noida',
      state: 'Uttar Pradesh',
      locality: 'Sector 62',
      license: 'CDLA-Permissive-2.0',
      data: { providers: ['meta'] },
    });
  });
  it('skips doubtful, foreign and unrelated places', () => {
    expect(overtureRecord({ ...place, confidence: 0.1 }, 'r')).toBeNull();
    expect(
      overtureRecord(
        { ...place, names: { primary: 'Happy Paws Pet Salon' } },
        'r',
      ),
    ).toBeNull();
    expect(
      overtureRecord({ ...place, addresses: [{ country: 'PK' }] }, 'r'),
    ).toBeNull();
    expect(
      overtureRecord({ ...place, taxonomy: { primary: 'bakery' } }, 'r'),
    ).toBeNull();
  });
  it('reads OpenStreetMap tags', () => {
    expect(
      osmRecord({
        type: 'node',
        id: 7,
        lat: 28.6,
        lon: 77.4,
        tags: {
          name: 'Style Zone',
          shop: 'hairdresser',
          phone: '9812345678; 9812345679',
        },
      }),
    ).toMatchObject({
      category: 'UNISEX_SALON',
      phones: ['9812345678', ' 9812345679'],
      externalId: 'node/7',
    });
    expect(
      osmRecord({
        type: 'node',
        id: 7,
        lat: 1,
        lon: 1,
        tags: { shop: 'hairdresser' },
      }),
    ).toBeNull();
    expect(localityOf('B-12 Alpha II, Greater Noida')).toBe('Alpha 2');
  });
  it('picks the newest release and refuses files from another host', async () => {
    const s = new OvertureSource(((u: string) =>
      Promise.resolve(
        json(
          u.endsWith('catalog.json')
            ? {
                links: ['2026-11-18.0', '2026-12-16.0'].map((r) => ({
                  rel: 'child',
                  href: `./${r}/catalog.json`,
                })),
              }
            : u.endsWith('collection.json')
              ? { links: [{ rel: 'item', href: './1/1.json' }] }
              : {
                  bbox: [70, 20, 80, 30],
                  assets: { aws: { href: 'https://evil.example/x.parquet' } },
                },
        ),
      )) as never);
    expect(await s.latestRelease(meter())).toBe('2026-12-16.0');
    await expect(
      s
        .read(
          '2026-12-16.0',
          {
            id: '',
            name: '',
            city: '',
            state: '',
            lat: 28.5,
            lng: 77.4,
            radiusKm: 5,
          },
          meter(),
        )
        .next(),
    ).rejects.toThrow('Unexpected Overture address');
  });
});

describe('city names in map listings', () => {
  it('finds the known city and leaves misspellings and villages to the area', () => {
    const places = [
      ['Noida', 'Noida'],
      ['Greater Noida', 'Greater Noida'],
      ['Delhi', 'Delhi'],
      ['Ghaziabad', 'Ghaziabad'],
      ['Indirapuram', 'Ghaziabad'],
    ].map(([name, city]) => ({ name, city }));
    const of = (x: string | null) => knownCity(x, places);
    expect(
      ['NOIDA', 'Greater Noida West', 'New Delhi', 'Ghāziābād'].map(of),
    ).toEqual(['Noida', 'Greater Noida', 'Delhi', 'Ghaziabad']);
    expect(of('Indirapuram Ghaziabad')).toBe('Ghaziabad');
    expect(['Gretar Noeda', 'Dadri', '', null].map(of)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('Overture file index', () => {
  it('is downloaded once per run, not once per city', async () => {
    let reads = 0;
    const s = new OvertureSource(((u: string) => {
      if (!u.includes('amazonaws')) throw new Error(u);
      reads += 1;
      return Promise.resolve(new Response('broken', { status: 206 }));
    }) as never) as unknown as {
      remembering(
        u: string,
        f: object,
      ): { slice(a: number, b?: number): Promise<ArrayBuffer> };
      buffer(u: string, n: number, m: object): object;
      forget(): void;
    };
    const url =
      'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/x.parquet';
    const open = () => s.remembering(url, s.buffer(url, 6, meter()));
    await open().slice(0);
    await open().slice(0);
    expect(reads).toBe(1);
    s.forget();
    await open().slice(0);
    expect(reads).toBe(2);
  });
});

describe('social sources', () => {
  afterEach(() =>
    Object.keys(process.env)
      .filter(
        (k) => k.startsWith('LEAD_INTEL_') || k === 'GOOGLE_PLACES_API_KEY',
      )
      .forEach((k) => delete process.env[k]),
  );
  it('are not connected without their own key, and Google needs a price', () => {
    expect(new YouTubeSource().configured()).toBe(false);
    expect(new InstagramSource().configured()).toBe(false);
    process.env.GOOGLE_PLACES_API_KEY = 'k';
    expect(new GooglePlacesCheck().configured()).toBe(false);
    process.env.LEAD_INTEL_GOOGLE_PLACES_USD_PER_1000 = '35';
    expect(GooglePlacesCheck.priceMicroUsd()).toBe(35_000);
    expect(new GooglePlacesCheck().configured()).toBe(true);
  });
  it('never puts the key in the address, keeps no author and reports a rate limit', async () => {
    process.env.LEAD_INTEL_YOUTUBE_API_KEY = 'secret-key';
    const urls: string[] = [];
    const y = new YouTubeSource(((u: string) => {
      urls.push(u);
      return Promise.resolve(
        json(
          u.includes('/search')
            ? { items: [{ id: { videoId: 'abcdefghijk' } }] }
            : {
                items: [
                  {
                    id: 'c1',
                    snippet: {
                      topLevelComment: {
                        snippet: {
                          textDisplay: 'mera salon hai',
                          authorDisplayName: 'Someone',
                          publishedAt: '2026-12-01T00:00:00Z',
                        },
                      },
                    },
                  },
                ],
              },
        ),
      );
    }) as never);
    const r = await y.search('salon software', '', meter());
    expect(r).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain('Someone');
    expect(urls.join()).not.toContain('secret-key');
    const slow = new YouTubeSource((() =>
      Promise.resolve(json({}, 429, { 'retry-after': '120' }))) as never);
    await expect(slow.search('x', '', meter())).rejects.toMatchObject(
      new RateLimitedError(120_000),
    );
  });
});

describe('small rules', () => {
  it('waits longer after every failure, up to a limit', () => {
    expect([1, 2, 3].map((n) => retryDelayMs(n, 0.5) / 60_000)).toEqual([
      1, 4, 16,
    ]);
    expect(retryDelayMs(20, 1)).toBeLessThanOrEqual(6 * 3600_000 * 1.2 + 1);
  });
  it('reads ad form answers by their usual names', () => {
    expect(
      mapFormFields([
        { name: 'FULL_NAME', value: 'Asha' },
        { name: 'PHONE_NUMBER', value: '9812345678' },
        { name: 'salon name?', value: 'Asha Beauty' },
        { name: 'How many branches?', value: '2 outlets' },
        { name: 'CITY', value: 'Noida' },
      ]),
    ).toMatchObject({
      ownerName: 'Asha',
      phone: '9812345678',
      salonName: 'Asha Beauty',
      branches: 2,
      city: 'Noida',
    });
  });
  it('compares scoring only when there are enough results of both kinds', () => {
    const rows = (n: number) =>
      [...Array(n)].flatMap((_, i) => [
        { outcome: 'INTERESTED', score: 60 + i },
        { outcome: 'NOT_INTERESTED', score: 20 + i },
      ]);
    expect(LiConfigService.separation(rows(9)).auc).toBeNull();
    expect(LiConfigService.separation(rows(10)).auc).toBe(1);
  });
  it('keeps every switch off unless the main one is on, and stores only web links', () => {
    process.env.LEAD_INTEL_ADS_ENABLED = 'true';
    delete process.env.LEAD_INTEL_ENABLED;
    expect(leadFlag('LEAD_INTEL_ADS_ENABLED')).toBe(false);
    delete process.env.LEAD_INTEL_ADS_ENABLED;
    expect(webUrl('javascript:alert(1)')).toBeNull();
    expect(webUrl('looks.in')).toBe('https://looks.in/');
  });
});
