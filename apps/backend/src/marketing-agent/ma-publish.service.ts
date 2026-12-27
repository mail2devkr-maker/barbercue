import { Injectable, OnModuleInit } from '@nestjs/common';
import type { MkContent, MkPost, Prisma } from '@prisma/client';
import {
  AI_STUDIO_PATHS,
  MKT_CTAS,
  MKT_PLATFORMS,
  MKT_PLATFORM_KEYS,
  mktClaimProblems,
  mktScriptSchema,
  type MktFeature,
  type MktPlatform,
  type MktRatio,
  type MktScript,
} from '@barbercue/shared';
import type { z } from 'zod';
import type { mktPostActionSchema, mktScheduleSchema } from '@barbercue/shared';
import { fileToken } from '../ai-studio/file-token';
import { dateOnly, indiaDay } from '../growth/growth-support';
import { PrismaService } from '../prisma/prisma.service';
import { MaConfigService } from './ma-config.service';
import { LaterError, MaJobsService, type JobContext } from './ma-jobs.service';
import { MaLibraryService } from './ma-library.service';
import { MaStudioService, goUrl } from './ma-studio.service';
import { maConflict, maNotFound, newCode } from './ma-support';
import {
  PLATFORMS,
  PlatformRefused,
  PlatformUnsure,
  apiOrigin,
} from './platforms';

const minutes = (n: number) => new Date(Date.now() + n * 60_000);
const featureOf = (p: string) =>
  MKT_PLATFORMS[p as MktPlatform].feature as MktFeature;
/** Words for one platform: its length, its number of hashtags, and the link that tells us where owners came from. */
export function captionFor(s: MktScript, p: MktPlatform, link: string): string {
  const m = MKT_PLATFORMS[p];
  const tags = s.hashtags.slice(0, m.hashtagMax).join(' ');
  const invite = `${s.cta.text}: ${link}`;
  // Instagram does not make links clickable, so the code in the picture and the link in the profile do the work there.
  const tail = [
    invite,
    s.fictional
      ? {
          en: 'Animated fictional story, made with AI tools.',
          hinglish: 'Animated kalpanik kahani, AI tools se bani.',
          hi: 'एनिमेटेड काल्पनिक कहानी, AI टूल्स से बनी।',
        }[s.language]
      : null,
    tags || null,
  ]
    .filter(Boolean)
    .join('\n\n');
  const body = s.captions[p] ?? s.captions.INSTAGRAM ?? s.hook;
  return `${body.slice(0, m.captionMax - tail.length - 2).trim()}\n\n${tail}`;
}

