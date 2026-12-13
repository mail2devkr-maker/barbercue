import sharp from 'sharp';
import { LocalVisionMenuExtractor, menuExtractorFromEnv, UnconfiguredMenuExtractor } from '../onboarding/menu-extraction/menu-extractor';
import {
  LOCAL_VISION_LOCATE_SIDE,
  LOCAL_VISION_MAX_SIDE,
  localVisionEndpoint,
  menuCropBox,
  parseMenuRows,
  prepareVisionImage,
  readImageAsJson,
  readMenuRowsWithIrish,
} from './local-vision';

const TOKEN = 'x'.repeat(40);
/** An OpenAI-style streamed answer, split into two chunks like a real server. */
const sse = (text: string) => {
  const half = Math.floor(text.length / 2);
  const lines = [text.slice(0, half), text.slice(half)]
    .map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
    .join('') + 'data: [DONE]\n\n';
  return new Response(lines, { status: 200, headers: { 'content-type': 'text/event-stream' } });
};
const photo = () =>
  sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 240, g: 230, b: 210 } } })
    .jpeg()
    .toBuffer();

describe('local vision endpoint (IRISH)', () => {
  it('is off without a URL and refuses unsafe public URLs', () => {
    expect(localVisionEndpoint({})).toEqual({ error: 'LOCAL_VISION_MODEL_URL is not set.' });
    expect(localVisionEndpoint({ LOCAL_VISION_MODEL_URL: 'http://irish.example.com' })).toHaveProperty('error');
    expect(localVisionEndpoint({ LOCAL_VISION_MODEL_URL: 'https://irish.example.com' })).toHaveProperty('error');
    expect(
      localVisionEndpoint({ LOCAL_VISION_MODEL_URL: 'https://irish.example.com', LOCAL_VISION_MODEL_TOKEN: 'short' }),
    ).toHaveProperty('error');
    expect(
      localVisionEndpoint({ LOCAL_VISION_MODEL_URL: 'https://u:p@irish.example.com', LOCAL_VISION_MODEL_TOKEN: TOKEN }),
    ).toHaveProperty('error');
  });

  it('accepts an https URL with a long token, and a private URL without one', () => {
    expect(
      localVisionEndpoint({ LOCAL_VISION_MODEL_URL: 'https://irish.example.com/', LOCAL_VISION_MODEL_TOKEN: TOKEN }),
    ).toEqual({ url: 'https://irish.example.com', token: TOKEN });
    expect(localVisionEndpoint({ LOCAL_VISION_MODEL_URL: 'http://127.0.0.1:8091' })).toEqual({
      url: 'http://127.0.0.1:8091',
      token: null,
    });
  });

  it('scales a large photo down before sending it', async () => {
    const meta = await sharp(await prepareVisionImage(await photo())).metadata();
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(LOCAL_VISION_MAX_SIDE);
    expect(meta.format).toBe('jpeg');
  });

  it('sends the photo as an OpenAI-style image message with the bearer token, no redirects', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetcher = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return sse('{"services":[]}');
    }) as unknown as typeof fetch;
    const text = await readImageAsJson({ url: 'https://irish.example.com', token: TOKEN }, 'Read it', await photo(), { fetcher });
    expect(text).toBe('{"services":[]}');
    expect(seen!.url).toBe('https://irish.example.com/v1/chat/completions');
    expect(seen!.init.redirect).toBe('error');
    expect((seen!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
    const body = JSON.parse(String(seen!.init.body));
    expect(body.messages[0].content[0]).toEqual({ type: 'text', text: 'Read it' });
    expect(body.messages[0].content[1].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.stream).toBe(true);
  });

  it('fails clearly on an HTTP error', async () => {
    const fetcher = (async () => new Response('no', { status: 401 })) as unknown as typeof fetch;
    await expect(
      readImageAsJson({ url: 'https://irish.example.com', token: TOKEN }, 'Read it', await photo(), { fetcher }),
    ).rejects.toThrow('Vision model HTTP 401');
  });
});

describe('menu rows from the short-key format', () => {
  it('drops nameless rows and impossible numbers', () => {
    expect(parseMenuRows(JSON.stringify({ s: [{ n: ' ', p: 1 }, { n: 'Facial', p: -5, t: 'F', g: 'W', m: 9999 }] }))).toEqual([
      { name: 'Facial', price: null, startsFrom: false, gender: 'WOMEN', minutes: null },
    ]);
    expect(() => parseMenuRows('{"services":[]}')).toThrow();
  });
});

