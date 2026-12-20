import {
  FallbackMenuExtractor,
  GeminiMenuExtractor,
  MenuExtractorFailedError,
  MenuExtractorProviderUnavailableError,
  MenuExtractorUnavailableError,
  UnconfiguredMenuExtractor,
  menuExtractorFromEnv,
  parseExtractorJson,
  type ExtractedMenuItem,
  type MenuExtractor,
} from './menu-extractor';

describe('Gemini -> IRISH menu fallback (owner decision 10 Dec 2026)', () => {
  const row: ExtractedMenuItem = {
    name: 'Hair Cut',
    category: null,
    gender: null,
    price: 100,
    priceType: 'FIXED',
    durationMinutes: null,
    description: null,
    confidence: null,
    uncertainFields: [],
  };
  const fake = (provider: string, impl: () => Promise<ExtractedMenuItem[]>): MenuExtractor => ({
    provider,
    isConfigured: true,
    extract: impl,
  });

  it('reads with IRISH when Gemini has no credit, and reports IRISH as the provider', async () => {
    const irish = jest.fn(() => Promise.resolve([row]));
    const ex = new FallbackMenuExtractor(
      fake('gemini', () => Promise.reject(new MenuExtractorProviderUnavailableError('no credit'))),
      fake('irish-vision', irish),
    );
    await expect(ex.extract(Buffer.from('x'), 'image/jpeg')).resolves.toEqual([row]);
    expect(irish).toHaveBeenCalledTimes(1);
    expect(ex.provider).toBe('irish-vision');
  });

  it('does not call IRISH for an ordinary Gemini failure, and uses Gemini again when it answers', async () => {
    const irish = jest.fn(() => Promise.resolve([row]));
    let fail = true;
    const ex = new FallbackMenuExtractor(
      fake('gemini', () => (fail ? Promise.reject(new MenuExtractorFailedError('bad output')) : Promise.resolve([row]))),
      fake('irish-vision', irish),
    );
    await expect(ex.extract(Buffer.from('x'), 'image/jpeg')).rejects.toBeInstanceOf(MenuExtractorFailedError);
    expect(irish).not.toHaveBeenCalled();
    fail = false;
    await ex.extract(Buffer.from('x'), 'image/jpeg');
    expect(ex.provider).toBe('gemini');
  });

  it('wires the fallback only when both Gemini and IRISH are configured', () => {
    const base = { ONBOARDING_MENU_EXTRACTION_ENABLED: 'true', GEMINI_API_KEY: 'synthetic-not-a-key' };
    expect(menuExtractorFromEnv(base)).toBeInstanceOf(GeminiMenuExtractor);
    const both = { ...base, LOCAL_VISION_MODEL_URL: 'http://127.0.0.1:8091' };
    expect(menuExtractorFromEnv(both)).toBeInstanceOf(FallbackMenuExtractor);
    expect(menuExtractorFromEnv({ ...both, GEMINI_IRISH_FALLBACK: 'false' })).toBeInstanceOf(GeminiMenuExtractor);
  });
});

describe('menu extraction adapter', () => {
  const original = process.env.GEMINI_API_KEY;
  afterEach(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = original;
  });

  it('stays unconfigured when a Gemini key exists but the feature switch is off', () => {
    process.env.GEMINI_API_KEY = 'synthetic-not-a-key';
    delete process.env.ONBOARDING_MENU_EXTRACTION_ENABLED;
    expect(menuExtractorFromEnv()).toBeInstanceOf(UnconfiguredMenuExtractor);
  });

  it('is unconfigured without GEMINI_API_KEY and never fabricates rows', async () => {
    delete process.env.GEMINI_API_KEY;
    const extractor = menuExtractorFromEnv();
    expect(extractor).toBeInstanceOf(UnconfiguredMenuExtractor);
    expect(extractor.isConfigured).toBe(false);
    await expect(
      extractor.extract(Buffer.from(''), 'image/jpeg'),
    ).rejects.toBeInstanceOf(MenuExtractorUnavailableError);
  });

  it('keeps missing prices and durations null and flags uncertain prices', () => {
    const rows = parseExtractorJson(
      JSON.stringify({
        services: [
          {
            name: "Men's Haircut",
            price: 150,
            gender: 'MEN',
            confidence: 0.95,
            uncertainFields: [],
          },
          {
            name: 'Facial',
            price: 800,
            priceType: 'STARTS_FROM',
            durationMinutes: 45,
          },
          { name: 'Hair Spa', price: null },
          { name: '', price: 10 },
          { name: 'Bogus', price: -5, durationMinutes: 9999, gender: 'robot' },
        ],
      }),
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      name: "Men's Haircut",
      price: 150,
      gender: 'MEN',
      durationMinutes: null,
    });
    expect(rows[1]).toMatchObject({
      priceType: 'STARTS_FROM',
      durationMinutes: 45,
    });
    expect(rows[2]).toMatchObject({
      price: null,
      uncertainFields: ['basePrice'],
    });
    expect(rows[3]).toMatchObject({
      price: null,
      durationMinutes: null,
      gender: null,
    });
  });

  it('rejects output without a services array', () => {
    expect(() => parseExtractorJson('{"items":[]}')).toThrow(
      MenuExtractorFailedError,
    );
    expect(() => parseExtractorJson('not json')).toThrow();
  });
});

describe('menu extraction with IRISH first', () => {
  const env = {
    ONBOARDING_MENU_EXTRACTION_ENABLED: 'true',
    ONBOARDING_MENU_EXTRACTION_PROVIDER: 'local',
    LOCAL_VISION_MODEL_URL: 'http://127.0.0.1:8091',
  };
  it('keeps Gemini as the backup only when a key exists and the fallback is on', () => {
    expect(menuExtractorFromEnv(env).provider).toBe('irish-vision');
    expect(menuExtractorFromEnv(env)).not.toBeInstanceOf(FallbackMenuExtractor);
    const withKey = { ...env, GEMINI_API_KEY: 'synthetic-not-a-key' };
    expect(menuExtractorFromEnv(withKey)).toBeInstanceOf(FallbackMenuExtractor);
    expect(menuExtractorFromEnv(withKey).provider).toBe('irish-vision');
    expect(menuExtractorFromEnv({ ...withKey, GEMINI_IRISH_FALLBACK: 'false' })).not.toBeInstanceOf(
      FallbackMenuExtractor,
    );
  });
});
