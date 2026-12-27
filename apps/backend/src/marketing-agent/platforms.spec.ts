import { metaAds, setAdsFetch } from './ads';
import {
  PLATFORMS,
  PlatformRefused,
  PlatformUnsure,
  setPlatformFetch,
  type Outgoing,
} from './platforms';

/** The adapters against scripted answers in the providers' documented form. No real account is involved. */
const calls: Array<{
  url: string;
  method: string;
  body: string;
  headers: Record<string, string>;
}> = [];
let answers: Array<Response | Error> = [];
const fake = ((url: string, init: RequestInit = {}) => {
  calls.push({
    url: String(url),
    method: init.method ?? 'GET',
    body:
      typeof init.body === 'string'
        ? init.body
        : init.body instanceof URLSearchParams
          ? init.body.toString()
          : init.body
            ? '[bytes]'
            : '',
    headers: (init.headers ?? {}) as Record<string, string>,
  });
  const a = answers.shift();
  if (!a) throw new Error(`No answer prepared for ${String(url)}`);
  return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
}) as unknown as typeof fetch;
const ok = (b: unknown, headers: Record<string, string> = {}, status = 200) =>
  new Response(JSON.stringify(b), { status, headers });
const pending: string[] = [];
const post = (o: Partial<Outgoing> = {}): Outgoing => ({
  caption: 'Hello #salon',
  title: 'T',
  hashtags: ['#salon'],
  videoUrl: 'https://api.example.test/v.mp4',
  coverUrl: 'https://api.example.test/c.jpg',
  file: () => Promise.resolve(Buffer.from('video')),
  seconds: 20,
  kind: 'REEL',
  aiMade: true,
  pendingId: null,
  onPending: (id) => Promise.resolve(void pending.push(id)),
  ...o,
});
const signal = new AbortController().signal;
const ENV = {
  MARKETING_META_TOKEN: 'secret-token',
  MARKETING_IG_USER_ID: '1',
  MARKETING_FB_PAGE_ID: '2',
  MARKETING_API_URL: 'https://api.example.test',
  MARKETING_YOUTUBE_CLIENT_ID: 'c',
  MARKETING_YOUTUBE_CLIENT_SECRET: 's',
  MARKETING_YOUTUBE_REFRESH_TOKEN: 'r',
  MARKETING_LINKEDIN_TOKEN: 'l',
  MARKETING_LINKEDIN_ORG_ID: '9',
  MARKETING_LINKEDIN_VERSION: '202612',
  MARKETING_META_ADS_TOKEN: 'ads',
  MARKETING_META_AD_ACCOUNT_ID: '5',
};

beforeEach(() => {
  Object.assign(process.env, ENV);
  calls.length = 0;
  pending.length = 0;
  answers = [];
  setPlatformFetch(fake);
  setAdsFetch(fake);
});
afterAll(() => {
  Object.keys(ENV).forEach((k) => delete process.env[k]);
  setPlatformFetch(null);
  setAdsFetch(null);
});

