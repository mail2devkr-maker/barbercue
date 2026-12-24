import { AssistantActionId } from '@barbercue/shared';
import {
  GEMINI_OPENAI_CHAT_URL,
  LocalModelInterpreter,
  RaceInterpreter,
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

  it('treats a field the model left out as null, and invents nothing required', async () => {
    const ask = (content: string) =>
      new LocalModelInterpreter(
        'http://127.0.0.1:11434',
        'm',
        new RuleInterpreter(),
        reply(content) as never,
      );
    expect(
      await ask('{"action":"salons.search","city":"Nagpur"}').interpret(
        'find a salon in Nagpur',
        'customer',
      ),
    ).toEqual({
      action: AssistantActionId.SALON_SEARCH,
      serviceQuery: null,
      city: 'Nagpur',
    });
    expect(
      await ask('{"action":"insights.today"}').interpret('qqq zzz'),
    ).toBeNull();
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

describe('racing the assistant models', () => {
  const answer = (action: AssistantActionId | null, ms: number) => ({
    name: 'irish' as const,
    interpret: () =>
      new Promise<{ action: typeof AssistantActionId.STAFF_LIST } | null>((resolve, reject) =>
        setTimeout(
          () => (action ? resolve({ action: action as typeof AssistantActionId.STAFF_LIST }) : reject(new Error('bad'))),
          ms,
        ),
      ),
  });

  it('takes the first usable answer, ignoring a faster failure', async () => {
    const race = new RaceInterpreter([
      answer(null, 1),
      answer(AssistantActionId.STAFF_LIST, 10),
      answer(AssistantActionId.STAFF_LIST, 200),
    ]);
    expect(await race.interpret('x')).toEqual({ action: AssistantActionId.STAFF_LIST });
  });

  it('uses the rules when no model answers', async () => {
    const race = new RaceInterpreter([answer(null, 1), answer(null, 2)]);
    expect(await race.interpret('aaj ki queue dikhao')).toEqual({
      action: AssistantActionId.QUEUE_STATUS,
    });
  });

  it('is built from whichever models are configured', () => {
    expect(interpreterFromEnv({ ASSISTANT_INTERPRETER: 'race' }).name).toBe('rules');
    expect(interpreterFromEnv({ ASSISTANT_INTERPRETER: 'race', GROQ_API_KEY: 'k' }).name).toBe('groq');
    expect(interpreterFromEnv({ ASSISTANT_INTERPRETER: 'race', GEMINI_API_KEY: 'k' }).name).toBe('race');
  });
});

describe('Groq first, the others only when it cannot answer', () => {
  const env = {
    ASSISTANT_INTERPRETER: 'race',
    GROQ_API_KEY: 'g',
    GEMINI_API_KEY: 'm',
    LOCAL_VISION_MODEL_URL: 'https://irish.example.test',
    LOCAL_VISION_MODEL_TOKEN: 'x'.repeat(40),
  };
  const says = (content: string) =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }));
  const fails = (status: number, headers: Record<string, string> = {}) =>
    new Response('{}', { status, headers });
  const staff = '{"action":"staff.list"}';
  let asked: string[];
  let answers: Record<string, () => Promise<Response>>;
  let spy: jest.SpyInstance;
  const ask = (i: { interpret: (t: string) => Promise<unknown> }, text: string) => {
    asked = [];
    return i.interpret(text);
  };

  beforeEach(() => {
    asked = [];
    answers = {
      groq: async () => says(staff),
      google: async () => fails(402),
      irish: async () => {
        throw new DOMException('timed out', 'TimeoutError');
      },
    };
    spy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const who = ['groq', 'google', 'irish'].find((n) => String(url).includes(n))!;
      asked.push(who);
      return answers[who]();
    });
  });
  afterEach(() => {
    spy.mockRestore();
    jest.useRealTimers();
  });

  it('asks nobody else when Groq answers', async () => {
    expect(await ask(interpreterFromEnv(env), 'staff')).toEqual({ action: AssistantActionId.STAFF_LIST });
    expect(asked).toEqual(['groq']);
  });

  it.each(['{"action":null}', '{"command":"sing a song"}', 'not json at all', '{"action":"shop.sell"}'])(
    'lets the rules decide at once, without waiting for the others, when Groq says %s',
    async (content) => {
      answers.groq = async () => says(content);
      expect(await ask(interpreterFromEnv(env), 'aaj ki queue dikhao')).toEqual({
        action: AssistantActionId.QUEUE_STATUS,
      });
      expect(asked).toEqual(['groq']);
    },
  );

  it('asks the others while the Groq limit is used up, then Groq again', async () => {
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['nextTick', 'queueMicrotask'] });
    const i = interpreterFromEnv(env);
    answers.groq = async () => fails(429, { 'retry-after': '30' });
    answers.google = async () => says(staff);
    expect(await ask(i, 'x')).toEqual({ action: AssistantActionId.STAFF_LIST });
    expect(asked).toEqual(['groq', 'google', 'irish']);
    answers.groq = async () => says(staff);
    await ask(i, 'x');
    expect(asked).toEqual(['google']); // Groq waits out its limit, IRISH just timed out.
    jest.setSystemTime(1_000_000 + 31_000);
    await ask(i, 'x');
    expect(asked).toEqual(['groq']);
  });

  it('answers from the rules without any wait once every model has failed', async () => {
    const i = interpreterFromEnv(env);
    answers.groq = async () => fails(429);
    const queue = { action: AssistantActionId.QUEUE_STATUS };
    expect(await ask(i, 'aaj ki queue dikhao')).toEqual(queue);
    expect(asked).toEqual(['groq', 'google', 'irish']);
    expect(await ask(i, 'aaj ki queue dikhao')).toEqual(queue);
    expect(asked).toEqual([]);
  });

  it('does not rest Groq after one slow reply', async () => {
    const i = interpreterFromEnv(env);
    answers.groq = async () => {
      throw new DOMException('timed out', 'TimeoutError');
    };
    await ask(i, 'aaj ki queue dikhao');
    answers.groq = async () => says(staff);
    await ask(i, 'staff');
    expect(asked).toEqual(['groq']);
  });
});
