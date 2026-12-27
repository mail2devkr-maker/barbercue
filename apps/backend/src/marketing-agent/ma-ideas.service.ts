import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { MkIdea, Prisma } from '@prisma/client';
import { XMLParser } from 'fast-xml-parser';
import {
  LEAD_NEEDS,
  LEAD_NEED_KEYS,
  MKT_PILLARS,
  MKT_PILLAR_KEYS,
  mktClaimProblems,
  type LeadNeed,
  type MktCta,
  type MktEmotion,
  type MktFormat,
  type MktGenerateInput,
  type MktInsightInput,
  type MktLanguage,
  type MktPersona,
  type MktPillar,
} from '@barbercue/shared';
import type { z } from 'zod';
import type { mktIdeaQuerySchema } from '@barbercue/shared';
import {
  addDays,
  dateOnly,
  indiaDay,
  indiaDayStart,
} from '../growth/growth-support';
import { safeFetch } from '../lead-intel/safe-fetch';
import { PrismaService } from '../prisma/prisma.service';
import {
  pillarRoom,
  ruleIdeas,
  scoreIdea,
  shortlist,
  type IdeaDraft,
} from './engine/ideas';
import { EMBEDDER, embedText, nearest } from './engine/similarity';
import { MaConfigService } from './ma-config.service';
import { MaJobsService } from './ma-jobs.service';
import { SCRIPTS } from './engine/scripts';
import { MaLibraryService, canWrite, ideaText } from './ma-library.service';
import { MaLlmService } from './ma-llm.service';
import { clean, json, maConflict, maNotFound, sha256 } from './ma-support';

const PAGE = 24;
const TRADE =
  /salon|parlou?r|barber|hair|beard|beauty|makeup|bridal|spa\b|shaadi|wedding|small business|upi|festival|सैलून|बाल|शादी|त्योहार|पार्लर/iu;
const draftOf = (i: MkIdea): IdeaDraft => ({
  title: i.title,
  concept: i.concept,
  hook: i.hook,
  persona: i.persona as MktPersona,
  pillar: i.pillar as MktPillar,
  format: i.format as MktFormat,
  emotion: i.emotion as MktEmotion,
  need: i.need as LeadNeed | null,
  language: i.language as MktLanguage,
  city: i.city,
  cta: i.cta as MktCta,
  series: i.seriesKey,
  experimental: i.experimental,
});

