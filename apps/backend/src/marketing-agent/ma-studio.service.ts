import { Injectable, OnModuleInit } from '@nestjs/common';
import type { MkContent, Prisma } from '@prisma/client';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  MKT_CTAS,
  MKT_PILLARS,
  MKT_RATIOS,
  MKT_RUBRIC,
  mktPasses,
  mktScore,
  mktScriptProblems,
  mktScriptSchema,
  type MktClaimContext,
  type MktFactor,
  type MktFeature,
  type MktFormat,
  type MktLanguage,
  type MktPersona,
  type MktRatio,
  type MktReview,
  type MktScript,
  type MktTier,
} from '@barbercue/shared';
import type { z } from 'zod';
import type { mktContentQuerySchema } from '@barbercue/shared';
import { ffmpegProblems } from '../ai-studio/engine/ffmpeg';
import { fileToken } from '../ai-studio/file-token';
import { PrismaService } from '../prisma/prisma.service';
import {
  clipFrames,
  renderGraphics,
  renderVideo,
  type Picture,
  type VideoJob,
} from './engine/compose';
import { MOMENTS, scriptFrom } from './engine/moments';
import { narrate, voiceLines, type VoiceLine } from './engine/narrate';
import { judge, measure } from './engine/review';
import { SCRIPTS } from './engine/scripts';
import { embedText, nearest } from './engine/similarity';
import { speechProblem, spoken, voiceDir } from './engine/voice';
import { BudgetError, MaConfigService } from './ma-config.service';
import {
  MaJobsService,
  LaterError,
  PermanentJobError,
  type JobContext,
} from './ma-jobs.service';
import { FILES, MaLibraryService, ideaText } from './ma-library.service';
import { MaLlmService } from './ma-llm.service';
import { MaMediaService, MediaRefused } from './ma-media.service';
import {
  json,
  maConflict,
  maFail,
  maNotFound,
  newCode,
  sha256,
} from './ma-support';

const PAGE = 20;
interface ProduceJob {
  contentId: string;
  version: number;
  ratios: MktRatio[];
  tier: MktTier;
}
export const goUrl = (site: string, code: string) =>
  `${site.replace(/\/+$/, '')}/go/${code}`;

