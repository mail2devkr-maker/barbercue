import { LocalModelProvider, localModelEndpoint } from './local-model-provider';
import { ModelRouter } from './model-router';

const TOKEN = 'x'.repeat(40);
const request = {
  feature: 'ad_copy',
  tier: 'FAST' as const,
  system: 'sys',
  user: '{"service":"Haircut"}',
  schema: { type: 'object' },
  maxTokens: 500,
  actorUserId: 'u1',
};

describe('localModelEndpoint', () => {
  it('needs a URL', () => {
    expect(localModelEndpoint({})).toEqual({ error: 'GROWTH_AI_LOCAL_MODEL_URL is not set.' });
  });

  it('allows a private/loopback URL without a token', () => {
    expect(localModelEndpoint({ GROWTH_AI_LOCAL_MODEL_URL: 'http://127.0.0.1:8088/' })).toEqual({
      url: 'http://127.0.0.1:8088',
      token: null,
    });
  });

  it('requires https and a long token for a public tunnel URL', () => {
    expect(localModelEndpoint({ GROWTH_AI_LOCAL_MODEL_URL: 'http://irish.example.com' })).toHaveProperty('error');
    expect(localModelEndpoint({ GROWTH_AI_LOCAL_MODEL_URL: 'https://irish.example.com' })).toHaveProperty('error');
    expect(
      localModelEndpoint({ GROWTH_AI_LOCAL_MODEL_URL: 'https://irish.example.com', GROWTH_AI_LOCAL_MODEL_TOKEN: 'short' }),
    ).toHaveProperty('error');
    expect(
      localModelEndpoint({ GROWTH_AI_LOCAL_MODEL_URL: 'https://irish.example.com', GROWTH_AI_LOCAL_MODEL_TOKEN: TOKEN }),
    ).toEqual({ url: 'https://irish.example.com', token: TOKEN });
  });

  it('refuses credentials, queries and fragments in the URL', () => {
    for (const url of ['https://a:b@irish.example.com', 'https://irish.example.com/?k=1', 'https://irish.example.com/#x']) {
      expect(localModelEndpoint({ GROWTH_AI_LOCAL_MODEL_URL: url, GROWTH_AI_LOCAL_MODEL_TOKEN: TOKEN })).toHaveProperty('error');
    }
  });
});

describe('LocalModelProvider', () => {
  const ok = (content: string) =>
    jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ choices: [{ message: { content } }], usage: { prompt_tokens: 120, completion_tokens: 80 } }),
    });

  it('posts an OpenAI-style request with the schema and bearer token, and reads usage', async () => {
    const fetcher = ok('{"headlines":[]}');
    const p = new LocalModelProvider({ url: 'https://irish.example.com', token: TOKEN }, fetcher as never, 1000);
    const out = await p.complete('qwen3-8b', request);
    expect(out).toEqual({ text: '{"headlines":[]}', inputTokens: 120, outputTokens: 80, refused: false });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://irish.example.com/v1/chat/completions');
    expect(init.redirect).toBe('error');
    expect(init.headers.authorization).toBe(`Bearer ${TOKEN}`);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      model: 'qwen3-8b',
      max_tokens: 500,
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: '{"service":"Haircut"}' },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'ad_copy', schema: { type: 'object' }, strict: true } },
    });
  });

  it('sends no authorization header without a token', async () => {
    const fetcher = ok('{}');
    await new LocalModelProvider({ url: 'http://127.0.0.1:8088', token: null }, fetcher as never, 1000).complete('m', request);
    expect(fetcher.mock.calls[0][1].headers.authorization).toBeUndefined();
  });

  it('fails on HTTP errors and empty answers', async () => {
    const bad = jest.fn().mockResolvedValue({ ok: false, status: 401, json: () => Promise.resolve({}) });
    await expect(new LocalModelProvider({ url: 'http://127.0.0.1:1', token: null }, bad as never, 1000).complete('m', request)).rejects.toThrow('HTTP 401');
    await expect(new LocalModelProvider({ url: 'http://127.0.0.1:1', token: null }, ok('') as never, 1000).complete('m', request)).rejects.toThrow('no text');
  });

  it('times out instead of hanging when the laptop is slow or off', async () => {
    const hang = jest.fn((_u: string, init: { signal: AbortSignal }) =>
      new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))),
    );
    await expect(new LocalModelProvider({ url: 'http://127.0.0.1:1', token: null }, hang as never, 20).complete('m', request)).rejects.toThrow('timed out after 20 ms');
  });
});

describe('ModelRouter with GROWTH_AI_LLM_PROVIDER=local', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const base = {
    GROWTH_AI_ENABLED: 'true',
    GROWTH_AI_LLM_ENABLED: 'true',
    GROWTH_AI_LLM_PROVIDER: 'local',
    GROWTH_AI_FAST_MODEL: 'qwen3-8b',
    GROWTH_AI_FAST_INPUT_USD_PER_MTOK: '0',
    GROWTH_AI_FAST_OUTPUT_USD_PER_MTOK: '0',
  };

  it('reports a misconfigured tunnel and falls back to templates', () => {
    Object.assign(process.env, base, { GROWTH_AI_LOCAL_MODEL_URL: 'https://irish.example.com' });
    delete process.env.GROWTH_AI_LOCAL_MODEL_TOKEN;
    const status = new ModelRouter({} as never).status();
    expect(status.configured).toBe(false);
    expect(status.note).toContain('GROWTH_AI_LOCAL_MODEL_TOKEN');
    expect(status.note).toContain('Ad copy uses templates.');
  });

  it('is configured with a valid tunnel URL and token (free: prices 0)', () => {
    Object.assign(process.env, base, { GROWTH_AI_LOCAL_MODEL_URL: 'https://irish.example.com', GROWTH_AI_LOCAL_MODEL_TOKEN: TOKEN });
    expect(new ModelRouter({} as never).status()).toMatchObject({ configured: true, provider: 'local', models: ['qwen3-8b'] });
  });
});