/** Research, ideas and the daily creative director. */
@Injectable()
export class MaIdeasService implements OnModuleInit {
  private readonly logger = new Logger('MarketingAgentIdeas');
  /** Tests replace this; nothing else goes out from here. */
  fetchText = async (url: string) => {
    const r = await safeFetch(url, { feed: true, maxBytes: 1_500_000 });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    return r.body;
  };
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: MaConfigService,
    private readonly library: MaLibraryService,
    private readonly llm: MaLlmService,
    private readonly jobs: MaJobsService,
  ) {}

  onModuleInit() {
    this.jobs.on<Record<string, never>>(
      'RESEARCH',
      async () => void (await this.research()),
    );
  }

  // ---------- Research ----------

  /** Adds one observation; the same one on the same day is kept once. */
  private async note(i: {
    kind: string;
    key: string;
    topic: string;
    summary: string;
    source: string;
    url?: string | null;
    evidence: string;
    observedOn: string;
    city?: string | null;
    personas?: string[];
    need?: string | null;
    strength: number;
    relevance: number;
    days?: number;
  }) {
    const data = {
      kind: i.kind,
      topic: i.topic.slice(0, 160),
      summary: i.summary.slice(0, 1000),
      source: i.source.slice(0, 200),
      url: i.url?.slice(0, 500) ?? null,
      evidence: i.evidence,
      observedOn: dateOnly(i.observedOn),
      city: i.city ?? null,
      personas: i.personas ?? [],
      need: i.need ?? null,
      strength: i.strength,
      relevance: i.relevance,
      expiresAt: i.days ? new Date(Date.now() + i.days * 86_400_000) : null,
    };
    const dedupeKey = i.key.slice(0, 120);
    return this.prisma.mkInsight.upsert({
      where: { dedupeKey },
      create: { dedupeKey, ...data },
      update: data,
    });
  }
  async addInsight(i: MktInsightInput, actorUserId: string) {
    const row = await this.note({
      ...i,
      kind: 'MANUAL',
      key: `manual:${sha256(`${i.topic}${i.source}${i.observedOn}`).slice(0, 40)}`,
      evidence: 'REPORTED',
    });
    await this.config.event('INSIGHT', `Observation added: ${i.topic}`, {
      actorUserId,
      refId: row.id,
    });
    return row;
  }
  insights = () =>
    this.prisma.mkInsight.findMany({
      where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      orderBy: [{ observedOn: 'desc' }, { strength: 'desc' }],
      take: 200,
    });

  async research(
    now = new Date(),
  ): Promise<{ added: number; failed: string[] }> {
    await this.config.assertOn('research');
    const { settings: s } = await this.config.state();
    const day = indiaDay(now);
    const failed: string[] = [];
    let added = 0;
    // 1. FastQue's own totals. Counts only, never a name, a number or a message.
    const since = new Date(now.getTime() - 60 * 86_400_000);
    const total = new Map<LeadNeed, number>();
    for (const r of await this.prisma.liSignal.findMany({
      where: { collectedAt: { gte: since } },
      select: { needs: true },
      take: 5000,
    }))
      for (const n of r.needs)
        if (n in LEAD_NEEDS)
          total.set(n as LeadNeed, (total.get(n as LeadNeed) ?? 0) + 1);
    if (s.features.salesAgent)
      for (const l of await this.prisma.liProspect.findMany({
        where: { updatedAt: { gte: since }, needs: { isEmpty: false } },
        select: { needs: true },
        take: 5000,
      }))
        for (const n of l.needs)
          if (n in LEAD_NEEDS)
            total.set(n as LeadNeed, (total.get(n as LeadNeed) ?? 0) + 1);
    const top = Math.max(1, ...total.values());
    for (const [need, n] of total) {
      if (n < 3) continue; // Fewer could point to one salon.
      await this.note({
        kind: 'NEED',
        key: `need:${need}`,
        topic: LEAD_NEEDS[need].problem,
        summary: `Mentioned ${n} times by salons in the last 60 days.`,
        source: 'FastQue Lead Intelligence, totals only',
        evidence: 'OWN_DATA',
        observedOn: day,
        need,
        strength: Math.max(1, Math.round((5 * n) / top)),
        relevance: 5,
        days: 14,
      });
      added++;
    }
    if (s.features.salesAgent)
      for (const o of await this.prisma.saObjection.groupBy({
        by: ['key'],
        where: { createdAt: { gte: since }, lead: { simulated: false } },
        _count: true,
      })) {
        if (o._count < 3) continue;
        await this.note({
          kind: 'OBJECTION',
          key: `objection:${o.key}`,
          topic: `Owners object: ${o.key.toLowerCase().replace(/_/g, ' ')}`,
          summary: `${o._count} owners said this to the AI Sales Agent in the last 60 days.`,
          source: 'FastQue AI Sales Agent, totals only',
          evidence: 'OWN_DATA',
          observedOn: day,
          strength: Math.min(5, Math.ceil(o._count / 5)),
          relevance: 5,
          days: 14,
        });
        added++;
      }
    // 2. Always true, and marked so: the problems salons have. Never shown as a trend.
    for (const k of LEAD_NEED_KEYS.filter((n) => LEAD_NEEDS[n].available))
      await this.note({
        kind: 'EVERGREEN',
        key: `evergreen:${k}`,
        topic: LEAD_NEEDS[k].problem,
        summary: LEAD_NEEDS[k].pitch,
        source: 'FastQue product knowledge',
        evidence: 'EVERGREEN',
        observedOn: day,
        need: k,
        strength: 3,
        relevance: 4,
      });
    // 3. Public feeds and official interfaces. A failing source never stops the others.
    if (s.features.trends) {
      for (const url of s.trendFeeds)
        try {
          for (const t of readFeed(await this.fetchText(url)).slice(0, 40)) {
            if (!TRADE.test(`${t.title} ${t.text}`)) continue;
            await this.note({
              kind: 'TREND',
              key: `feed:${sha256(`${url}${t.title}`).slice(0, 40)}`,
              topic: clean(t.title, 160)!,
              summary: clean(t.text, 900) ?? t.title,
              source: new URL(url).hostname,
              url: t.link,
              evidence: 'VERIFIED',
              observedOn: t.day ?? day,
              strength: 3,
              relevance: 3,
              days: 10,
            });
            added++;
          }
        } catch (e) {
          failed.push(
            `${new URL(url).hostname}: ${e instanceof Error ? e.message.slice(0, 80) : 'error'}`,
          );
        }
      const key = process.env.MARKETING_YOUTUBE_API_KEY?.trim();
      if (key)
        for (const topic of s.youtubeTopics)
          try {
            const q = new URLSearchParams({
              part: 'snippet',
              type: 'video',
              regionCode: 'IN',
              order: 'viewCount',
              maxResults: '10',
              publishedAfter: new Date(
                now.getTime() - 14 * 86_400_000,
              ).toISOString(),
              q: topic,
            });
            const res = await fetch(
              `https://www.googleapis.com/youtube/v3/search?${q}`,
              {
                headers: { 'x-goog-api-key': key },
                signal: AbortSignal.timeout(10_000),
              },
            );
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const items =
              (
                (await res.json()) as {
                  items?: Array<{ snippet?: { title?: string } }>;
                }
              ).items ?? [];
            // Titles show what people look for. They are read as a signal and never copied.
            await this.note({
              kind: 'TREND',
              key: `youtube:${day.slice(0, 7)}:${sha256(topic).slice(0, 20)}`,
              topic: `YouTube India: ${topic}`,
              summary:
                items
                  .map((i) => clean(i.snippet?.title, 90))
                  .filter(Boolean)
                  .join(' | ') || 'Nothing new',
              source: 'YouTube Data API',
              evidence: 'VERIFIED',
              observedOn: day,
              strength: Math.min(5, Math.ceil(items.length / 2)) || 1,
              relevance: 3,
              days: 14,
            });
            added++;
          } catch (e) {
            failed.push(
              `YouTube: ${e instanceof Error ? e.message.slice(0, 80) : 'error'}`,
            );
            break;
          }
    }
    await this.config.event(
      'RESEARCH',
      `Research: ${added} observations${failed.length ? `, ${failed.length} sources failed` : ''}`,
      { data: { failed } },
    );
    return { added, failed };
  }

  // ---------- Ideas ----------

  async list(q: z.infer<typeof mktIdeaQuerySchema>) {
    await this.library.ready();
    const where: Prisma.MkIdeaWhereInput = {
      state: q.state,
      pillar: q.pillar,
      persona: q.persona,
      language: q.language,
      ...(q.ready
        ? {
            AND: [
              {
                OR: [
                  { title: { in: SCRIPTS.map((x) => x.title) } },
                  { scoreParts: { path: ['moment'], string_contains: '' } },
                ],
              },
            ],
          }
        : {}),
      ...(q.q
        ? {
            OR: [
              { title: { contains: q.q, mode: 'insensitive' } },
              { concept: { contains: q.q, mode: 'insensitive' } },
              { hook: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.mkIdea.count({ where }),
      this.prisma.mkIdea.findMany({
        where,
        orderBy: [{ score: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        skip: (q.page - 1) * PAGE,
        take: PAGE,
      }),
    ]);
    return {
      total,
      page: q.page,
      pages: Math.max(1, Math.ceil(total / PAGE)),
      rows: rows.map((r) => ({
        ...r,
        embedding: undefined,
        ready: canWrite(r),
      })),
    };
  }
  private async context() {
    const since = new Date(Date.now() - 45 * 86_400_000);
    const [{ settings }, made, insights, learned] = await Promise.all([
      this.config.state(),
      this.prisma.mkContent.groupBy({
        by: ['pillar'],
        where: {
          createdAt: { gte: since },
          state: { notIn: ['REJECTED', 'ARCHIVED'] },
        },
        _count: true,
      }),
      this.prisma.mkInsight.findMany({
        where: {
          need: { not: null },
          evidence: { not: 'EVERGREEN' },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        select: { need: true, strength: true },
      }),
      this.learned(),
    ]);
    const demand: Partial<Record<LeadNeed, number>> = {};
    for (const i of insights)
      demand[i.need as LeadNeed] = Math.max(
        demand[i.need as LeadNeed] ?? 0,
        i.strength / 5,
      );
    return {
      settings,
      demand,
      learned,
      room: pillarRoom(
        settings.mix,
        Object.fromEntries(made.map((m) => [m.pillar, m._count])),
      ),
    };
  }
  /** Only what an admin accepted counts as learned. */
  private async learned(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const l of await this.prisma.mkLearning.findMany({
      where: { status: 'ACCEPTED' },
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: { change: true },
    }))
      for (const [k, v] of Object.entries(
        (l.change as { learned?: Record<string, number> } | null)?.learned ??
          {},
      ))
        out[k] ??= Math.max(-1, Math.min(1, v));
    return out;
  }
  private pillars(f: Record<string, boolean>) {
    return new Set(MKT_PILLAR_KEYS.filter((k) => f[MKT_PILLARS[k].feature]));
  }
  /** Checks, compares with everything made so far, scores and stores. */
  private async store(
    drafts: IdeaDraft[],
    origin: string,
    o: {
      createdBy?: string | null;
      parentId?: string | null;
      insightIds?: string[];
    } = {},
  ): Promise<MkIdea[]> {
    const [ctx, claims, old] = await Promise.all([
      this.context(),
      this.config.claims(),
      this.prisma.mkIdea.findMany({
        select: { id: true, embedding: true },
        where: { embedder: EMBEDDER },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
    ]);
    const memory: Array<{ id: string | null; embedding: number[] }> = [...old];
    const rows: Prisma.MkIdeaCreateManyInput[] = [];
    for (const d of drafts) {
      if (mktClaimProblems([d.title, d.concept, d.hook], claims).length)
        continue;
      const embedding = embedText(ideaText(d));
      const near = nearest(embedding, memory);
      const { score, parts } = scoreIdea(d, {
        room: ctx.room,
        demand: ctx.demand,
        learned: ctx.learned,
        similarity: near.score,
      });
      const copy = near.score >= ctx.settings.similarityLimit;
      const { moment, series, ...rest } = d;
      rows.push({
        ...rest,
        title: d.title.slice(0, 120),
        seriesKey: series,
        origin,
        score,
        scoreParts: json({ ...parts, ...(moment ? { moment } : {}) }),
        state: copy ? 'REJECTED' : 'NEW',
        reason: copy ? 'Too close to an earlier idea' : null,
        similarTo: near.item?.id ?? null,
        similarity: near.score,
        embedding,
        embedder: EMBEDDER,
        createdBy: o.createdBy ?? null,
        parentId: o.parentId ?? null,
        insightIds: o.insightIds ?? [],
      });
      memory.push({ id: null, embedding });
    }
    return this.prisma.mkIdea.createManyAndReturn({ data: rows });
  }
  async generate(
    w: MktGenerateInput,
    actorUserId: string | null,
    seed?: string,
  ) {
    await this.config.assertOn('ideas');
    await this.library.ready();
    const { settings: s } = await this.config.state();
    if (w.pillar && !this.pillars(s.features).has(w.pillar))
      throw maConflict(
        `"${MKT_PILLARS[w.pillar].label}" is switched off in the settings.`,
      );
    const recent = await this.prisma.mkIdea.findMany({
      orderBy: { createdAt: 'desc' },
      take: 400,
      select: { title: true, language: true, format: true, scoreParts: true },
    });
    const insights = (await this.insights())
      .filter((i) => i.evidence !== 'EVERGREEN')
      .slice(0, 12);
    let model: IdeaDraft[] = [];
    if (this.llm.configured('STRONG') || this.llm.configured('FAST')) {
      const langs = w.language ? [w.language] : s.languages;
      const brand = await this.config.brand();
      for (const language of langs)
        model.push(
          ...(await this.llm.ideas({
            count: Math.ceil(w.count / langs.length),
            language,
            persona: w.persona,
            pillar: w.pillar,
            city: w.city,
            brief: w.brief,
            brand,
            avoid: recent.map((r) => r.title),
            insights: insights.map((i) => `${i.topic}: ${i.summary}`),
          })),
        );
      const on = this.pillars(s.features);
      model = model.filter((d) => on.has(d.pillar)).slice(0, w.count);
    }
    const saved = await this.store(model, 'MODEL', {
      createdBy: actorUserId,
      insightIds: insights.map((i) => i.id),
    });
    if (saved.length < w.count) {
      const used = new Set(
        recent.flatMap((r) => {
          const m = (r.scoreParts as { moment?: string }).moment;
          return m ? [`${m}:${r.format}:${r.language}`] : [];
        }),
      );
      const drafts = ruleIdeas({
        count: w.count - saved.length,
        persona: w.persona,
        pillar: w.pillar,
        language: w.language,
        city: w.city,
        languages: s.languages,
        experimentShare: s.experimentShare,
        seed: seed ?? `${Date.now()}`,
        used,
        pillars: this.pillars(s.features),
      });
      saved.push(
        ...(await this.store(drafts, 'RULES', { createdBy: actorUserId })),
      );
    }
    await this.config.event(
      'IDEAS',
      `${saved.length} ideas, ${saved.filter((i) => i.state === 'NEW').length} of them new`,
      { actorUserId },
    );
    return {
      made: saved.length,
      fresh: saved.filter((i) => i.state === 'NEW').length,
      byModel: saved.filter((i) => i.origin === 'MODEL').length,
    };
  }
  async act(
    id: string,
    a: {
      action: 'approve' | 'reject' | 'shortlist' | 'alternative';
      reason?: string | null;
    },
    actorUserId: string,
  ) {
    const i = await this.prisma.mkIdea.findUnique({ where: { id } });
    if (!i) throw maNotFound('Idea');
    if (i.state === 'USED' && a.action !== 'alternative')
      throw maConflict('A video was already made from this idea.');
    if (a.action === 'alternative') {
      const r = await this.generate(
        {
          count: 3,
          persona: i.persona as MktPersona,
          pillar: i.pillar as MktPillar,
          language: i.language as MktLanguage,
          city: i.city,
          brief: `Another way to tell: ${i.concept}`.slice(0, 600),
        },
        actorUserId,
      );
      return r;
    }
    const state = {
      approve: 'APPROVED',
      reject: 'REJECTED',
      shortlist: 'SHORTLISTED',
    }[a.action];
    await this.prisma.mkIdea.update({
      where: { id },
      data: { state, reason: a.reason ?? null },
    });
    await this.config.event('IDEA', `Idea ${state.toLowerCase()}: ${i.title}`, {
      actorUserId,
      refId: id,
      data: { reason: a.reason },
    });
    return { ok: true, state };
  }

  /** Every morning: many ideas, a short list, and the best ones for today's theme go into production. */
  async direct(
    day = indiaDay(),
  ): Promise<{ made: number; short: MkIdea[]; chosen: MkIdea[] }> {
    await this.config.assertOn('ideas');
    await this.library.ready();
    const { settings: s } = await this.config.state();
    let made = 0;
    if (
      s.ideasPerDay &&
      !(await this.prisma.mkEvent.count({
        where: { type: 'DIRECTOR', createdAt: { gte: indiaDayStart(day) } },
      }))
    )
      made = (await this.generate({ count: s.ideasPerDay }, null, day)).made;
    const on = [...this.pillars(s.features)];
    // Without a language model only ideas with a script or a story block can become a video today.
    const model = this.llm.configured('STRONG') || this.llm.configured('FAST');
    const found = await this.prisma.mkIdea.findMany({
      where: {
        state: { in: ['NEW', 'SHORTLISTED', 'APPROVED'] },
        pillar: { in: on },
        language: { in: s.languages },
      },
      orderBy: { createdAt: 'desc' },
      take: 600,
    });
    const open = found.filter((i) => model || canWrite(i));
    // Scores age: the calendar has moved on since the idea was stored.
    const ctx = await this.context();
    const scored = open.map((i) => ({
      ...i,
      ...(({ score, parts }) => ({
        score,
        scoreParts: { ...(i.scoreParts as object), ...parts },
      }))(
        scoreIdea(draftOf(i), {
          room: ctx.room,
          demand: ctx.demand,
          learned: ctx.learned,
          similarity: i.origin === 'SEED' ? 0 : i.similarity,
        }),
      ),
    }));
    const short = shortlist(
      scored,
      s.shortlistPerDay,
      s.similarityLimit,
      s.experimentShare,
    );
    for (const i of short)
      await this.prisma.mkIdea.update({
        where: { id: i.id },
        data: {
          score: i.score,
          scoreParts: json(i.scoreParts),
          ...(i.state === 'NEW' ? { state: 'SHORTLISTED' } : {}),
        },
      });
    const theme = s.week[new Date(`${day}T06:30:00Z`).getUTCDay()];
    // What a person approved comes first, then today's theme, then points.
    const rank = (i: { state: string; pillar: string; score: number }) =>
      (i.state === 'APPROVED' ? 1000 : 0) +
      (i.pillar === theme ? 100 : 0) +
      i.score;
    const approved = scored.filter((i) => i.state === 'APPROVED');
    const chosen = [
      ...new Map([...approved, ...short].map((i) => [i.id, i])).values(),
    ].sort((a, b) => rank(b) - rank(a));
    return {
      made,
      short: short as unknown as MkIdea[],
      chosen: chosen as unknown as MkIdea[],
    };
  }
  tomorrow = (day: string) => addDays(day, 1);
}

export function readFeed(xml: string): Array<{
  title: string;
  text: string;
  link: string | null;
  day: string | null;
}> {
  if (/<!ENTITY/i.test(xml)) return []; // A feed has no reason to define entities.
  const doc = new XMLParser({
    ignoreAttributes: false,
    processEntities: false,
  }).parse(xml) as {
    rss?: { channel?: { item?: unknown } };
    feed?: { entry?: unknown };
  };
  const raw = doc.rss?.channel?.item ?? doc.feed?.entry ?? [];
  const str = (v: unknown): string =>
    typeof v === 'string' || typeof v === 'number'
      ? String(v)
      : typeof v === 'object' && v && '#text' in v
        ? str((v as Record<string, unknown>)['#text'])
        : '';
  return (Array.isArray(raw) ? raw : [raw]).flatMap(
    (x: Record<string, unknown>) => {
      const title = str(x?.title).trim();
      if (!title) return [];
      const at = new Date(str(x.pubDate) || str(x.updated) || str(x.published));
      const link =
        str(x.link) ||
        str((x.link as Record<string, unknown> | undefined)?.['@_href']);
      return [
        {
          title,
          text: str(x.description ?? x.summary)
            .replace(/<[^>]*>/g, ' ')
            .trim(),
          link: link.startsWith('https://') ? link : null,
          day: Number.isNaN(at.getTime())
            ? null
            : at.toISOString().slice(0, 10),
        },
      ];
    },
  );
}
