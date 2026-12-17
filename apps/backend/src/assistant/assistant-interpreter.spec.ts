import { AssistantActionId } from '@barbercue/shared';
import {
  GEMINI_OPENAI_CHAT_URL,
  LocalModelInterpreter,
  RuleInterpreter,
  interpreterFromEnv,
  isPrivateModelUrl,
} from './assistant-interpreter';
import { ConfirmationLedger, fingerprint } from './assistant-confirmation';

const reply = (content: string, ok = true) =>
  jest
    .fn()
    .mockResolvedValue({
      ok,
      status: ok ? 200 : 500,
      json: async () => ({ choices: [{ message: { content } }] }),
    });

describe('assistant interpreter selection', () => {
  it('uses the deterministic rules unless a private local model is configured', () => {
    expect(interpreterFromEnv({}).name).toBe('rules');
    expect(interpreterFromEnv({ ASSISTANT_INTERPRETER: 'local' }).name).toBe(
      'rules',
    );
    expect(
      interpreterFromEnv({
        ASSISTANT_INTERPRETER: 'local',
        ASSISTANT_LOCAL_MODEL_URL: 'https://generativelanguage.googleapis.com',
      }).name,
    ).toBe('rules');
    expect(
      interpreterFromEnv({
        ASSISTANT_INTERPRETER: 'local',
        ASSISTANT_LOCAL_MODEL_URL: 'http://127.0.0.1:11434',
      }).name,
    ).toBe('local');
  });

  it.each([
    ['http://localhost:11434', true],
    ['http://10.0.0.5:8080', true],
    ['http://ollama.railway.internal:11434', true],
    ['https://api.openai.com', false],
    ['https://generativelanguage.googleapis.com', false],
    ['http://user:pass@127.0.0.1', false],
    ['file:///etc/passwd', false],
  ])('model URL %s private=%s', (url, ok) => {
    expect(isPrivateModelUrl(url)).toBe(ok);
  });

  it('accepts a valid local-model intent for natural Hinglish', async () => {
    const fetcher = reply(
      '{"action":"services.setPrice","to":150,"from":200,"percent":null,"delta":null,"direction":null}',
    );
    const i = new LocalModelInterpreter(
      'http://127.0.0.1:11434',
      'm',
      new RuleInterpreter(),
      fetcher as never,
    );
    expect(
      await i.interpret(
        'bhai haircut ka rate thoda kam karke 150 kar de, abhi 200 hai',
      ),
    ).toMatchObject({
      action: AssistantActionId.SERVICE_SET_PRICE,
      to: 150,
      from: 200,
    });
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.temperature).toBe(0);
    expect(body.messages[1].content).toContain('haircut');
  });

  it('drops anything outside the allowlist and falls back to the rules', async () => {
    const injected = reply(
      '{"action":"admin.grantRole","role":"PLATFORM_ADMIN","salonId":"other"}',
    );
    const i = new LocalModelInterpreter(
      'http://127.0.0.1:11434',
      'm',
      new RuleInterpreter(),
      injected as never,
    );
    expect(await i.interpret('staff dikhao')).toEqual({
      action: AssistantActionId.STAFF_LIST,
    });

    const extraKeys = reply(
      '{"action":"staff.list","salonId":"someone-else","userId":"x"}',
    );
    const j = new LocalModelInterpreter(
      'http://127.0.0.1:11434',
      'm',
      new RuleInterpreter(),
      extraKeys as never,
    );
    expect(await j.interpret('staff')).toEqual({
      action: AssistantActionId.STAFF_LIST,
    });
  });

  it('falls back to the rules when the model is down, slow or talks prose', async () => {
    const down = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const prose = reply('Sure! I will show the queue.');
    const err = reply('{}', false);
    for (const f of [down, prose, err]) {
      const i = new LocalModelInterpreter(
        'http://127.0.0.1:11434',
        'm',
        new RuleInterpreter(),
        f as never,
      );
      expect(await i.interpret('aaj ki queue dikhao')).toEqual({
        action: AssistantActionId.QUEUE_STATUS,
      });
    }
  });

  it('refuses to construct against a public host', () => {
    expect(
      () => new LocalModelInterpreter('https://api.openai.com', 'm'),
    ).toThrow(/private/);
  });
});