it('says what is missing instead of failing', () => {
  delete process.env.MARKETING_IG_USER_ID;
  expect(PLATFORMS.INSTAGRAM.problem()).toContain('MARKETING_IG_USER_ID');
  expect(PLATFORMS.WHATSAPP.problem()).toContain('AI Sales Agent');
  expect(PLATFORMS.WEBSITE.problem()).toBeNull();
});
it('Instagram: container, wait, publish; a retry goes on with the same container', async () => {
  answers = [ok({ id: 'c1' }), ok({ status_code: 'IN_PROGRESS' })];
  expect(await PLATFORMS.INSTAGRAM.publish(post(), signal)).toEqual({
    state: 'WAIT',
    seconds: 20,
  });
  expect(pending).toEqual(['c1']);
  expect(calls[0].body).toContain('media_type=REELS');
  expect(calls[0].url).not.toContain('secret-token');
  answers = [
    ok({ status_code: 'FINISHED' }),
    ok({ id: 'm1' }),
    ok({ permalink: 'https://instagram.com/reel/x' }),
  ];
  expect(
    await PLATFORMS.INSTAGRAM.publish(post({ pendingId: 'c1' }), signal),
  ).toEqual({
    state: 'DONE',
    externalId: 'm1',
    url: 'https://instagram.com/reel/x',
  });
  expect(calls.filter((c) => c.url.endsWith('/1/media')).length).toBe(1);
});
it('does not repeat a last step that got no answer', async () => {
  answers = [ok({ status_code: 'FINISHED' }), new Error('socket hang up')];
  await expect(
    PLATFORMS.INSTAGRAM.publish(post({ pendingId: 'c1' }), signal),
  ).rejects.toBeInstanceOf(PlatformUnsure);
  answers = [ok({ error: { message: 'x' } }, {}, 503)];
  await expect(
    PLATFORMS.FACEBOOK.publish(post(), signal),
  ).rejects.toBeInstanceOf(PlatformUnsure);
});
it('knows a refusal and hides the key in it', async () => {
  answers = [
    ok({ error: { message: 'Bad access_token=secret-token' } }, {}, 400),
  ];
  const e = await PLATFORMS.FACEBOOK.publish(post(), signal).catch(
    (x: unknown) => x as Error,
  );
  expect(e).toBeInstanceOf(PlatformRefused);
  expect((e as Error).message).not.toContain('secret-token');
});
it('YouTube: marks the film as made with AI, and asks before sending again', async () => {
  answers = [
    ok({ access_token: 'a' }),
    ok({}, { location: 'https://www.googleapis.com/upload/x' }),
    ok({ id: 'yt1' }),
  ];
  expect(await PLATFORMS.YOUTUBE.publish(post(), signal)).toMatchObject({
    state: 'DONE',
    externalId: 'yt1',
  });
  expect(JSON.parse(calls[1].body)).toMatchObject({
    status: { containsSyntheticMedia: true, selfDeclaredMadeForKids: false },
  });
  answers = [ok({ access_token: 'a' }), ok({ id: 'yt1' })];
  expect(
    await PLATFORMS.YOUTUBE.publish(
      post({ pendingId: 'https://www.googleapis.com/upload/x' }),
      signal,
    ),
  ).toMatchObject({ externalId: 'yt1' });
  expect(calls[calls.length - 1].headers['content-range']).toBe('bytes */5');
});
it('YouTube: refuses an upload address on another host', async () => {
  answers = [
    ok({ access_token: 'a' }),
    ok({}, { location: 'https://evil.example/upload' }),
  ];
  await expect(PLATFORMS.YOUTUBE.publish(post(), signal)).rejects.toThrow(
    'no upload address',
  );
});
it('LinkedIn: upload, wait, post', async () => {
  answers = [
    ok({
      value: {
        video: 'urn:li:video:1',
        uploadToken: '',
        uploadInstructions: [
          {
            uploadUrl: 'https://www.linkedin.com/u',
            firstByte: 0,
            lastByte: 4,
          },
        ],
      },
    }),
    ok({}, { etag: '"e1"' }),
    ok({}),
    ok({ status: 'AVAILABLE' }),
    ok({}, { 'x-restli-id': 'urn:li:share:7' }, 201),
  ];
  expect(await PLATFORMS.LINKEDIN.publish(post(), signal)).toMatchObject({
    externalId: 'urn:li:share:7',
  });
  expect(JSON.parse(calls[2].body)).toMatchObject({
    finalizeUploadRequest: { uploadedPartIds: ['e1'] },
  });
});
it('reads numbers and leaves out what the platform does not tell', async () => {
  answers = [
    ok({
      data: [
        { name: 'views', values: [{ value: 120 }] },
        { name: 'ig_reels_avg_watch_time', values: [{ value: 8500 }] },
      ],
    }),
  ];
  expect(await PLATFORMS.INSTAGRAM.numbers!('m1')).toEqual({
    views: 120,
    avgWatchSeconds: 8.5,
  });
});
describe('Meta adverts', () => {
  const wish = {
    name: 'A',
    link: 'https://fastque.com/go/M1',
    message: 'm',
    title: 't',
    videoUrl: 'https://api.example.test/v',
    coverUrl: 'https://api.example.test/c',
    dailyBudgetUsd: 5,
    endsAt: new Date(Date.now() + 86_400_000),
    usdToInr: 90,
  };
  it('are made paused, in the currency of the account', async () => {
    answers = [
      ok({ currency: 'INR' }),
      ok({ id: 'k' }),
      ok({ id: 's' }),
      ok({ id: 'v' }),
      ok({ id: 'cr' }),
      ok({ id: 'ad' }),
    ];
    expect(await metaAds.create(wish)).toBe('k');
    expect(JSON.parse(calls[1].body)).toMatchObject({ status: 'PAUSED' });
    expect(JSON.parse(calls[2].body)).toMatchObject({
      status: 'PAUSED',
      daily_budget: 45_000,
    });
  });
  it('are taken away again when a later step fails, and never guess an exchange rate', async () => {
    answers = [
      ok({ currency: 'USD' }),
      ok({ id: 'k' }),
      ok({ error: { message: 'no' } }, {}, 400),
      ok({ success: true }),
    ];
    await expect(metaAds.create(wish)).rejects.toThrow('HTTP 400');
    expect(JSON.parse(calls[calls.length - 1].body)).toEqual({
      status: 'DELETED',
    });
    answers = [ok({ currency: 'INR' })];
    await expect(metaAds.create({ ...wish, usdToInr: null })).rejects.toThrow(
      'rupee price',
    );
  });
});