/** The calendar and everything that goes out. In draft mode a post only shows what would have happened. */
@Injectable()
export class MaPublishService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: MaConfigService,
    private readonly jobs: MaJobsService,
    private readonly library: MaLibraryService,
    private readonly studio: MaStudioService,
  ) {}

  onModuleInit() {
    this.jobs.on<{ postId: string }>(
      'POST',
      (p, ctx) => this.send(p.postId, ctx),
      async (p, why) => {
        await this.prisma.mkPost.updateMany({
          where: { id: p.postId, status: { in: ['PLANNED', 'PUBLISHING'] } },
          data: { status: 'FAILED', error: why.slice(0, 300) },
        });
        await this.config.event('POST', `A post failed: ${why}`, {
          refId: p.postId,
        });
      },
    );
    this.jobs.on<Record<string, never>>('NUMBERS', () => this.numbers());
  }
  async platforms() {
    const { settings } = await this.config.state();
    return MKT_PLATFORM_KEYS.map((key) => ({
      key,
      label: MKT_PLATFORMS[key].label,
      on: settings.features[featureOf(key)],
      problem: PLATFORMS[key].problem(),
    }));
  }

  async calendar(from: string, to: string) {
    const rows = await this.prisma.mkPost.findMany({
      where: {
        at: {
          gte: new Date(dateOnly(from).getTime() - 5.5 * 3600_000),
          lt: new Date(dateOnly(to).getTime() + 18.5 * 3600_000),
        },
      },
      orderBy: { at: 'asc' },
      take: 500,
      include: {
        content: {
          select: {
            title: true,
            language: true,
            pillar: true,
            hook: true,
            city: true,
            state: true,
          },
        },
        campaign: { select: { name: true, status: true } },
      },
    });
    return rows.map((r) => ({ ...r, pendingId: undefined }));
  }

  /** Why this may not be published now. Asked when planning and again right before sending. */
  private async gate(
    c: MkContent,
    platform: MktPlatform,
    version: number,
    campaignId: string | null,
  ): Promise<string | null> {
    if (
      c.state !== 'APPROVED' ||
      c.approvedVersion !== version ||
      c.version !== version
    )
      return 'This version is not approved';
    const script = mktScriptSchema.parse(c.script);
    const [problems, last] = await Promise.all([
      this.studio.scriptProblems(script),
      this.prisma.mkReview.findFirst({
        where: { contentId: c.id, version },
        orderBy: { createdAt: 'desc' },
        select: { result: true },
      }),
    ]);
    if (problems.length)
      return `The content is no longer allowed: ${problems[0]}`;
    const gates = (
      last?.result as { gates?: Record<string, { ok: boolean }> } | undefined
    )?.gates;
    if (!gates || Object.values(gates).some((g) => !g.ok))
      return 'The review has an open point';
    if (campaignId) {
      const k = await this.prisma.mkCampaign.findUnique({
        where: { id: campaignId },
      });
      if (!k || k.status !== 'RUNNING') return 'The campaign is not running';
    }
    return mktClaimProblems(
      [captionFor(script, platform, '')],
      await this.config.claims(),
    ).length
      ? 'The caption has a claim that is not allowed'
      : null;
  }
  async schedule(
    w: z.infer<typeof mktScheduleSchema>,
    actorUserId: string | null,
  ) {
    await this.config.assertOn('calendar');
    const at = new Date(w.at);
    if (at.getTime() < Date.now() - 5 * 60_000)
      throw maConflict('This time has passed.');
    const c = await this.studio.content(w.contentId);
    if (c.state !== 'APPROVED')
      throw maConflict(
        'Approve the video first. Nothing is planned without an approval.',
      );
    if (
      w.campaignId &&
      !(await this.prisma.mkCampaign.findUnique({
        where: { id: w.campaignId },
        select: { id: true },
      }))
    )
      throw maNotFound('Campaign');
    const { settings } = await this.config.state();
    const [script, brand, renders] = [
      mktScriptSchema.parse(c.script),
      await this.config.brand(),
      await this.prisma.mkRender.findMany({
        where: { contentId: c.id, version: c.version },
      }),
    ];
    const made: MkPost[] = [];
    for (const p of [...new Set(w.platforms)]) {
      const m = MKT_PLATFORMS[p];
      if (!settings.features[featureOf(p)])
        throw maConflict(`${m.label} is switched off in the settings.`);
      const render = (m.ratios as readonly string[]).flatMap((r) =>
        renders.filter((x) => x.ratio === r),
      )[0];
      if (!render)
        throw maConflict(
          `${m.label} needs one of these shapes: ${m.ratios.join(', ')}.`,
        );
      if (render.seconds > m.maxSeconds)
        throw maConflict(`${m.label} takes at most ${m.maxSeconds} seconds.`);
      if (
        await this.prisma.mkPost.findFirst({
          where: {
            contentId: c.id,
            platform: p,
            version: c.version,
            status: { in: ['PLANNED', 'PUBLISHING', 'PUBLISHED', 'MANUAL'] },
          },
          select: { id: true },
        })
      )
        throw maConflict(
          `This video is already planned or published on ${m.label}.`,
        );
      const code = newCode();
      const s: MktScript = w.cta
        ? {
            ...script,
            cta: { kind: w.cta, text: MKT_CTAS[w.cta].say[script.language] },
          }
        : script;
      made.push(
        await this.prisma.mkPost.create({
          data: {
            contentId: c.id,
            campaignId: w.campaignId ?? null,
            platform: p,
            version: c.version,
            ratio: render.ratio,
            caption: captionFor(s, p, goUrl(brand.site, code)),
            code,
            at,
            createdBy: actorUserId,
          },
        }),
      );
    }
    for (const p of made) await this.queue(p);
    await this.config.event(
      'CALENDAR',
      `Planned: ${c.title} on ${made.map((p) => MKT_PLATFORMS[p.platform as MktPlatform].label).join(', ')}`,
      { refId: c.id, actorUserId },
    );
    return made;
  }
  private queue = (p: Pick<MkPost, 'id' | 'at'>, again = '') =>
    this.jobs.add({
      kind: 'POST',
      key: `post:${p.id}:${p.at.getTime()}${again}`,
      payload: { postId: p.id },
      runAt: p.at,
    });

  async act(
    id: string,
    a: z.infer<typeof mktPostActionSchema>,
    actorUserId: string,
  ) {
    const p = await this.prisma.mkPost.findUnique({ where: { id } });
    if (!p) throw maNotFound('Post');
    const name = MKT_PLATFORMS[p.platform as MktPlatform].label;
    const move = async (
      from: string[],
      data: Prisma.MkPostUpdateManyMutationInput,
      no: string,
    ) => {
      if (
        !(
          await this.prisma.mkPost.updateMany({
            where: { id, status: { in: from } },
            data,
          })
        ).count
      )
        throw maConflict(no);
    };
    if (a.action === 'cancel')
      await move(
        ['PLANNED', 'MANUAL', 'FAILED'],
        { status: 'CANCELLED' },
        'This post cannot be cancelled any more.',
      );
    else if (a.action === 'move') {
      const at = new Date(a.at);
      if (at.getTime() < Date.now()) throw maConflict('This time has passed.');
      await move(['PLANNED'], { at }, 'Only a planned post can be moved.');
      await this.jobs.cancel(
        { kind: 'POST', payload: { path: ['postId'], equals: id } },
        'Moved',
      );
      await this.queue({ id, at });
    } else if (a.action === 'retry') {
      await move(
        ['FAILED', 'SIMULATED'],
        { status: 'PLANNED', at: new Date(), error: null },
        'Only a failed or simulated post can be tried again.',
      );
      await this.queue({ id, at: new Date() }, ':again');
    } else if (a.action === 'done')
      await move(
        ['MANUAL', 'FAILED'],
        {
          status: 'PUBLISHED',
          url: a.url,
          publishedAt: new Date(),
          error: null,
        },
        'This post does not wait for a person.',
      );
    else {
      // Taking it off the platform stays a person's step; here it stops counting and leaves our own page.
      await move(
        ['PUBLISHED', 'SIMULATED', 'CANCELLED', 'FAILED', 'MANUAL'],
        { status: 'CANCELLED', error: 'Removed by a person' },
        'This post is still planned. Cancel it instead.',
      );
    }
    await this.config.event('POST', `${name}: ${a.action}`, {
      refId: id,
      actorUserId,
      data: a,
    });
    return this.prisma.mkPost.findUnique({ where: { id } });
  }

  private async send(id: string, ctx: JobContext) {
    const p = await this.prisma.mkPost.findUnique({
      where: { id },
      include: { content: true },
    });
    if (!p || !['PLANNED', 'PUBLISHING'].includes(p.status)) return;
    if (p.at.getTime() > Date.now() + 60_000)
      throw new LaterError(p.at, 'Moved');
    const platform = p.platform as MktPlatform;
    const set = (
      data: Prisma.MkPostUpdateManyMutationInput,
      from = ['PLANNED', 'PUBLISHING'],
    ) =>
      this.prisma.mkPost.updateMany({
        where: { id, status: { in: from } },
        data,
      });
    const off = await this.config.blocked(featureOf(platform));
    if (off) throw new LaterError(minutes(30), off);
    const why = await this.gate(p.content, platform, p.version, p.campaignId);
    if (why === 'The campaign is not running')
      throw new LaterError(minutes(60), why);
    if (why) {
      await set({ status: 'FAILED', error: why.slice(0, 300) });
      return void (await this.config.event('POST', `Held back: ${why}`, {
        refId: id,
      }));
    }
    const { mode } = await this.config.state();
    if (mode !== 'LIVE') {
      await set({ status: 'SIMULATED', error: null });
      return void (await this.config.event(
        'POST',
        `Draft mode: "${p.content.title}" would now be on ${MKT_PLATFORMS[platform].label}`,
        { refId: id },
      ));
    }
    const adapter = PLATFORMS[platform];
    const problem = adapter.problem();
    if (problem) {
      await set({ status: 'MANUAL', error: problem.slice(0, 300) });
      return void (await this.config.event(
        'POST',
        `${MKT_PLATFORMS[platform].label}: publish by hand. ${problem}`,
        { refId: id },
      ));
    }
    const r = await this.prisma.mkRender.findUnique({
      where: {
        contentId_version_ratio: {
          contentId: p.contentId,
          version: p.version,
          ratio: p.ratio as MktRatio,
        },
      },
    });
    if (!r)
      return void (await set({
        status: 'FAILED',
        error: 'The file is missing',
      }));
    if (!(await set({ status: 'PUBLISHING', error: null })).count) return;
    const open = (key: string) =>
      `${apiOrigin()}/api/v1/${AI_STUDIO_PATHS.files}/${fileToken(key)}`;
    const script = mktScriptSchema.parse(p.content.script);
    try {
      const sent = await adapter.publish(
        {
          caption: p.caption,
          title: p.content.title,
          hashtags: script.hashtags,
          videoUrl: r.storageKey.endsWith('.mp4') ? open(r.storageKey) : null,
          coverUrl: open(r.coverKey),
          file: async () => {
            const b = await this.library.bytes({ storageKey: r.storageKey });
            if (!b) throw new PlatformRefused('The file is missing.');
            return b;
          },
          seconds: r.seconds,
          kind: p.content.kind as 'REEL' | 'GRAPHIC',
          aiMade: true,
          pendingId: p.pendingId,
          onPending: async (pendingId) =>
            void (await this.prisma.mkPost.update({
              where: { id },
              data: { pendingId },
            })),
        },
        ctx.signal,
      );
      if (sent.state === 'WAIT')
        throw new LaterError(
          new Date(Date.now() + sent.seconds * 1000),
          'The platform is still reading the file',
        );
      await set({
        status: 'PUBLISHED',
        externalId: sent.externalId,
        url:
          sent.url ??
          (platform === 'WEBSITE'
            ? `${(await this.config.brand()).site}/salon-stories`
            : null),
        publishedAt: new Date(),
        pendingId: null,
      });
      await this.config.event(
        'POST',
        `Published on ${MKT_PLATFORMS[platform].label}: ${p.content.title}`,
        { refId: id },
      );
    } catch (e) {
      if (e instanceof PlatformUnsure || e instanceof PlatformRefused) {
        await set({
          status: 'FAILED',
          error:
            `${e.message}${e instanceof PlatformUnsure ? ' Look at the account before trying again: it may already be online.' : ''}`.slice(
              0,
              300,
            ),
        });
        return void (await this.config.event(
          'POST',
          `${MKT_PLATFORMS[platform].label}: ${e.message}`,
          { refId: id },
        ));
      }
      throw e;
    }
  }

  /** The daily look at the numbers. What a platform does not tell stays empty, never zero. */
  async numbers() {
    const rows = await this.prisma.mkPost.findMany({
      where: {
        status: 'PUBLISHED',
        externalId: { not: null },
        publishedAt: { gte: new Date(Date.now() - 60 * 86_400_000) },
      },
      take: 300,
    });
    const day = dateOnly(indiaDay());
    let failed = 0;
    for (const p of rows) {
      const a = PLATFORMS[p.platform as MktPlatform];
      if (
        !a.numbers ||
        a.problem() ||
        (await this.config.blocked(featureOf(p.platform)))
      )
        continue;
      try {
        const n = await a.numbers(p.externalId!);
        await this.prisma.mkMetric.upsert({
          where: { postId_day: { postId: p.id, day } },
          create: { postId: p.id, day, source: 'PROVIDER', ...n },
          update: { source: 'PROVIDER', ...n },
        });
      } catch {
        failed++;
      }
    }
    if (rows.length)
      await this.config.event(
        'NUMBERS',
        `Read the numbers of ${rows.length - failed} posts${failed ? `, ${failed} failed` : ''}`,
      );
  }
  /** Films shown on FastQue's own page. Public, so only what is published there. */
  async stories() {
    if (await this.config.blocked('website')) return [];
    const rows = await this.prisma.mkPost.findMany({
      where: {
        platform: 'WEBSITE',
        status: 'PUBLISHED',
        content: { state: 'APPROVED' },
      },
      orderBy: { publishedAt: 'desc' },
      take: 24,
      include: {
        content: {
          select: {
            title: true,
            language: true,
            hook: true,
            version: true,
            renders: {
              select: {
                version: true,
                ratio: true,
                storageKey: true,
                coverKey: true,
                seconds: true,
                timeline: true,
              },
            },
          },
        },
      },
    });
    return rows.flatMap((p) => {
      const r = p.content.renders.find(
        (x) => x.version === p.version && x.ratio === p.ratio,
      );
      return r
        ? [
            {
              code: p.code,
              title: p.content.title,
              hook: p.content.hook,
              language: p.content.language,
              seconds: r.seconds,
              cover: fileToken(r.coverKey),
              video: r.storageKey.endsWith('.mp4')
                ? fileToken(r.storageKey)
                : null,
              transcript: (
                (r.timeline as { lines?: Array<{ text: string }> }).lines ?? []
              )
                .map((l) => l.text)
                .join(' '),
            },
          ]
        : [];
    });
  }
  /** Finds good times: the planned hour of each platform on the first free day. */
  async plan(contentId: string, day: string): Promise<number> {
    const { settings: s } = await this.config.state();
    const c = await this.studio.content(contentId);
    if (c.state !== 'APPROVED' || !s.features.calendar) return 0;
    let n = 0;
    for (const p of MKT_PLATFORM_KEYS) {
      if (p === 'WHATSAPP' || !s.features[featureOf(p)]) continue;
      const at = new Date(
        dateOnly(day).getTime() + (s.postHour[p] - 5.5) * 3600_000,
      );
      if (at.getTime() < Date.now()) at.setTime(at.getTime() + 86_400_000);
      n += await this.schedule(
        { contentId, platforms: [p], at: at.toISOString() },
        null,
      ).then(
        () => 1,
        () => 0,
      );
    }
    return n;
  }
}