/** From an idea to a finished, reviewed video that a person can approve. */
@Injectable()
export class MaStudioService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: MaConfigService,
    private readonly library: MaLibraryService,
    private readonly llm: MaLlmService,
    private readonly media: MaMediaService,
    private readonly jobs: MaJobsService,
  ) {}

  onModuleInit() {
    this.jobs.on<ProduceJob>(
      'PRODUCE',
      (p, ctx) => this.produceNow(p, ctx),
      (p, why) =>
        this.failed(
          p.contentId,
          p.version,
          `The video could not be made: ${why}`,
        ),
    );
  }

  // ---------- Reading ----------

  async list(q: z.infer<typeof mktContentQuerySchema>) {
    const where: Prisma.MkContentWhereInput = {
      state: q.state,
      language: q.language,
      pillar: q.pillar,
    };
    const [total, rows] = await Promise.all([
      this.prisma.mkContent.count({ where }),
      this.prisma.mkContent.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (q.page - 1) * PAGE,
        take: PAGE,
        include: {
          renders: {
            orderBy: [{ version: 'desc' }, { ratio: 'desc' }],
            take: 1,
            select: { coverKey: true, seconds: true, version: true },
          },
          reviews: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { score: true, passed: true },
          },
        },
      }),
    ]);
    return {
      total,
      page: q.page,
      pages: Math.max(1, Math.ceil(total / PAGE)),
      rows: rows.map(({ renders, reviews, ...c }) => ({
        ...c,
        script: undefined,
        estMicroUsd: Number(c.estMicroUsd),
        cover: renders[0] ? fileToken(renders[0].coverKey) : null,
        seconds: renders[0]?.seconds ?? null,
        score: reviews[0]?.score ?? null,
      })),
    };
  }
  async content(id: string): Promise<MkContent> {
    const c = await this.prisma.mkContent.findUnique({ where: { id } });
    if (!c) throw maNotFound('Video');
    return c;
  }
  async detail(id: string) {
    const c = await this.content(id);
    const [versions, renders, reviews, posts, job, used, variants] =
      await Promise.all([
        this.prisma.mkVersion.findMany({
          where: { contentId: id },
          orderBy: { version: 'desc' },
          take: 20,
          select: {
            version: true,
            note: true,
            createdBy: true,
            createdAt: true,
          },
        }),
        this.prisma.mkRender.findMany({
          where: { contentId: id },
          orderBy: [{ version: 'desc' }, { ratio: 'desc' }],
          take: 12,
        }),
        this.prisma.mkReview.findMany({
          where: { contentId: id },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
        this.prisma.mkPost.findMany({
          where: { contentId: id },
          orderBy: { at: 'desc' },
          take: 30,
        }),
        this.prisma.mkJob.findFirst({
          where: {
            kind: 'PRODUCE',
            payload: { path: ['contentId'], equals: id },
          },
          orderBy: { createdAt: 'desc' },
          select: {
            status: true,
            progress: true,
            lastError: true,
            attempts: true,
            runAt: true,
          },
        }),
        this.prisma.mkUsage.aggregate({
          where: { contentId: id },
          _sum: { costMicroUsd: true },
        }),
        this.prisma.mkContent.findMany({
          where: {
            OR: [
              { parentId: id },
              ...(c.parentId
                ? [{ id: c.parentId }, { parentId: c.parentId }]
                : []),
            ],
            NOT: { id },
          },
          select: {
            id: true,
            title: true,
            language: true,
            city: true,
            state: true,
          },
        }),
      ]);
    const script = mktScriptSchema.parse(c.script);
    return {
      ...c,
      estMicroUsd: Number(c.estMicroUsd),
      script,
      versions,
      posts,
      job,
      variants,
      costUsd: Number(used._sum.costMicroUsd ?? 0) / 1e6,
      problems: await this.scriptProblems(script),
      renders: renders.map((r) => ({
        id: r.id,
        version: r.version,
        ratio: r.ratio,
        seconds: r.seconds,
        bytes: r.bytes,
        tookMs: r.tookMs,
        createdAt: r.createdAt,
        video: r.storageKey.endsWith('.mp4') ? fileToken(r.storageKey) : null,
        cover: fileToken(r.coverKey),
        download: fileToken(
          r.storageKey,
          `fastque-${c.code}-${r.ratio.replace(':', 'x')}.${r.storageKey.split('.').pop()}`,
        ),
        subtitles: (r.timeline as { srtKey?: string }).srtKey ? true : false,
      })),
      reviews: reviews.map((r) => ({
        id: r.id,
        version: r.version,
        passed: r.passed,
        createdAt: r.createdAt,
        ...(r.result as unknown as MktReview),
      })),
    };
  }
  async version(id: string, version: number) {
    const v = await this.prisma.mkVersion.findUnique({
      where: { contentId_version: { contentId: id, version } },
    });
    if (!v) throw maNotFound('Version');
    return v;
  }
  async subtitles(id: string): Promise<string> {
    const r = await this.prisma.mkRender.findFirst({
      where: { contentId: id },
      orderBy: { createdAt: 'desc' },
    });
    const lines =
      (
        r?.timeline as
          | { lines?: Array<{ start: number; end: number; text: string }> }
          | undefined
      )?.lines ?? [];
    const t = (s: number) =>
      new Date(Math.round(s * 1000))
        .toISOString()
        .slice(11, 23)
        .replace('.', ',');
    return lines
      .map((l, i) => `${i + 1}\n${t(l.start)} --> ${t(l.end)}\n${l.text}\n`)
      .join('\n');
  }

  // ---------- Writing ----------

  /** Everything that keeps a script from being produced: claims, characters, pictures, speech. */
  async scriptProblems(
    s: MktScript,
    ctx?: { claims: MktClaimContext; keys: string[] },
  ): Promise<string[]> {
    const [claims, characters, brand] = await Promise.all([
      ctx?.claims ?? this.config.claims(),
      this.library.characters(),
      this.config.brand(),
    ]);
    const out = mktScriptProblems(
      s,
      claims,
      characters.filter((c) => c.active).map((c) => c.key),
    ).map((p) => `${p.text}${p.quote ? ` "${p.quote}"` : ''}`);
    if (MKT_CTAS[s.cta.kind].say[s.language] !== s.cta.text)
      out.push(
        `The call to action must be "${MKT_CTAS[s.cta.kind].say[s.language]}".`,
      );
    for (const x of s.scenes)
      for (const l of x.lines) {
        const p = speechProblem(
          spoken(l.say ?? l.text, s.language, brand.pronunciations),
          s.language,
        );
        if (p) out.push(`${x.id}: ${p}`);
      }
    const end =
      s.cta.say &&
      speechProblem(
        spoken(s.cta.say, s.language, brand.pronunciations),
        s.language,
      );
    if (end) out.push(`Call to action: ${end}`);
    const wanted = [
      ...new Set(
        s.scenes.flatMap((x) =>
          x.asset && !x.asset.startsWith('ai-') ? [x.asset] : [],
        ),
      ),
    ];
    if (wanted.length) {
      const rows = await this.prisma.mkAsset.findMany({
        where: { key: { in: wanted } },
      });
      for (const k of wanted) {
        const a = rows.find((r) => r.key === k);
        const why = a
          ? this.library.assetProblem(a)
          : `The picture "${k}" does not exist.`;
        if (why) out.push(why);
      }
    }
    return out;
  }
  private featureOf(s: Pick<MktScript, 'pillar'>): MktFeature {
    return MKT_PILLARS[s.pillar].feature;
  }

  /** A script for this idea: a written one, one from the story blocks, or one by the model. */
  private async scriptFor(
    idea: {
      id: string;
      title: string;
      concept: string;
      hook: string;
      persona: string;
      pillar: string;
      format: string;
      emotion: string;
      need: string | null;
      cta: string;
      city: string | null;
      scoreParts: unknown;
      seriesKey: string | null;
    },
    language: MktLanguage,
    city: string | null,
  ): Promise<{ script: MktScript; origin: string } | null> {
    const ready = SCRIPTS.find(
      (s) => s.title === idea.title && s.language === language,
    );
    if (ready) return { script: { ...ready, city }, origin: 'SEED' };
    const moment = MOMENTS.find(
      (m) => m.key === (idea.scoreParts as { moment?: string }).moment,
    );
    if (moment)
      return {
        script: scriptFrom(moment, idea.format as MktFormat, language, {
          persona: idea.persona as MktPersona,
          city,
        }),
        origin: 'RULES',
      };
    const [characters, brand] = await Promise.all([
      this.library.characters(),
      this.config.brand(),
    ]);
    const like = idea as unknown as Parameters<MaLlmService['script']>[0];
    let s = await this.llm.script(like, language, characters, brand);
    if (!s) return null;
    const problems = await this.scriptProblems(s);
    // One chance to correct itself; what is still wrong is shown to a person and blocks production.
    if (problems.length)
      s =
        (await this.llm.script(like, language, characters, brand, {
          fix: { script: s, problems },
        })) ?? s;
    return { script: { ...s, city, series: idea.seriesKey }, origin: 'MODEL' };
  }
  private async create(
    script: MktScript,
    o: {
      ideaId?: string | null;
      parentId?: string | null;
      origin: string;
      actorUserId: string | null;
      note: string;
    },
  ): Promise<MkContent> {
    const fit = <T extends string | null>(v: T, n: number) =>
      v ? v.slice(0, n) : v;
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.mkContent.create({
        data: {
          ideaId: o.ideaId,
          parentId: o.parentId,
          title: script.title,
          kind: script.format === 'POSTER' ? 'GRAPHIC' : 'REEL',
          language: script.language,
          city: fit(script.city, 80),
          persona: script.persona,
          pillar: script.pillar,
          format: script.format,
          seriesKey: script.series,
          episode: script.episode,
          need: script.need,
          emotion: script.emotion,
          cta: script.cta.kind,
          hook: script.hook,
          script: json(script),
          code: newCode(),
          origin: o.origin,
          createdBy: o.actorUserId,
        },
      });
      await tx.mkVersion.create({
        data: {
          contentId: c.id,
          version: 1,
          script: json(script),
          note: o.note,
          createdBy: o.actorUserId,
        },
      });
      await this.config.event('SCRIPT', `Script ready: ${script.title}`, {
        refId: c.id,
        actorUserId: o.actorUserId,
        tx,
      });
      return c;
    });
  }
  async write(
    ideaId: string,
    w: { language?: MktLanguage; city?: string | null },
    actorUserId: string | null,
  ): Promise<MkContent> {
    await this.config.assertOn('scripts');
    const idea = await this.prisma.mkIdea.findUnique({ where: { id: ideaId } });
    if (!idea) throw maNotFound('Idea');
    if (idea.state === 'REJECTED') throw maConflict('This idea was rejected.');
    const language = w.language ?? (idea.language as MktLanguage);
    const made = await this.scriptFor(idea, language, w.city ?? idea.city);
    if (!made)
      throw maConflict(
        'This idea needs the language model to write its script, and none is connected or its limit is reached. Ideas marked "Can be written now" work without one.',
      );
    await this.config.assertOn('scripts', this.featureOf(made.script));
    let { script } = made;
    if (idea.seriesKey && !script.episode) {
      const last = await this.prisma.mkContent.aggregate({
        where: { seriesKey: idea.seriesKey },
        _max: { episode: true },
      });
      script = {
        ...script,
        series: idea.seriesKey,
        episode: (last._max.episode ?? 0) + 1,
      };
    }
    const c = await this.create(script, {
      ideaId,
      origin: made.origin,
      actorUserId,
      note: 'First version',
    });
    await this.prisma.mkIdea.update({
      where: { id: ideaId },
      data: { state: 'USED' },
    });
    return c;
  }
  /** The same story for another language or city. It gets its own link, review and approval. */
  async variant(
    id: string,
    w: { language?: MktLanguage; city?: string | null },
    actorUserId: string,
  ): Promise<MkContent> {
    await this.config.assertOn('scripts', 'localization');
    const c = await this.content(id);
    const base = mktScriptSchema.parse(c.script);
    const language = w.language ?? base.language;
    const city = w.city ?? base.city;
    if (language === base.language && city === base.city)
      throw maConflict('Choose another language or city.');
    const idea = c.ideaId
      ? await this.prisma.mkIdea.findUnique({
          where: { id: c.ideaId },
          select: { scoreParts: true },
        })
      : null;
    const moment = MOMENTS.find(
      (m) =>
        m.key === (idea?.scoreParts as { moment?: string } | undefined)?.moment,
    );
    const script =
      language === base.language
        ? { ...base, city }
        : moment
          ? scriptFrom(moment, base.format, language, {
              persona: base.persona,
              city,
            })
          : await this.llm.script(
              { ...base, concept: base.objective, cta: base.cta.kind },
              language,
              await this.library.characters(),
              await this.config.brand(),
              { translate: base },
            );
    if (!script)
      throw maConflict(
        'A new language version of this script needs the language model, and none is connected. You can also write it by hand: duplicate the script and edit it.',
      );
    return this.create(
      { ...script, city },
      {
        ideaId: c.ideaId,
        parentId: c.parentId ?? c.id,
        origin:
          language === base.language ? c.origin : moment ? 'RULES' : 'MODEL',
        actorUserId,
        note: `Version of "${c.title}"`,
      },
    );
  }
  async edit(id: string, raw: unknown, note: string, actorUserId: string) {
    const c = await this.content(id);
    if (c.state === 'PRODUCING')
      throw maConflict('The video is being made. Cancel that first.');
    const r = mktScriptSchema.safeParse(raw);
    if (!r.success)
      throw maFail(
        'INVALID',
        `Please check: ${r.error.issues
          .slice(0, 4)
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ')}`,
      );
    const s = r.data;
    const version = c.version + 1;
    await this.prisma.$transaction(async (tx) => {
      const ok = await tx.mkContent.updateMany({
        where: { id, version: c.version },
        data: {
          version,
          script: json(s),
          title: s.title,
          language: s.language,
          city: s.city,
          persona: s.persona,
          pillar: s.pillar,
          format: s.format,
          seriesKey: s.series,
          episode: s.episode,
          need: s.need,
          emotion: s.emotion,
          cta: s.cta.kind,
          hook: s.hook,
          state: 'SCRIPT',
          stateReason: null,
          approvedVersion: null,
          approvedBy: null,
          approvedAt: null,
          fixes: 0,
        },
      });
      if (!ok.count)
        throw maConflict(
          'Somebody else changed this script. Please open it again.',
        );
      await tx.mkVersion.create({
        data: {
          contentId: id,
          version,
          script: json(s),
          note: note.slice(0, 300),
          createdBy: actorUserId,
        },
      });
      // Nothing that was approved in another form may go out.
      await tx.mkPost.updateMany({
        where: { contentId: id, status: 'PLANNED' },
        data: {
          status: 'CANCELLED',
          error: 'The script was changed after planning',
        },
      });
      await this.config.event(
        'SCRIPT',
        `Script changed to version ${version}: ${note}`.slice(0, 500),
        { refId: id, actorUserId, tx },
      );
    });
    return this.detail(id);
  }

  // ---------- Making the video ----------

  /** Scenes in which nobody is seen speaking may become a bought picture or clip. */
  private plan(
    s: MktScript,
    tier: MktTier,
    can: { images: boolean; video: boolean },
  ): MktScript {
    if (tier === 'ECONOMY') return s;
    let clips = tier === 'PREMIUM' && can.video ? 2 : 0;
    return {
      ...s,
      scenes: s.scenes.map((x) => {
        if (
          x.kind !== 'ACT' ||
          !x.prompt ||
          x.lines.some((l) => l.who !== 'NARRATOR')
        )
          return x;
        if (clips-- > 0)
          return { ...x, kind: 'CLIP' as const, asset: `ai-${x.id}` };
        return can.images
          ? { ...x, kind: 'PHOTO' as const, asset: `ai-${x.id}` }
          : x;
      }),
    };
  }
  async estimate(id: string, tier: MktTier) {
    const [c, { settings: s }] = [
      await this.content(id),
      await this.config.state(),
    ];
    const h = this.media.health();
    const planned = this.plan(mktScriptSchema.parse(c.script), tier, {
      images: h.images && s.features.aiImages,
      video: h.video && s.features.premiumVideo,
    });
    const images = planned.scenes.filter(
      (x) => x.kind === 'PHOTO' && x.asset?.startsWith('ai-'),
    ).length;
    const clips = planned.scenes.filter((x) => x.kind === 'CLIP').length;
    const micro =
      (images * (s.prices.imageUsd ?? 0) +
        clips * 5 * (s.prices.videoUsdPerSecond ?? 0)) *
      1e6;
    return {
      tier,
      images,
      clips,
      usd: micro / 1e6,
      inr:
        s.prices.usdToInr === null
          ? null
          : Math.round((micro / 1e6) * s.prices.usdToInr),
      note:
        images + clips
          ? 'Estimated from the prices in the settings'
          : 'Drawn, spoken and cut on your own server: no provider cost',
    };
  }
  async produce(
    id: string,
    w: { tier?: MktTier; ratios: MktRatio[]; scene?: string },
    actorUserId: string | null,
  ) {
    const c = await this.content(id);
    const s = mktScriptSchema.parse(c.script);
    await this.config.assertOn(
      c.kind === 'GRAPHIC' ? 'graphics' : 'reels',
      'lowCostVideo',
      this.featureOf(s),
    );
    if (['PRODUCING', 'ARCHIVED', 'REJECTED'].includes(c.state))
      throw maConflict(
        c.state === 'PRODUCING'
          ? 'This video is already being made.'
          : 'This video is closed.',
      );
    const missing = [
      ...(await ffmpegProblems()),
      ...(this.library.storageReady()
        ? []
        : ['Private file storage is not configured (PRIVATE_STORAGE_DIR).']),
    ];
    if (missing.length) throw maConflict(missing.join(' '));
    const problems = await this.scriptProblems(s);
    if (problems.length)
      throw maConflict(
        `Correct the script first: ${problems.slice(0, 5).join(' ')}`,
        { problems },
      );
    const { settings } = await this.config.state();
    const tier = w.tier ?? settings.tier;
    // One scene again: its bought picture is thrown away and everything else comes from the cache.
    if (w.scene)
      await this.prisma.mkCache.deleteMany({
        where: {
          key: {
            in: (['IMAGE', 'CLIP'] as const).flatMap((k) =>
              w.ratios.map((r) => this.partKey(k, s, w.scene!, r)),
            ),
          },
        },
      });
    const est = await this.estimate(id, tier);
    const moved = await this.prisma.mkContent.updateMany({
      where: { id, version: c.version, state: { not: 'PRODUCING' } },
      data: {
        state: 'PRODUCING',
        stateReason: null,
        progress: 0,
        tier,
        estMicroUsd: BigInt(Math.ceil(est.usd * 1e6)),
        approvedVersion: null,
        approvedBy: null,
        approvedAt: null,
      },
    });
    if (!moved.count) throw maConflict('This video is already being made.');
    await this.jobs.add({
      kind: 'PRODUCE',
      lane: 'HEAVY',
      key: `produce:${id}:${c.version}:${Date.now()}`,
      payload: {
        contentId: id,
        version: c.version,
        ratios: w.ratios,
        tier,
      } satisfies ProduceJob,
    });
    await this.config.event(
      'PRODUCE',
      `Production started: ${c.title} (${w.ratios.join(', ')}${w.scene ? `, scene ${w.scene} again` : ''})`,
      { refId: id, actorUserId },
    );
    return { ok: true, estimate: est };
  }
  async cancel(id: string, actorUserId: string) {
    const c = await this.content(id);
    if (c.state !== 'PRODUCING')
      throw maConflict('Nothing is being made here.');
    await this.jobs.cancel(
      { kind: 'PRODUCE', payload: { path: ['contentId'], equals: id } },
      'Cancelled by a person',
    );
    await this.prisma.mkContent.update({
      where: { id },
      data: {
        state: 'SCRIPT',
        stateReason: 'Production was cancelled',
        progress: 0,
      },
    });
    await this.config.event('PRODUCE', `Production cancelled: ${c.title}`, {
      refId: id,
      actorUserId,
    });
    return { ok: true };
  }
  private async failed(id: string, version: number, reason: string) {
    await this.prisma.mkContent.updateMany({
      where: { id, version, state: 'PRODUCING' },
      data: { state: 'NEEDS_WORK', stateReason: reason.slice(0, 500) },
    });
    await this.config.event('PRODUCE', reason, { refId: id });
  }
  private partKey(
    kind: 'IMAGE' | 'CLIP',
    s: MktScript,
    scene: string,
    ratio: MktRatio,
  ) {
    const x = s.scenes.find((k) => k.id === scene);
    return sha256(JSON.stringify([kind, x?.prompt, ratio, 'v1']));
  }

  private async pictures(
    s: MktScript,
    ratio: MktRatio,
    contentId: string,
    dir: string,
    signal: AbortSignal,
  ) {
    const pictures = new Map<string, Picture>();
    const clips: NonNullable<VideoJob['clips']> = new Map();
    const licence: string[] = [];
    const used: string[] = [];
    let script = s;
    const [width, height] = MKT_RATIOS[ratio];
    for (const x of s.scenes) {
      if (!x.asset || pictures.has(x.asset) || clips.has(x.asset)) continue;
      let data: Buffer | null = null;
      if (x.asset.startsWith('ai-')) {
        const kind = x.kind === 'CLIP' ? 'CLIP' : 'IMAGE';
        const key = this.partKey(kind, s, x.id, ratio);
        try {
          data = await this.library.cached(kind, key);
          if (!data) {
            data =
              kind === 'CLIP'
                ? await this.media.clip(x.prompt, 5, width > height, contentId)
                : await this.media.image(x.prompt, ratio, contentId, signal);
            await this.library.keep(
              kind,
              key,
              data,
              kind === 'CLIP'
                ? { ext: 'mp4', mime: 'video/mp4' }
                : { ext: 'png', mime: 'image/png' },
            );
          }
        } catch (e) {
          if (
            signal.aborted ||
            !(e instanceof BudgetError || e instanceof MediaRefused)
          )
            throw e;
          // Too expensive or refused: the scene is drawn instead, and the video still gets finished.
          script = {
            ...script,
            scenes: script.scenes.map((k) =>
              k.id === x.id
                ? { ...k, kind: 'ACT' as const, asset: undefined }
                : k,
            ),
          };
          continue;
        }
        if (kind === 'CLIP') {
          const at = await mkdtemp(join(dir, 'clip-'));
          await writeFile(join(at, 'in.mp4'), data);
          const frames = await clipFrames(
            join(at, 'in.mp4'),
            at,
            { width, height },
            signal,
          );
          if (frames.length) clips.set(x.asset, { frames, width, height });
          continue;
        }
      } else {
        const a = await this.prisma.mkAsset.findUnique({
          where: { key: x.asset },
        });
        const why = a
          ? this.library.assetProblem(a)
          : `The picture "${x.asset}" does not exist.`;
        if (why) licence.push(why);
        data = a && (await this.library.bytes(a));
        if (!data)
          throw new PermanentJobError(`The picture "${x.asset}" is missing.`);
      }
      used.push(x.asset);
      const { width: w = 1, height: h = 1 } = await sharp(data).metadata();
      pictures.set(x.asset, { data, width: w, height: h });
    }
    const people = await this.prisma.mkAsset.findMany({
      where: { key: { in: used }, people: 'CONSENT', consentNote: null },
      select: { title: true },
    });
    return {
      script,
      pictures,
      clips,
      licence,
      used,
      consent: people.map(
        (p) => `No written permission is recorded for "${p.title}".`,
      ),
    };
  }

  private async produceNow(p: ProduceJob, ctx: JobContext) {
    const c = await this.prisma.mkContent.findUnique({
      where: { id: p.contentId },
    });
    if (!c || c.version !== p.version || c.state !== 'PRODUCING') return; // changed or cancelled meanwhile
    const base = mktScriptSchema.parse(c.script);
    const off = await this.config.blocked(
      c.kind === 'GRAPHIC' ? 'graphics' : 'reels',
      'lowCostVideo',
      this.featureOf(base),
    );
    if (off) throw new LaterError(new Date(Date.now() + 30 * 60_000), off);
    const [{ settings: s }, characters, brand, claims] = await Promise.all([
      this.config.state(),
      this.library.characters(),
      this.config.brand(),
      this.config.claims(),
    ]);
    const h = this.media.health();
    const problems = await this.scriptProblems(base);
    if (problems.length)
      return this.failed(
        c.id,
        c.version,
        `Correct the script first: ${problems.slice(0, 4).join(' ')}`,
      );
    if (s.features.voice && !voiceDir() && c.kind !== 'GRAPHIC')
      throw new PermanentJobError(
        'No voice is installed on the server (MARKETING_VOICE_DIR)',
      );
    const progress = (n: number) => {
      ctx.progress(n);
      void this.prisma.mkContent
        .updateMany({
          where: { id: c.id, version: c.version, state: 'PRODUCING' },
          data: { progress: Math.round(n) },
        })
        .catch(() => undefined);
    };
    const link = goUrl(brand.site, c.code);
    const dir = await mkdtemp(join(tmpdir(), 'fq-marketing-'));
    try {
      const planned = this.plan(base, p.tier, {
        images: h.images && s.features.aiImages,
        video: h.video && s.features.premiumVideo,
      });
      let lines =
        s.features.voice && c.kind !== 'GRAPHIC'
          ? voiceLines(planned, characters, brand.pronunciations)
          : [];
      let voices = await narrate(lines, dir, this.library.voices(), ctx.signal);
      progress(10);
      let review: MktReview | null = null;
      let fixes = 0;
      const similarity = await this.closest(c);
      for (const [n, ratio] of p.ratios.entries()) {
        const parts = await this.pictures(
          planned,
          ratio,
          c.id,
          dir,
          ctx.signal,
        );
        const at = 10 + (n * 85) / p.ratios.length;
        const make = (): VideoJob => ({
          script: parts.script,
          characters,
          ratio,
          voices,
          pictures: parts.pictures,
          clips: parts.clips,
          link,
          linkText: new URL(brand.site).host,
          subtitles: s.features.subtitles,
          workDir: dir,
          signal: ctx.signal,
          onProgress: (k) =>
            progress(at + (k * 0.6 * 85) / 100 / p.ratios.length),
        });
        const started = Date.now();
        if (c.kind === 'GRAPHIC') {
          const jpgs = await renderGraphics(make());
          review = this.graphicReview(
            parts.script,
            claims,
            characters.map((x) => x.key),
            parts.licence,
            parts.consent,
            similarity,
          );
          await this.store(c, ratio, {
            cover: jpgs[0],
            file: jpgs[0],
            ext: 'jpg',
            mime: 'image/jpeg',
            seconds: 0,
            timeline: {
              pages: await Promise.all(
                jpgs
                  .slice(1)
                  .map((j, k) =>
                    this.library.save(
                      `${FILES}/${c.id}/${c.version}-${ratio.replace(':', 'x')}-p${k + 2}-${Date.now().toString(36)}.jpg`,
                      j,
                      'image/jpeg',
                    ),
                  ),
              ),
            },
            assets: parts.used,
            tookMs: Date.now() - started,
          });
          continue;
        }
        let video = await renderVideo(make());
        const look = async () => {
          const job = {
            path: video.path,
            width: video.width,
            height: video.height,
            script: parts.script,
            timeline: video.timeline,
            voices,
            spoken: new Map(lines.map((l) => [l.key, l.text])),
            characters,
            claims,
            link,
            licence: parts.licence,
            consent: parts.consent,
            similarity,
            subtitles: s.features.subtitles,
            workDir: dir,
            signal: ctx.signal,
          };
          const m = await measure(job);
          return { m, r: judge(job, m) };
        };
        let seen = await look();
        // Correct only what is wrong: these lines are spoken again, slower. Everything else stays.
        while (n === 0 && fixes < s.maxFixes) {
          const weak = new Set(
            seen.m.heardLines.filter((l) => l.share < 0.45).map((l) => l.key),
          );
          const fast = new Set(
            seen.r.problems
              .filter(
                (x) => x.part === 'CAPTIONS' && x.text.includes('too fast'),
              )
              .map((x) => x.scene),
          );
          const again = lines.filter(
            (l) => weak.has(l.key) || fast.has(l.key.split('.')[0]),
          );
          if (!again.length) break;
          fixes++;
          const before = { lines, voices, video, seen };
          lines = lines.map((l): VoiceLine =>
            again.includes(l)
              ? {
                  ...l,
                  speed: Math.max(0.7, Math.round((l.speed - 0.1) * 100) / 100),
                  hash: sha256(`${l.hash}:slower`),
                }
              : l,
          );
          voices = await narrate(lines, dir, this.library.voices(), ctx.signal);
          // The file is written again under the same name, so the better one is kept in memory first.
          const kept = await readFile(before.video.path);
          video = await renderVideo(make());
          seen = await look();
          if (seen.r.problems.length >= before.seen.r.problems.length) {
            ({ lines, voices, video, seen } = before);
            await writeFile(video.path, kept);
            break;
          }
        }
        const result =
          n === 0
            ? await this.withOpinion(
                seen.r,
                parts.script,
                seen.m.frames,
                c.id,
                ctx.signal,
              )
            : seen.r;
        // The other shapes must hold the same gates; the score is that of the first one.
        if (review)
          for (const g of Object.keys(result.gates) as Array<
            keyof MktReview['gates']
          >)
            if (!result.gates[g].ok)
              review.gates[g] = {
                ok: false,
                note: `${ratio}: ${result.gates[g].note}`,
              };
        review ??= result;
        await this.store(c, ratio, {
          cover: video.cover,
          file: await readFile(video.path),
          ext: 'mp4',
          mime: 'video/mp4',
          seconds: video.timeline.seconds,
          timeline: video.timeline,
          assets: parts.used,
          tookMs: Date.now() - started,
        });
        progress(at + 85 / p.ratios.length);
      }
      await this.finish(c, review!, s.minScore, fixes);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  private async withOpinion(
    r: MktReview,
    script: MktScript,
    frames: Buffer[],
    contentId: string,
    signal: AbortSignal,
  ): Promise<MktReview> {
    if (!(await this.config.state()).settings.features.qualityReview) return r;
    const small = await Promise.all(
      frames.map((f) => sharp(f).resize(360).jpeg({ quality: 70 }).toBuffer()),
    );
    const o = await this.llm.opinion(script, small, contentId, signal);
    if (!o) return r;
    // The lower of both views counts: neither the arithmetic nor the model can talk a weak video up.
    const factors = Object.fromEntries(
      (Object.keys(MKT_RUBRIC) as MktFactor[]).map((k) => {
        const m = Math.max(
          0,
          Math.min(MKT_RUBRIC[k].max, Math.round(o.factors[k].points)),
        );
        return [
          k,
          m < r.factors[k].points
            ? { points: m, note: o.factors[k].note }
            : r.factors[k],
        ];
      }),
    ) as MktReview['factors'];
    const ids = new Set(script.scenes.map((x) => x.id));
    return {
      ...r,
      factors,
      score: mktScore(factors),
      method: 'MODEL',
      problems: [
        ...r.problems,
        ...o.problems.map((x) => ({
          scene: x.scene && ids.has(x.scene) ? x.scene : null,
          part: 'SCRIPT' as const,
          text: x.text,
        })),
      ].slice(0, 40),
    };
  }
  private graphicReview(
    s: MktScript,
    claims: MktClaimContext,
    keys: string[],
    licence: string[],
    consent: string[],
    similarity: number,
  ): MktReview {
    const facts = mktScriptProblems(s, claims, keys);
    const g = (ok: boolean, note: string) => ({ ok, note });
    const same = 'Not needed for a picture';
    const factors = Object.fromEntries(
      (Object.keys(MKT_RUBRIC) as MktFactor[]).map((k) => [
        k,
        {
          points:
            k === 'originality'
              ? Math.round(10 * (1 - Math.max(0, similarity - 0.3) / 0.7))
              : ['accuracy', 'cta', 'language'].includes(k)
                ? MKT_RUBRIC[k].max
                : MKT_RUBRIC[k].max - 1,
          note: 'A picture is judged by a person',
        },
      ]),
    ) as MktReview['factors'];
    return {
      score: mktScore(factors),
      factors,
      gates: {
        facts: g(!facts.length, facts[0]?.text ?? 'No forbidden claim'),
        licence: g(
          !licence.length,
          licence[0] ?? 'Own drawings and free fonts',
        ),
        consent: g(!consent.length, consent[0] ?? 'No real person appears'),
        brand: g(true, 'Official logo file'),
        technical: g(true, 'Rendered at full size'),
        audio: g(true, same),
        captions: g(true, same),
        link: g(true, 'The code comes from the stored link'),
      },
      problems: facts.map((f) => ({
        scene: null,
        part: 'SCRIPT' as const,
        text: f.text,
      })),
      method: 'RULES',
    };
  }
  private async store(
    c: MkContent,
    ratio: MktRatio,
    r: {
      cover: Buffer;
      file: Buffer;
      ext: string;
      mime: string;
      seconds: number;
      timeline: unknown;
      assets: string[];
      tookMs: number;
    },
  ) {
    const stem = `${FILES}/${c.id}/${c.version}-${ratio.replace(':', 'x')}-${Date.now().toString(36)}`;
    const storageKey = await this.library.save(
      `${stem}.${r.ext}`,
      r.file,
      r.mime,
    );
    const coverKey = await this.library.save(
      `${stem}-cover.jpg`,
      r.cover,
      'image/jpeg',
    );
    const where = {
      contentId_version_ratio: { contentId: c.id, version: c.version, ratio },
    };
    const old = await this.prisma.mkRender.findUnique({ where });
    const data = {
      storageKey,
      coverKey,
      sha256: sha256(r.file.toString('base64')),
      bytes: r.file.length,
      seconds: r.seconds,
      timeline: json(r.timeline),
      assets: r.assets,
      tookMs: r.tookMs,
      createdAt: new Date(),
    };
    await this.prisma.mkRender.upsert({
      where,
      create: { contentId: c.id, version: c.version, ratio, ...data },
      update: data,
    });
    if (old)
      await Promise.all([
        this.library.remove(old.storageKey),
        this.library.remove(old.coverKey),
      ]);
  }
  private async closest(c: MkContent): Promise<number> {
    const others = await this.prisma.mkContent.findMany({
      where: {
        id: { not: c.id },
        state: { notIn: ['REJECTED', 'ARCHIVED'] },
        // An attempt at the same idea that did not pass must not block its own correction.
        ...(c.ideaId
          ? { NOT: { AND: [{ ideaId: c.ideaId }, { state: 'NEEDS_WORK' }] } }
          : {}),
      },
      select: { id: true, parentId: true, script: true },
      orderBy: { createdAt: 'desc' },
      take: 400,
    });
    const root = c.parentId ?? c.id;
    const say = (raw: unknown) => {
      const s = raw as MktScript;
      return embedText(
        ideaText({
          title: s.title,
          hook: s.hook,
          concept: `${s.objective} ${s.scenes.flatMap((x) => x.lines.map((l) => l.text)).join(' ')}`,
        }),
      );
    };
    // Other languages of the same story are not copies.
    return nearest(
      say(c.script),
      others
        .filter((o) => (o.parentId ?? o.id) !== root)
        .map((o) => ({ embedding: say(o.script) })),
    ).score;
  }
  private async finish(
    c: MkContent,
    r: MktReview,
    minScore: number,
    fixes: number,
  ) {
    const { ok, missing } = mktPasses(r, minScore);
    const { settings: s, mode } = await this.config.state();
    const auto =
      ok &&
      !s.features.humanApproval &&
      s.features.autonomous &&
      mode === 'LIVE';
    await this.prisma.$transaction(async (tx) => {
      await tx.mkReview.create({
        data: {
          contentId: c.id,
          version: c.version,
          score: r.score,
          passed: ok,
          method: r.method,
          result: json(r),
        },
      });
      const n = await tx.mkContent.updateMany({
        where: { id: c.id, version: c.version, state: 'PRODUCING' },
        data: {
          state: auto ? 'APPROVED' : ok ? 'READY' : 'NEEDS_WORK',
          stateReason: ok ? null : missing.join('; ').slice(0, 500),
          progress: 100,
          fixes,
          ...(auto
            ? {
                approvedBy: 'agent',
                approvedAt: new Date(),
                approvedVersion: c.version,
              }
            : {}),
        },
      });
      if (n.count)
        await this.config.event(
          'REVIEW',
          `${ok ? 'Passed' : 'Did not pass'} the review with ${r.score} points: ${c.title}${fixes ? `, after ${fixes} ${fixes === 1 ? 'correction' : 'corrections'}` : ''}`,
          { refId: c.id, tx },
        );
    });
  }

  // ---------- Approval ----------

  async decide(
    id: string,
    d: { approve: boolean; note?: string | null },
    actorUserId: string,
    mayOverride: boolean,
  ) {
    const c = await this.content(id);
    if (!d.approve) {
      if (c.state === 'PRODUCING')
        throw maConflict('The video is being made. Cancel that first.');
      await this.prisma.$transaction([
        this.prisma.mkContent.update({
          where: { id },
          data: {
            state: 'REJECTED',
            stateReason: d.note?.slice(0, 500),
            approvedVersion: null,
            approvedBy: null,
            approvedAt: null,
          },
        }),
        this.prisma.mkPost.updateMany({
          where: { contentId: id, status: 'PLANNED' },
          data: { status: 'CANCELLED', error: 'The video was rejected' },
        }),
      ]);
      await this.config.event('APPROVAL', `Rejected: ${c.title}`, {
        refId: id,
        actorUserId,
        data: { note: d.note },
      });
      return this.detail(id);
    }
    if (!['READY', 'NEEDS_WORK'].includes(c.state))
      throw maConflict('Only a finished video can be approved.');
    const last = await this.prisma.mkReview.findFirst({
      where: { contentId: id, version: c.version },
      orderBy: { createdAt: 'desc' },
    });
    const render = await this.prisma.mkRender.findFirst({
      where: { contentId: id, version: c.version },
      select: { id: true },
    });
    if (!last || !render)
      throw maConflict('This version has not been made and reviewed yet.');
    const { settings } = await this.config.state();
    const { ok, missing } = mktPasses(
      last.result as unknown as MktReview,
      settings.minScore,
    );
    // An admin may accept a low score with a reason. Facts, licence, consent and the rest of the gates cannot be waved through.
    const onlyScore = missing.every((m) => m.startsWith('Score '));
    if (!ok && !(onlyScore && mayOverride && d.note))
      throw maConflict(
        `Not possible yet: ${missing.join('; ')}.${onlyScore ? ' An admin can accept the score with a note.' : ''}`,
        { missing },
      );
    const problems = await this.scriptProblems(mktScriptSchema.parse(c.script));
    if (problems.length)
      throw maConflict(
        `Something changed since the review: ${problems.slice(0, 3).join(' ')}`,
      );
    const n = await this.prisma.mkContent.updateMany({
      where: { id, version: c.version, state: c.state },
      data: {
        state: 'APPROVED',
        stateReason: null,
        approvedVersion: c.version,
        approvedBy: actorUserId,
        approvedAt: new Date(),
      },
    });
    if (!n.count)
      throw maConflict(
        'Somebody else changed this video. Please open it again.',
      );
    await this.config.event(
      'APPROVAL',
      `Approved: ${c.title}${ok ? '' : ` with ${last.score} points`}`,
      { refId: id, actorUserId, data: { note: d.note, version: c.version } },
    );
    return this.detail(id);
  }
  async archive(id: string, actorUserId: string) {
    const c = await this.content(id);
    if (c.state === 'PRODUCING')
      throw maConflict('The video is being made. Cancel that first.');
    await this.prisma.$transaction([
      this.prisma.mkContent.update({
        where: { id },
        data: {
          state: 'ARCHIVED',
          approvedVersion: null,
          approvedBy: null,
          approvedAt: null,
        },
      }),
      this.prisma.mkPost.updateMany({
        where: { contentId: id, status: 'PLANNED' },
        data: { status: 'CANCELLED', error: 'The video was archived' },
      }),
    ]);
    await this.config.event('ARCHIVE', `Archived: ${c.title}`, {
      refId: id,
      actorUserId,
    });
    return { ok: true };
  }
}
