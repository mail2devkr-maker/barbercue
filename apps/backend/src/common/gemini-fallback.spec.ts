import { geminiIrishFallbackEnabled, isGeminiUnavailableError } from './gemini-fallback';

describe('Gemini -> IRISH fallback rules (owner decision 10 Dec 2026)', () => {
  it('treats used-up credit, quota, rate limit and overload as "Gemini unavailable"', () => {
    expect(
      isGeminiUnavailableError(
        new Error('{"error":{"code":402,"message":"Your prepayment credits are depleted.","status":"RESOURCE_EXHAUSTED"}}'),
      ),
    ).toBe(true);
    expect(isGeminiUnavailableError({ status: 429, message: 'Too many requests' })).toBe(true);
    expect(isGeminiUnavailableError({ code: 503 })).toBe(true);
    expect(isGeminiUnavailableError(new Error('quota exceeded for model'))).toBe(true);
  });

  it('does not fall back on ordinary request errors', () => {
    expect(isGeminiUnavailableError(new Error('{"error":{"code":400,"message":"Invalid image"}}'))).toBe(false);
    expect(isGeminiUnavailableError({ status: 404, message: 'model not found' })).toBe(false);
  });

  it('is on unless GEMINI_IRISH_FALLBACK=false', () => {
    expect(geminiIrishFallbackEnabled({})).toBe(true);
    expect(geminiIrishFallbackEnabled({ GEMINI_IRISH_FALLBACK: 'FALSE' })).toBe(false);
  });
});
