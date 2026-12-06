import { isPrivateModelUrl } from '../assistant/assistant-interpreter';
import type { ModelProvider, StructuredRequest } from './model-router';

/**
 * Growth AI on a self-hosted model (owner request, 6 Dec): IRISH's llama.cpp server on the owner's
 * laptop, reached through a tunnel, so ad-copy drafts cost nothing. Off unless configured:
 *
 *   GROWTH_AI_LLM_PROVIDER=local
 *   GROWTH_AI_LOCAL_MODEL_URL     base URL of an OpenAI-compatible server (llama.cpp, Ollama, vLLM)
 *   GROWTH_AI_LOCAL_MODEL_TOKEN   bearer token; the server checks it (llama-server --api-key)
 *   GROWTH_AI_LOCAL_TIMEOUT_MS    per call (default 60000; a laptop CPU is slow)
 *   GROWTH_AI_FAST_MODEL + prices as for any provider (prices may be 0 for a local model)
 *
 * Safety: a private/loopback/*.railway.internal URL may run without a token. Any other host must be
 * https, carry no credentials in the URL, and needs a token of at least 32 characters — so a public
 * tunnel is never an open model endpoint. Redirects are refused (the token is never re-sent
 * elsewhere). Only the ad-copy inputs (service, city, shop count, keywords) are sent; no personal
 * data. If the laptop is off, the call fails and the existing template fallback is used.
 */
export const LOCAL_TOKEN_MIN_LENGTH = 32;

export type LocalEndpoint = { url: string; token: string | null } | { error: string };

export function localModelEndpoint(env: NodeJS.ProcessEnv = process.env): LocalEndpoint {
  const raw = env.GROWTH_AI_LOCAL_MODEL_URL?.trim();
  const token = env.GROWTH_AI_LOCAL_MODEL_TOKEN?.trim() || null;
  if (!raw) return { error: 'GROWTH_AI_LOCAL_MODEL_URL is not set.' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { error: 'GROWTH_AI_LOCAL_MODEL_URL is not a valid URL.' };
  }
  if (url.username || url.password)
    return { error: 'GROWTH_AI_LOCAL_MODEL_URL must not contain credentials.' };
  if (url.search || url.hash)
    return { error: 'GROWTH_AI_LOCAL_MODEL_URL must not have a query or fragment.' };
  const base = url.toString().replace(/\/+$/, '');
  if (isPrivateModelUrl(raw)) return { url: base, token };
  if (url.protocol !== 'https:')
    return { error: 'A public GROWTH_AI_LOCAL_MODEL_URL must use https.' };
  if (!token || token.length < LOCAL_TOKEN_MIN_LENGTH)
    return {
      error: `A public GROWTH_AI_LOCAL_MODEL_URL needs GROWTH_AI_LOCAL_MODEL_TOKEN (at least ${LOCAL_TOKEN_MIN_LENGTH} characters).`,
    };
  return { url: base, token };
}

interface ChatCompletion {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export class LocalModelProvider implements ModelProvider {
  readonly name = 'local';

  constructor(
    private readonly endpoint: { url: string; token: string | null },
    private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs = Number(process.env.GROWTH_AI_LOCAL_TIMEOUT_MS) || 60_000,
  ) {}

  async complete(model: string, req: StructuredRequest) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetcher(`${this.endpoint.url}/v1/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          ...(this.endpoint.token ? { authorization: `Bearer ${this.endpoint.token}` } : {}),
        },
        body: JSON.stringify({
          model,
          max_tokens: req.maxTokens,
          temperature: req.tier === 'FAST' ? 0.4 : 0.6,
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.user },
          ],
          // llama.cpp / vLLM constrain decoding to this schema, so even a small model returns valid JSON.
          response_format: {
            type: 'json_schema',
            json_schema: { name: req.feature, schema: req.schema, strict: true },
          },
        }),
      });
      if (!res.ok) throw new Error(`Local model HTTP ${res.status}`);
      const body = (await res.json()) as ChatCompletion;
      const text = body.choices?.[0]?.message?.content ?? '';
      if (!text) throw new Error('Local model returned no text');
      return {
        text,
        inputTokens: Math.max(0, Math.round(body.usage?.prompt_tokens ?? 0)),
        outputTokens: Math.max(0, Math.round(body.usage?.completion_tokens ?? 0)),
        refused: false,
      };
    } catch (e) {
      if (controller.signal.aborted) throw new Error(`Local model timed out after ${this.timeoutMs} ms`);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}
