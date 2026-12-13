/**
 * Owner decision (10 Dec 2026): when Gemini cannot serve a request because the prepaid credit is
 * used up or a quota/rate limit is hit, the same work goes to IRISH (FastQue's self-hosted model,
 * LOCAL_VISION_MODEL_URL) automatically, and back to Gemini as soon as Gemini answers again.
 *
 * On by default whenever both Gemini and IRISH are configured. GEMINI_IRISH_FALLBACK=false turns
 * it off. Only features IRISH can actually do use it (menu reading, Assistant); photo editing for
 * the Style Advisor has no IRISH equivalent.
 */
export function geminiIrishFallbackEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.GEMINI_IRISH_FALLBACK?.trim().toLowerCase() !== 'false';
}

/** True for "Gemini cannot serve this right now" (credit, quota, rate limit, overload), as opposed
 * to a bad request or unreadable output. */
export function isGeminiUnavailableError(err: unknown): boolean {
  const e = err as { status?: unknown; code?: unknown; message?: unknown } | null;
  const status = Number(e?.status ?? e?.code);
  if ([402, 429, 503].includes(status)) return true;
  const message = typeof e?.message === 'string' ? e.message : String(err ?? '');
  return (
    /"code"\s*:\s*(402|429|503)\b/.test(message) ||
    /RESOURCE_EXHAUSTED|credits are depleted|quota|rate limit|UNAVAILABLE|overloaded/i.test(message)
  );
}