describe('menu extraction through IRISH', () => {
  it('uses IRISH only when the switch, provider and a safe endpoint are all set', () => {
    const base = { ONBOARDING_MENU_EXTRACTION_PROVIDER: 'local', LOCAL_VISION_MODEL_URL: 'https://irish.example.com', LOCAL_VISION_MODEL_TOKEN: TOKEN };
    expect(menuExtractorFromEnv(base)).toBeInstanceOf(UnconfiguredMenuExtractor);
    expect(menuExtractorFromEnv({ ...base, ONBOARDING_MENU_EXTRACTION_ENABLED: 'true' })).toBeInstanceOf(LocalVisionMenuExtractor);
    expect(
      menuExtractorFromEnv({ ...base, ONBOARDING_MENU_EXTRACTION_ENABLED: 'true', LOCAL_VISION_MODEL_TOKEN: 'short' }),
    ).toBeInstanceOf(UnconfiguredMenuExtractor);
  });

  it('parses the model rows with the same rules as Gemini (no invented prices)', async () => {
    let sent: { response_format: { type: string } } | null = null;
    const fetcher = (async (_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return sse(JSON.stringify({ s: [
        { n: 'Hair Cut', p: 150, t: 'F', g: 'M', m: null },
        { n: 'Hair Colour', p: 500, t: 'S', g: 'M', m: null },
        { n: 'Hair Spa', p: null, t: 'F', g: null, m: 45 },
      ] }));
    }) as unknown as typeof fetch;
    const rows = await new LocalVisionMenuExtractor({ url: 'https://irish.example.com', token: TOKEN }, fetcher).extract(await photo());
    expect(sent!.response_format.type).toBe('json_schema');
    expect(rows.map((r) => [r.name, r.price, r.priceType, r.gender, r.durationMinutes])).toEqual([
      ['Hair Cut', 150, 'FIXED', 'MEN', null],
      ['Hair Colour', 500, 'STARTS_FROM', 'MEN', null],
      ['Hair Spa', null, 'FIXED', null, 45],
    ]);
    expect(rows[2].uncertainFields).toEqual(['basePrice']);
  });
});

describe('reading only the menu card (IRISH)', () => {
  const endpoint = { url: 'https://irish.example.com', token: TOKEN };
  const rowsJson = JSON.stringify({ s: [{ n: 'Haircut + Eyebrow (free)', p: 200, t: 'F', g: 'W', m: null }] });
  const sentSide = async (init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const b64 = String(body.messages[0].content[1].image_url.url).split(',')[1];
    const meta = await sharp(Buffer.from(b64, 'base64')).metadata();
    return { prompt: String(body.messages[0].content[0].text), side: Math.max(meta.width ?? 0, meta.height ?? 0) };
  };

  it('turns the 0-1000 box into pixels with a margin, and distrusts unusable boxes', () => {
    expect(menuCropBox('{"x1":100,"y1":150,"x2":850,"y2":750}', 591, 1280)).toEqual({
      left: 23, top: 166, width: 515, height: 820,
    });
    expect(menuCropBox('not json', 591, 1280)).toBeNull();
    expect(menuCropBox('{"x1":1,"y1":2}', 591, 1280)).toBeNull();
    expect(menuCropBox('{"x1":100,"y1":100,"x2":200,"y2":900}', 591, 1280)).toBeNull(); // too narrow
    expect(menuCropBox('{"x1":0,"y1":0,"x2":1000,"y2":1000}', 591, 1280)).toBeNull(); // whole photo
  });

  it('finds the card on a small copy, then reads only the card at full size', async () => {
    const calls: Array<{ prompt: string; side: number }> = [];
    const fetcher = (async (_u: string, init: RequestInit) => {
      calls.push(await sentSide(init));
      return sse(calls.length === 1 ? '{"x1":200,"y1":200,"x2":500,"y2":600}' : rowsJson);
    }) as unknown as typeof fetch;
    const out = await readMenuRowsWithIrish(endpoint, await photo(), { fetcher });
    expect(out).toEqual({ text: rowsJson, cropped: true });
    expect(calls).toHaveLength(2);
    expect(calls[0].prompt).toMatch(/0-1000 coordinates/);
    expect(calls[0].side).toBe(LOCAL_VISION_LOCATE_SIDE);
    expect(calls[1].prompt).toMatch(/salon service menus/);
    expect(calls[1].side).toBe(LOCAL_VISION_MAX_SIDE);
  });

  it('reads the whole photo when finding the card fails', async () => {
    let n = 0;
    const fetcher = (async () => {
      n += 1;
      return n === 1 ? new Response('busy', { status: 503 }) : sse(rowsJson);
    }) as unknown as typeof fetch;
    await expect(readMenuRowsWithIrish(endpoint, await photo(), { fetcher })).resolves.toEqual({
      text: rowsJson,
      cropped: false,
    });
    expect(n).toBe(2);
  });

  it('skips the first step when LOCAL_VISION_MENU_CROP=false', async () => {
    const before = process.env.LOCAL_VISION_MENU_CROP;
    process.env.LOCAL_VISION_MENU_CROP = 'false';
    try {
      let n = 0;
      const fetcher = (async () => {
        n += 1;
        return sse(rowsJson);
      }) as unknown as typeof fetch;
      await expect(readMenuRowsWithIrish(endpoint, await photo(), { fetcher })).resolves.toEqual({
        text: rowsJson,
        cropped: false,
      });
      expect(n).toBe(1);
    } finally {
      if (before === undefined) delete process.env.LOCAL_VISION_MENU_CROP;
      else process.env.LOCAL_VISION_MENU_CROP = before;
    }
  });
});
