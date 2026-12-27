import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { Injectable, Logger } from '@nestjs/common';
import { generateText, stepCountIs, tool, type LanguageModel } from 'ai';
import type { ZodTypeAny } from 'zod';
import { isPrivateModelUrl } from '../assistant/assistant-interpreter';
import { PrismaService } from '../prisma/prisma.service';
import { conciergeFlag } from './concierge-config.service';

/**
 * The only place the Concierge talks to a language model (Vercel AI SDK, Apache-2.0). Which company
 * and model serve a tier, and what they cost, is configuration, never code:
 *
 *   CONCIERGE_LLM_ENABLED=true               (with CONCIERGE_ENABLED)
 *   CONCIERGE_<FAST|VISION>_PROVIDER         anthropic | google | local
 *   CONCIERGE_<FAST|VISION>_MODEL            the provider's model id
 *   CONCIERGE_<FAST|VISION>_INPUT_USD_PER_MTOK / _OUTPUT_USD_PER_MTOK   (no price, no call)
 *   CONCIERGE_LLM_DAILY_BUDGET_USD           hard cap for all salons together (default 1)
 *   CONCIERGE_LOCAL_BASE_URL                 for `local`: an OpenAI-compatible server
 *
 * Without a model the Concierge still books, answers prices and hands over: the model only helps
 * with sentences the fixed rules do not understand, and with hairstyle photos.
 */
export type CgTier = 'FAST' | 'VISION';
export class ModelOffError extends Error {}

/** Input is parsed by the schema before `execute` runs; anything else is refused by the SDK. */
export type CgTools = Record<
  string,
  {
    description: string;
    inputSchema: ZodTypeAny;

    execute: (input: any) => Promise<unknown>;
  }
>;
// Plain signatures on purpose: the SDK's generic ones make the type checker run out of memory with zod 3.
const makeTool = tool as unknown as (t: CgTools[string]) => unknown;
const generate = generateText as unknown as (
  o: Record<string, unknown>,
) => Promise<{
  text: string;
  totalUsage: { inputTokens?: number; outputTokens?: number };
}>;

interface Tier {
  provider: string;
  modelId: string;
  inUsd: number;
  outUsd: number;
}
const num = (v?: string) =>
  v && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null;

export function tierOf(tier: CgTier): Tier | null {
  const env = (k: string) => process.env[`CONCIERGE_${tier}_${k}`]?.trim();
  const provider = env('PROVIDER') ?? '';
  const modelId = env('MODEL') ?? '';
  const inUsd = num(env('INPUT_USD_PER_MTOK'));
  const outUsd = num(env('OUTPUT_USD_PER_MTOK'));
  if (!['anthropic', 'google', 'local'].includes(provider)) return null;
  if (!/^[\w.\-:@/]{3,80}$/.test(modelId) || inUsd === null || outUsd === null)
    return null;
  return { provider, modelId, inUsd, outUsd };
}

@Injectable()
export class ConciergeLlmService {
  private readonly logger = new Logger(ConciergeLlmService.name);
  private fails = 0;
  private openUntil = 0;
  /** Tests put a scripted model here; production always builds one from configuration. */
  testModel: LanguageModel | null = null;

  constructor(private readonly prisma: PrismaService) {}

  available(tier: CgTier): boolean {
    return (
      conciergeFlag('CONCIERGE_LLM_ENABLED') &&
      !!tierOf(tier) &&
      Date.now() >= this.openUntil
    );
  }

  private model(t: Tier): LanguageModel {
    if (this.testModel) return this.testModel;
    if (t.provider === 'anthropic') return createAnthropic()(t.modelId);
    if (t.provider === 'google')
      return createGoogleGenerativeAI({
        apiKey:
          process.env.GEMINI_API_KEY ??
          process.env.GOOGLE_GENERATIVE_AI_API_KEY,
      })(t.modelId);
    const baseURL = process.env.CONCIERGE_LOCAL_BASE_URL;
    if (!baseURL || !isPrivateModelUrl(baseURL))
      throw new ModelOffError(
        'CONCIERGE_LOCAL_BASE_URL must be a private host',
      );
    return createOpenAICompatible({ name: 'local', baseURL })(t.modelId);
  }

  async run(req: {
    tier: CgTier;
    system: string;
    /** Untrusted customer data. Never placed in `system`. */
    user: string;
    image?: Buffer;
    tools?: CgTools;
    maxTokens: number;
    salonId: string | null;
    conversationId: string;
    channel: string;
  }): Promise<string> {
    const t = tierOf(req.tier);
    if (!t || !this.available(req.tier)) throw new ModelOffError('off');
    const cap = (num(process.env.CONCIERGE_LLM_DAILY_BUDGET_USD) ?? 1) * 1e6;
    const day = await this.prisma.cgUsage.aggregate({
      where: {
        kind: 'MODEL',
        createdAt: { gte: new Date(Date.now() - 86_400_000) },
      },
      _sum: { costMicroUsd: true },
    });
    if (Number(day._sum.costMicroUsd ?? 0) >= cap)
      throw new ModelOffError('daily budget used');

    let inputTokens = 0;
    let outputTokens = 0;
    let error: string | null = null;
    try {
      const r = await generate({
        model: this.model(t),
        system: req.system,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: req.user },
              ...(req.image
                ? [
                    {
                      type: 'image' as const,
                      image: req.image,
                      mediaType: 'image/jpeg',
                    },
                  ]
                : []),
            ],
          },
        ],
        ...(req.tools
          ? {
              tools: Object.fromEntries(
                Object.entries(req.tools).map(([k, t]) => [k, makeTool(t)]),
              ),
              stopWhen: stepCountIs(4),
            }
          : {}),
        maxOutputTokens: req.maxTokens,
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(20_000),
      });
      inputTokens = r.totalUsage.inputTokens ?? 0;
      outputTokens = r.totalUsage.outputTokens ?? 0;
      this.fails = 0;
      return r.text.trim();
    } catch (err) {
      error = err instanceof Error ? err.name : 'error';
      this.fails += 1;
      if (this.fails >= 4) {
        this.openUntil = Date.now() + 60_000;
        this.fails = 0;
      }
      // The status tells an empty account (402, 403, 429) from an outage. No customer text is logged.
      const status = (err as { statusCode?: number })?.statusCode;
      this.logger.warn(
        `Concierge model call failed: ${error}${status ? ` ${status}` : ''}`,
      );
      throw err;
    } finally {
      await this.prisma.cgUsage
        .create({
          data: {
            salonId: req.salonId,
            conversationId: req.conversationId,
            channel: req.channel,
            kind: 'MODEL',
            provider: t.provider,
            model: t.modelId,
            inputTokens,
            outputTokens,
            costMicroUsd: BigInt(
              Math.round(inputTokens * t.inUsd + outputTokens * t.outUsd),
            ),
            ok: !error,
            error,
          },
        })
        .catch(() => this.logger.warn('Could not record model usage'));
    }
  }
}
