import {
  LEAD_NEEDS,
  MKT_PERSONAS,
  MKT_PILLAR_KEYS,
  type LeadNeed,
  type MktCta,
  type MktEmotion,
  type MktFormat,
  type MktLanguage,
  type MktPersona,
  type MktPillar,
} from '@barbercue/shared';
import { MOMENTS, TELLINGS, said, type MomentSeed } from './moments';

/** Scoring and choosing ideas. Fixed arithmetic: an admin can see why an idea is on top. */
export interface IdeaDraft {
  title: string;
  concept: string;
  hook: string;
  persona: MktPersona;
  pillar: MktPillar;
  format: MktFormat;
  emotion: MktEmotion;
  need: LeadNeed | null;
  language: MktLanguage;
  city: string | null;
  cta: MktCta;
  series: string | null;
  experimental: boolean;
  /** Which building block it uses, so that the fixed scriptwriter can write it. */
  moment?: string;
}
export interface ScoreContext {
  /** How far each pillar is below (+) or above (-) its planned share, -1 to 1. */
  room: Record<MktPillar, number>;
  /** Problems the market or the sales agent mentions, 0 to 1. */
  demand: Partial<Record<LeadNeed, number>>;
  /** Learned from own results, -1 to 1 per "format:SKETCH", "persona:PARLOUR", "language:hi"... */
  learned: Record<string, number>;
  similarity: number;
}
export function scoreIdea(
  i: IdeaDraft,
  c: ScoreContext,
): { score: number; parts: Record<string, number> } {
  const p = MKT_PERSONAS[i.persona];
  const words = i.hook.split(/\s+/).length;
  const learned = [
    `format:${i.format}`,
    `persona:${i.persona}`,
    `language:${i.language}`,
    `pillar:${i.pillar}`,
    `emotion:${i.emotion}`,
  ].reduce((n, k) => n + (c.learned[k] ?? 0), 0);
  const parts = {
    hook:
      (words <= 9 ? 14 : words <= 14 ? 9 : 4) +
      (/[?!]|["“]|\d/.test(i.hook) || i.hook.split(/[.।]/).length > 2 ? 6 : 3),
    audience:
      ((p.pains as readonly string[]).includes(i.need ?? '')
        ? 14
        : i.need
          ? 8
          : 10) +
      ((p.formats as readonly string[]).includes(i.format) ? 4 : 2) +
      (i.language === p.language ? 2 : 0),
    originality: Math.round(20 * (1 - Math.min(1, c.similarity / 0.8))),
    demand: i.need ? Math.round(15 * (c.demand[i.need] ?? 0.3)) : 5,
    mix: Math.round(10 + 10 * Math.max(-1, Math.min(1, c.room[i.pillar] ?? 0))),
    results: Math.round(Math.max(-5, Math.min(5, learned * 3))) + 5,
  };
  return {
    score: Math.max(
      0,
      Math.min(
        100,
        Object.values(parts).reduce((a, b) => a + b, 0),
      ),
    ),
    parts,
  };
}
/** Where the calendar has room: planned share against what was made lately. */
export function pillarRoom(
  mix: Record<MktPillar, number>,
  made: Partial<Record<MktPillar, number>>,
): Record<MktPillar, number> {
  const all = Object.values(made).reduce((a, b) => a + (b ?? 0), 0);
  return Object.fromEntries(
    MKT_PILLAR_KEYS.map((k) => {
      const want = mix[k] / 100;
      if (!want) return [k, -1];
      return [
        k,
        all < 5
          ? 0
          : Math.max(-1, Math.min(1, (want - (made[k] ?? 0) / all) / want)),
      ];
    }),
  ) as Record<MktPillar, number>;
}

/** Repeatable "random": the same day and settings give the same ideas, which makes them testable. */
export function dice(seed: string) {
  let a = 2166136261;
  for (const ch of seed) a = Math.imul(a ^ ch.codePointAt(0)!, 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export interface RuleWish {
  count: number;
  persona?: MktPersona;
  pillar?: MktPillar;
  language?: MktLanguage;
  city?: string | null;
  languages: readonly MktLanguage[];
  experimentShare: number;
  seed: string;
  used?: ReadonlySet<string>;
  pillars?: ReadonlySet<MktPillar>;
}
/** Ideas without a language model: a real moment, a way to tell it, a persona, a language. */
export function ruleIdeas(w: RuleWish): IdeaDraft[] {
  const roll = dice(w.seed);
  const all: Array<{ d: IdeaDraft; key: string; order: number }> = [];
  for (const x of MOMENTS) {
    if (!allowed(x, w)) continue;
    for (const [format, t] of Object.entries(TELLINGS) as Array<
      [MktFormat, NonNullable<(typeof TELLINGS)[MktFormat]>]
    >) {
      if (!t.fits(x)) continue;
      for (const persona of w.persona ? [w.persona] : x.personas) {
        const language =
          w.language ??
          (w.languages.includes(MKT_PERSONAS[persona].language)
            ? MKT_PERSONAS[persona].language
            : w.languages[0]);
        const key = `${x.key}:${format}:${language}`;
        if (w.used?.has(key)) continue;
        all.push({
          key,
          order: roll(),
          d: {
            title: said(x.words, language).text,
            hook: said(x.hook, language).text,
            persona,
            pillar: x.pillar,
            format,
            emotion: x.emotion,
            need: x.need,
            language,
            city: w.city ?? null,
            cta: x.need ? 'WHATSAPP' : 'FOLLOW',
            series: null,
            moment: x.key,
            concept: `${t.idea}: ${x.what}. ${x.need ? `The way out: ${LEAD_NEEDS[x.need].pitch}` : 'A tip that needs no software.'}`,
            experimental: !(
              MKT_PERSONAS[persona].formats as readonly string[]
            ).includes(format),
          },
        });
      }
    }
  }
  all.sort((a, b) => a.order - b.order);
  // One telling per moment first, so twenty ideas are twenty stories.
  const out: IdeaDraft[] = [];
  const seen = new Map<string, number>();
  const tests = Math.round((w.count * w.experimentShare) / 100);
  for (let round = 1; out.length < w.count && round <= 5; round++)
    for (const { d, key } of all) {
      if (out.length >= w.count) break;
      if ((seen.get(d.moment!) ?? 0) >= round || seen.has(key)) continue;
      if (
        d.experimental &&
        out.filter((o) => o.experimental).length >= tests &&
        round < 4
      )
        continue;
      seen.set(d.moment!, (seen.get(d.moment!) ?? 0) + 1);
      seen.set(key, 1);
      out.push(d);
    }
  return out;
}
const allowed = (x: MomentSeed, w: RuleWish) =>
  (!w.pillar || x.pillar === w.pillar) &&
  (!w.pillars || w.pillars.has(x.pillar)) &&
  (!w.persona || x.personas.includes(w.persona) || !x.need);

/** The best ideas, never two alike and not more than two of one kind. */
export function shortlist<
  T extends {
    score: number;
    pillar: string;
    similarity: number;
    experimental: boolean;
  },
>(
  ideas: readonly T[],
  count: number,
  limit: number,
  experimentShare: number,
): T[] {
  const out: T[] = [];
  const fresh = [...ideas]
    .filter((i) => i.similarity < limit)
    .sort((a, b) => b.score - a.score);
  const tests = Math.round((count * experimentShare) / 100);
  const take = (i: T) => {
    if (
      out.length < count &&
      !out.includes(i) &&
      out.filter((o) => o.pillar === i.pillar).length <
        Math.max(2, Math.ceil(count / 3))
    )
      out.push(i);
  };
  fresh
    .filter((i) => i.experimental)
    .slice(0, tests)
    .forEach(take);
  fresh.forEach(take);
  return out.sort((a, b) => b.score - a.score);
}