describe('assistant model providers (gemini now, irish later)', () => {
  const token = 'x'.repeat(40);
  it('selects gemini only with a key, and irish only with a valid IRISH endpoint', () => {
    expect(interpreterFromEnv({ ASSISTANT_INTERPRETER: 'gemini' }).name).toBe('rules');
    expect(
      interpreterFromEnv({ ASSISTANT_INTERPRETER: 'gemini', GEMINI_API_KEY: 'k' }).name,
    ).toBe('gemini');
    expect(interpreterFromEnv({ ASSISTANT_INTERPRETER: 'irish' }).name).toBe('rules');
    expect(
      interpreterFromEnv({
        ASSISTANT_INTERPRETER: 'irish',
        LOCAL_VISION_MODEL_URL: 'https://irish.example.com',
      }).name,
    ).toBe('rules');
    expect(
      interpreterFromEnv({
        ASSISTANT_INTERPRETER: 'irish',
        LOCAL_VISION_MODEL_URL: 'https://irish.example.com',
        LOCAL_VISION_MODEL_TOKEN: token,
      }).name,
    ).toBe('irish');
  });

  it.each([
    ['gemini', GEMINI_OPENAI_CHAT_URL, 'gem-key'],
    ['irish', 'https://irish.example.com/v1/chat/completions', token],
  ] as const)(
    '%s sends the same prompt with a bearer token and is validated like local',
    async (provider, chatUrl, bearer) => {
      const fetcher = reply('{"action":"insights.today","topic":"revenue"}');
      const i = new LocalModelInterpreter('', 'm', undefined, fetcher as never, 4000, {
        provider,
        chatUrl,
        token: bearer,
      });
      expect(i.name).toBe(provider);
      await expect(i.interpret('aaj kitna kamaya')).resolves.toMatchObject({
        action: AssistantActionId.TODAY_INSIGHTS,
      });
      const [url, init] = fetcher.mock.calls[0];
      expect(url).toBe(chatUrl);
      expect(init.headers.Authorization).toBe(`Bearer ${bearer}`);
      expect(init.redirect).toBe('error');
      const body = JSON.parse(init.body);
      expect(body.messages[1]).toEqual({ role: 'user', content: 'aaj kitna kamaya' });
    },
  );

  it('falls back to the rules when the cloud model fails', async () => {
    const fetcher = jest.fn().mockRejectedValue(new Error('down'));
    const i = new LocalModelInterpreter('', 'm', undefined, fetcher as never, 4000, {
      provider: 'gemini',
      chatUrl: GEMINI_OPENAI_CHAT_URL,
      token: 'k',
    });
    const rules = await new RuleInterpreter().interpret('show staff');
    await expect(i.interpret('show staff')).resolves.toEqual(rules);
  });

  it('never lets a customer-surface reply manage a shop', async () => {
    const fetcher = reply('{"action":"services.archive"}');
    const i = new LocalModelInterpreter('', 'm', undefined, fetcher as never, 4000, {
      provider: 'gemini',
      chatUrl: GEMINI_OPENAI_CHAT_URL,
      token: 'k',
    });
    const out = await i.interpret('delete all services', 'customer');
    expect(out?.action).not.toBe(AssistantActionId.SERVICE_ARCHIVE);
  });
});

describe('Groq as the last resort (Gemini, then IRISH, then Groq, then rules)', () => {
  const env = {
    ASSISTANT_INTERPRETER: 'gemini',
    GEMINI_API_KEY: 'gem-key',
    LOCAL_VISION_MODEL_URL: 'https://irish.example.com',
    LOCAL_VISION_MODEL_TOKEN: 'x'.repeat(40),
    GROQ_API_KEY: 'gsk_test',
  };
  const ok = (content: string) => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] }),
  });
  afterEach(() => jest.restoreAllMocks());

  it('asks Groq only after Gemini and IRISH both fail, with room for its reasoning', async () => {
    const calls: string[] = [];
    let groqBody: Record<string, unknown> = {};
    jest.spyOn(global, 'fetch').mockImplementation(((url: string, init: { body: string }) => {
      calls.push(String(url));
      if (String(url).includes('groq.com')) {
        groqBody = JSON.parse(init.body);
        return Promise.resolve(ok('{"action":"insights.today","topic":"revenue"}'));
      }
      return Promise.reject(new Error('down'));
    }) as never);
    const out = await interpreterFromEnv(env).interpret('aaj kitni kamai hui');
    expect(out).toMatchObject({ action: AssistantActionId.TODAY_INSIGHTS });
    expect(calls.map((u) => new URL(u).hostname)).toEqual([
      'generativelanguage.googleapis.com',
      'irish.example.com',
      'api.groq.com',
    ]);
    expect(groqBody).toMatchObject({ model: 'openai/gpt-oss-120b', max_tokens: 500, reasoning_effort: 'low' });
  });

  it('never calls Groq while Gemini answers', async () => {
    const spy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(ok('{"action":"staff.list"}') as never);
    await interpreterFromEnv(env).interpret('staff dikhao');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('is skipped without a key or with GROQ_LAST_RESORT=false, and the rules still answer', async () => {
    for (const e of [{ ...env, GROQ_API_KEY: '' }, { ...env, GROQ_LAST_RESORT: 'false' }]) {
      const calls: string[] = [];
      jest.spyOn(global, 'fetch').mockImplementation(((url: string) => {
        calls.push(String(url));
        return Promise.reject(new Error('down'));
      }) as never);
      const out = await interpreterFromEnv(e).interpret('show staff');
      expect(calls.some((u) => u.includes('groq.com'))).toBe(false);
      expect(out).toEqual(await new RuleInterpreter().interpret('show staff'));
      jest.restoreAllMocks();
    }
  });
});

describe('assistant confirmation ledger', () => {
  const original = process.env.JWT_ACCESS_SECRET;
  beforeAll(() => {
    process.env.JWT_ACCESS_SECRET = 'synthetic-test-secret-0123456789abcdef';
  });
  afterAll(() => {
    process.env.JWT_ACCESS_SECRET = original;
  });
  const base = {
    userId: 'u1',
    salonId: 's1',
    actionId: 'services.setPrice',
    payload: { price: 150 },
    beforeFingerprint: fingerprint({ price: 200 }),
  };

  it('opens once for the same user, then refuses replays', () => {
    const ledger = new ConfirmationLedger();
    const { token } = ledger.seal(base);
    expect(ledger.open(token, 'u2')).toBe('WRONG_USER');
    expect(ledger.open(token, 'u1')).toMatchObject({
      salonId: 's1',
      payload: { price: 150 },
    });
    expect(ledger.open(token, 'u1')).toBe('USED');
  });

  it('refuses tampered and expired tokens', () => {
    let now = 1_000_000;
    const ledger = new ConfirmationLedger(() => now);
    const { token } = ledger.seal(base);
    const [body, sig] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(body, 'base64url').toString()),
        salonId: 's2',
      }),
    ).toString('base64url');
    expect(ledger.open(`${forged}.${sig}`, 'u1')).toBe('INVALID');
    now += 121_000;
    expect(ledger.open(token, 'u1')).toBe('EXPIRED');
  });
});
