import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { MkAd, MkCampaign, Prisma } from '@prisma/client';
import {
  AI_STUDIO_PATHS,
  MKT_CTAS,
  MKT_EMOTIONS,
  MKT_FORMATS,
  MKT_LANGUAGE_NAMES,
  MKT_PERSONAS,
  MKT_PILLARS,
  MKT_PLATFORMS,
  mktCompare,
  mktScriptSchema,
  type MktAnalyticsQuery,
  type MktCampaignInput,
  type MktCta,
  type MktMetricInput,
  type MktPillar,
  type MktPlatform,
  type MktSettings,
} from '@barbercue/shared';
import type { z } from 'zod';
import type {
  mktAdActionSchema,
  mktAdSchema,
  mktCampaignActionSchema,
  mktExperimentSchema,
} from '@barbercue/shared';
import { fileToken } from '../ai-studio/file-token';
import { dateOnly, indiaDay } from '../growth/growth-support';
import { PrismaService } from '../prisma/prisma.service';
import { adMaker } from './ads';
import { MaConfigService } from './ma-config.service';
import { MaJobsService } from './ma-jobs.service';
import { MaPublishService, captionFor } from './ma-publish.service';
import { goUrl } from './ma-studio.service';
import { json, maConflict, maNotFound, newCode, usd } from './ma-support';
import { apiOrigin } from './platforms';

const DAY = 86_400_000;
const FIELDS = [
  'views',
  'reach',
  'impressions',
  'likes',
  'comments',
  'shares',
  'saves',
  'profileVisits',
  'follows',
] as const;
type Field = (typeof FIELDS)[number];
interface Sum {
  posts: number;
  clicks: number;
  leads: number;
  qualified: number;
  onboarded: number;
  activated: number;
  watch: { sum: number; weight: number };
  finished: { sum: number; weight: number };
  n: Partial<Record<Field, number>>;
}
const empty = (): Sum => ({
  posts: 0,
  clicks: 0,
  leads: 0,
  qualified: 0,
  onboarded: 0,
  activated: 0,
  watch: { sum: 0, weight: 0 },
  finished: { sum: 0, weight: 0 },
  n: {},
});
const DIMENSIONS = {
  pillar: MKT_PILLARS,
  format: MKT_FORMATS,
  language: MKT_LANGUAGE_NAMES,
  persona: MKT_PERSONAS,
  emotion: MKT_EMOTIONS,
} as const;
const nameOf = (dim: string, key: string) => {
  const v = (
    DIMENSIONS as Record<string, Record<string, string | { label: string }>>
  )[dim]?.[key];
  return typeof v === 'string' ? v : (v?.label ?? key);
};

/** Campaigns, paid adverts, comparisons, results and what follows from them. */
@Injectable()
export class MaGrowthService implements OnModuleInit {
  private readonly logger = new Logger('MarketingAgentGrowth');
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: MaConfigService,
    private readonly jobs: MaJobsService,
    private readonly publish: MaPublishService,
  ) {}
  onModuleInit() {
    this.jobs.on<Record<string, never>>('ADS', () => this.watchAds());
  }

  // ---------- Campaigns ----------

  async campaigns() {
    const rows = await this.prisma.mkCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        posts: { select: { status: true, code: true } },
        ads: { select: { spentMicroUsd: true, status: true, code: true } },
      },
    });
    const codes = rows.flatMap((c) =>
      [...c.posts, ...c.ads].map((x) => x.code),
    );
    const [clicks, touches] = await Promise.all([
      this.prisma.mkClick.groupBy({
        by: ['code'],
        where: { code: { in: codes } },
        _sum: { count: true },
      }),
      this.prisma.mkTouch.groupBy({
        by: ['code'],
        where: { code: { in: codes } },
        _count: true,
      }),
    ]);
    return rows.map(({ posts, ads, ...c }) => {
      const mine = new Set([...posts, ...ads].map((x) => x.code));
      return {
        ...c,
        posts: posts.length,
        published: posts.filter((p) => p.status === 'PUBLISHED').length,
        ads: ads.length,
        spentUsd: usd(ads.reduce((n, a) => n + a.spentMicroUsd, 0n)),
        clicks: clicks
          .filter((x) => mine.has(x.code))
          .reduce((n, x) => n + (x._sum.count ?? 0), 0),
        leads: touches
          .filter((x) => mine.has(x.code))
          .reduce((n, x) => n + x._count, 0),
      };
    });
  }
  /** Its videos are spread evenly over the campaign, one a day at most, and wait until it is approved. */
  async createCampaign(w: MktCampaignInput, actorUserId: string) {
    const { contentIds, ...data } = w;
    if (new Date(w.endsAt).getTime() < Date.now())
      throw maConflict('The end of this campaign has passed.');
    const contents = await this.prisma.mkContent.findMany({
      where: { id: { in: contentIds } },
      select: { id: true, title: true, state: true },
    });
    const open = contents.find((c) => c.state !== 'APPROVED');
    if (contents.length !== new Set(contentIds).size) throw maNotFound('Video');
    if (open) throw maConflict(`Approve "${open.title}" first.`);
    const c = await this.prisma.mkCampaign.create({
      data: { ...data, createdBy: actorUserId },
    });
    const { settings: s } = await this.config.state();
    const from = Math.max(
      new Date(w.startsAt).getTime(),
      Date.now() + 10 * 60_000,
    );
    const gap = Math.max(
      DAY,
      (new Date(w.endsAt).getTime() - from) / Math.max(1, contents.length),
    );
    const notes: string[] = [];
    for (const [i, x] of contents.entries())
      for (const p of w.platforms) {
        const day = indiaDay(new Date(from + i * gap));
        const at = new Date(
          Math.max(
            from,
            dateOnly(day).getTime() + (s.postHour[p] - 5.5) * 3_600_000,
          ),
        );
        if (at > new Date(w.endsAt))
          notes.push(`"${x.title}" does not fit before the end.`);
        else
          await this.publish
            .schedule(
              {
                contentId: x.id,
                platforms: [p],
                at: at.toISOString(),
                campaignId: c.id,
                cta: w.cta,
              },
              actorUserId,
            )
            .catch((e: unknown) =>
              notes.push(
                `"${x.title}" on ${MKT_PLATFORMS[p].label}: ${e instanceof Error ? e.message : 'not possible'}`,
              ),
            );
      }
    await this.config.event('CAMPAIGN', `Campaign drafted: ${w.name}`, {
      refId: c.id,
      actorUserId,
    });
    return { ...c, notes: [...new Set(notes)] };
  }
  async actCampaign(
    id: string,
    a: z.infer<typeof mktCampaignActionSchema>,
    actorUserId: string,
  ): Promise<MkCampaign> {
    const c = await this.prisma.mkCampaign.findUnique({ where: { id } });
    if (!c) throw maNotFound('Campaign');
    const [from, to] = (
      {
        approve: [['DRAFT'], 'RUNNING'],
        pause: [['RUNNING'], 'PAUSED'],
        resume: [['PAUSED'], 'RUNNING'],
        finish: [['RUNNING', 'PAUSED', 'DRAFT'], 'FINISHED'],
      } as const
    )[a.action];
    if (to === 'RUNNING' && c.endsAt < new Date())
      throw maConflict('The end of this campaign has passed.');
    const n = await this.prisma.mkCampaign.updateMany({
      where: { id, status: { in: [...from] } },
      data: {
        status: to,
        ...(a.action === 'approve'
          ? { approvedBy: actorUserId, approvedAt: new Date() }
          : {}),
      },
    });
    if (!n.count)
      throw maConflict(
        `This is not possible while the campaign is ${c.status.toLowerCase()}.`,
      );
    if (to !== 'RUNNING')
      await this.pauseAds(
        { campaignId: id },
        to === 'FINISHED' ? 'STOPPED' : 'PAUSED',
        `Campaign ${to.toLowerCase()}`,
      );
    if (to === 'FINISHED')
      await this.prisma.mkPost.updateMany({
        where: { campaignId: id, status: 'PLANNED' },
        data: { status: 'CANCELLED', error: 'The campaign was finished' },
      });
    if (to === 'RUNNING') {
      // What waited for the campaign goes on now, not at the next hourly look.
      const posts = await this.prisma.mkPost.findMany({
        where: { campaignId: id, status: 'PLANNED', at: { lte: new Date() } },
        select: { id: true },
      });
      for (const p of posts)
        await this.prisma.mkJob.updateMany({
          where: {
            kind: 'POST',
            status: 'PENDING',
            payload: { path: ['postId'], equals: p.id },
          },
          data: { runAt: new Date() },
        });
      if (posts.length) void this.jobs.drain();
    }
    await this.config.event('CAMPAIGN', `Campaign ${a.action}: ${c.name}`, {
      refId: id,
      actorUserId,
    });
    return this.prisma.mkCampaign.findUniqueOrThrow({ where: { id } });
  }

  // ---------- Paid adverts ----------

  async ads() {
    const rows = await this.prisma.mkAd.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { campaign: { select: { name: true, status: true } } },
    });
    const [contents, clicks, touches, brand] = await Promise.all([
      this.prisma.mkContent.findMany({
        where: { id: { in: rows.map((r) => r.contentId) } },
        select: { id: true, title: true },
      }),
      this.prisma.mkClick.groupBy({
        by: ['code'],
        where: { code: { in: rows.map((r) => r.code) } },
        _sum: { count: true },
      }),
      this.prisma.mkTouch.groupBy({
        by: ['code'],
        where: { code: { in: rows.map((r) => r.code) } },
        _count: true,
      }),
      this.config.brand(),
    ]);
    return rows.map((r) => ({
      ...r,
      spentMicroUsd: undefined,
      spentUsd: usd(r.spentMicroUsd),
      title: contents.find((c) => c.id === r.contentId)?.title ?? null,
      link: goUrl(brand.site, r.code),
      problem: adMaker(r).problem(),
      clicks: clicks.find((c) => c.code === r.code)?._sum.count ?? 0,
      leads: touches.find((c) => c.code === r.code)?._count ?? 0,
    }));
  }
  async proposeAd(w: z.infer<typeof mktAdSchema>, actorUserId: string) {
    if (w.dailyBudgetUsd > w.totalBudgetUsd)
      throw maConflict('A day cannot cost more than the whole advert.');
    const [k, c] = await Promise.all([
      this.prisma.mkCampaign.findUnique({ where: { id: w.campaignId } }),
      this.prisma.mkContent.findUnique({ where: { id: w.contentId } }),
    ]);
    if (!k) throw maNotFound('Campaign');
    if (!c) throw maNotFound('Video');
    if (c.state !== 'APPROVED')
      throw maConflict('Only an approved video can become an advert.');
    const ad = await this.prisma.mkAd.create({
      data: { ...w, code: newCode(), createdBy: actorUserId },
    });
    await this.config.event(
      'AD',
      `Advert proposed: ${c.title}, US$${w.dailyBudgetUsd} a day, US$${w.totalBudgetUsd} in all`,
      { refId: ad.id, actorUserId },
    );
    return { ...ad, spentMicroUsd: 0 };
  }
  /** Every money limit at once: day, month and campaign. Asked again right before money can flow. */
  private async adRoom(
    ad: MkAd,
    campaign: MkCampaign,
    s: MktSettings,
  ): Promise<string | null> {
    const others = (
      await this.prisma.mkAd.findMany({
        where: { status: 'RUNNING', id: { not: ad.id } },
        select: {
          dailyBudgetUsd: true,
          totalBudgetUsd: true,
          spentMicroUsd: true,
          campaignId: true,
        },
      })
    ).map((o) => ({
      ...o,
      open: Math.max(0, o.totalBudgetUsd - usd(o.spentMicroUsd)),
    }));
    const month = (await this.config.spent({ kind: 'AD' })).month.micro / 1e6;
    const left = Math.max(0, ad.totalBudgetUsd - usd(ad.spentMicroUsd));
    if (
      others.reduce((n, o) => n + o.dailyBudgetUsd, ad.dailyBudgetUsd) >
      s.adDailyUsd
    )
      return `The daily limit for adverts is US$${s.adDailyUsd}`;
    if (month + others.reduce((n, o) => n + o.open, left) > s.adMonthlyUsd)
      return `The monthly limit for adverts is US$${s.adMonthlyUsd}`;
    const used = await this.prisma.mkAd.aggregate({
      where: { campaignId: campaign.id, id: { not: ad.id } },
      _sum: { spentMicroUsd: true },
    });
    if (
      usd(used._sum.spentMicroUsd ?? 0n) +
        others
          .filter((o) => o.campaignId === campaign.id)
          .reduce((n, o) => n + o.open, ad.totalBudgetUsd) >
      campaign.budgetUsd
    )
      return `The campaign's budget is US$${campaign.budgetUsd}`;
    return null;
  }
  async actAd(
    id: string,
    a: z.infer<typeof mktAdActionSchema>,
    actorUserId: string,
  ) {
    const ad = await this.prisma.mkAd.findUnique({
      where: { id },
      include: { campaign: true },
    });
    if (!ad) throw maNotFound('Advert');
    const event = (t: string) =>
      this.config.event('AD', t, { refId: id, actorUserId });
    if (a.action === 'approve') {
      const n = await this.prisma.mkAd.updateMany({
        where: { id, status: 'PROPOSED' },
        data: {
          status: 'APPROVED',
          approvedBy: actorUserId,
          approvedAt: new Date(),
        },
      });
      if (!n.count) throw maConflict('Only a proposed advert can be approved.');
      await event('Advert approved. It costs nothing until it is started.');
    } else if (a.action === 'pause' || a.action === 'stop') {
      if (
        !['RUNNING', 'PAUSED', 'APPROVED', 'PROPOSED', 'FAILED'].includes(
          ad.status,
        ) ||
        (a.action === 'pause' && ad.status !== 'RUNNING')
      )
        throw maConflict('This advert does not run.');
      if (ad.status === 'RUNNING')
        await this.pauseAds(
          { id },
          a.action === 'stop' ? 'STOPPED' : 'PAUSED',
          'By a person',
        );
      else
        await this.prisma.mkAd.update({
          where: { id },
          data: { status: 'STOPPED', statusReason: 'By a person' },
        });
      await event(`Advert ${a.action === 'stop' ? 'stopped' : 'paused'}`);
    } else {
      await this.config.assertOn('paidAds');
      const { settings: s, mode } = await this.config.state();
      if (mode !== 'LIVE') throw maConflict('Adverts run only in live mode.');
      if (ad.status !== (a.action === 'launch' ? 'APPROVED' : 'PAUSED'))
        throw maConflict(
          a.action === 'launch'
            ? 'Approve this advert first.'
            : 'This advert is not paused.',
        );
      if (!ad.approvedBy) throw maConflict('Nobody has approved this advert.');
      if (ad.campaign.status !== 'RUNNING')
        throw maConflict('The campaign is not running.');
      const maker = adMaker(ad);
      const problem =
        maker.problem() ?? (await this.adRoom(ad, ad.campaign, s));
      if (problem) throw maConflict(`${problem}.`);
      const c = await this.prisma.mkContent.findUnique({
        where: { id: ad.contentId },
        include: { renders: true },
      });
      const r =
        c?.renders.find(
          (x) => x.version === c.approvedVersion && x.ratio === '9:16',
        ) ?? c?.renders.find((x) => x.version === c?.approvedVersion);
      if (!c || c.state !== 'APPROVED' || !r || !r.storageKey.endsWith('.mp4'))
        throw maConflict('The video of this advert is no longer approved.');
      // Marked as running before the first call: two clicks can never buy the same advert twice.
      const mine = await this.prisma.mkAd.updateMany({
        where: { id, status: ad.status },
        data: {
          status: 'RUNNING',
          statusReason: null,
          startedAt: ad.startedAt ?? new Date(),
        },
      });
      if (!mine.count) throw maConflict('Somebody else changed this advert.');
      let ext = ad.externalId;
      try {
        if (!ext) {
          const script = mktScriptSchema.parse(c.script);
          const open = (key: string) =>
            `${apiOrigin()}/api/v1/${AI_STUDIO_PATHS.files}/${fileToken(key)}`;
          const link = goUrl((await this.config.brand()).site, ad.code);
          ext = await maker.create({
            name: `FastQue ${ad.code} ${c.title}`.slice(0, 120),
            link,
            message: captionFor(script, 'FACEBOOK', link),
            title: script.cover,
            videoUrl: open(r.storageKey),
            coverUrl: open(r.coverKey),
            dailyBudgetUsd: ad.dailyBudgetUsd,
            endsAt: new Date(Date.now() + ad.days * DAY),
            usdToInr: s.prices.usdToInr,
          });
          await this.prisma.mkAd.update({
            where: { id },
            data: { externalId: ext },
          });
        }
        await maker.set(ext, true);
        await event(`Advert started: US$${ad.dailyBudgetUsd} a day`);
      } catch (e) {
        const reason = (e instanceof Error ? e.message : 'error').slice(0, 300);
        // It may already be on at the provider. Only a confirmed "off" lets it count as failed; otherwise it stays watched.
        const off =
          !ext ||
          (await maker.set(ext, false).then(
            () => true,
            () => false,
          ));
        await this.prisma.mkAd.update({
          where: { id },
          data: {
            status: off ? 'FAILED' : 'RUNNING',
            statusReason:
              `${off ? '' : 'MAY BE RUNNING, look at the provider: '}${reason}`.slice(
                0,
                300,
              ),
          },
        });
        await event(`Advert could not be started: ${reason}`);
        throw maConflict(reason);
      }
    }
    return this.prisma.mkAd
      .findUniqueOrThrow({ where: { id } })
      .then((x) => ({ ...x, spentMicroUsd: Number(x.spentMicroUsd) }));
  }
  /** Switches adverts off at the provider. If that fails, the reason says so loudly; the next look, or pressing stop again, tries again. */
  async pauseAds(
    where: Prisma.MkAdWhereInput,
    to: 'PAUSED' | 'STOPPED',
    reason: string,
  ) {
    const failed: string[] = [];
    for (const ad of await this.prisma.mkAd.findMany({
      where: { AND: [where, { status: 'RUNNING' }] },
    })) {
      try {
        if (ad.externalId) await adMaker(ad).set(ad.externalId, false);
        await this.prisma.mkAd.update({
          where: { id: ad.id },
          data: { status: to, statusReason: reason.slice(0, 300) },
        });
      } catch (e) {
        failed.push(ad.code);
        await this.prisma.mkAd.update({
          where: { id: ad.id },
          data: {
            statusReason:
              `COULD NOT BE PAUSED, pause it at the provider: ${e instanceof Error ? e.message : 'error'}`.slice(
                0,
                300,
              ),
          },
        });
        await this.config.event(
          'AD',
          `Advert ${ad.code} could not be paused. Pause it at the provider yourself.`,
          { refId: ad.id },
        );
      }
    }
    return failed;
  }
  /** Reads what was spent and stops what is over its limit or its time. */
  async watchAds() {
    const { settings: s, stopped } = await this.config.state();
    for (const ad of await this.prisma.mkAd.findMany({
      where: { status: 'RUNNING', externalId: { not: null } },
      include: { campaign: true },
    })) {
      try {
        const r = await adMaker(ad).spend(ad.externalId!, s.prices.usdToInr);
        const more = BigInt(r.microUsd) - ad.spentMicroUsd;
        if (more > 0n)
          await this.prisma.$transaction([
            this.prisma.mkUsage.create({
              data: {
                kind: 'AD',
                provider: ad.network.toLowerCase(),
                contentId: ad.contentId,
                units: r.clicks,
                costMicroUsd: more,
                actual: true,
              },
            }),
            this.prisma.mkAd.update({
              where: { id: ad.id },
              data: {
                spentMicroUsd: BigInt(r.microUsd),
                results: json({
                  impressions: r.impressions,
                  clicks: r.clicks,
                  at: new Date().toISOString(),
                }),
              },
            }),
          ]);
        ad.spentMicroUsd = BigInt(r.microUsd);
      } catch (e) {
        this.logger.warn(
          `Advert ${ad.code}: ${e instanceof Error ? e.message : 'error'}`,
        );
      }
      const spent = usd(ad.spentMicroUsd);
      const why =
        stopped || !s.features.paidAds || !s.features.master
          ? 'Paid adverts are switched off'
          : spent >= ad.totalBudgetUsd
            ? 'The budget is used up'
            : ad.startedAt &&
                Date.now() > ad.startedAt.getTime() + ad.days * DAY
              ? 'The time is over'
              : ad.campaign.status !== 'RUNNING'
                ? 'The campaign does not run'
                : (await this.config.spent({ kind: 'AD' })).month.micro / 1e6 >=
                    s.adMonthlyUsd
                  ? 'The monthly limit is reached'
                  : null;
      if (why) await this.pauseAds({ id: ad.id }, 'STOPPED', why);
    }
  }

  // ---------- Results ----------

  async addMetric(m: MktMetricInput, actorUserId: string) {
    const { postId, ...n } = m;
    const p = await this.prisma.mkPost.findUnique({
      where: { id: postId },
      select: { status: true },
    });
    if (!p || p.status !== 'PUBLISHED')
      throw maConflict('Numbers can be entered for published posts only.');
    const day = dateOnly(indiaDay());
    await this.prisma.mkMetric.upsert({
      where: { postId_day: { postId, day } },
      create: { postId, day, source: 'PERSON', ...n },
      update: { source: 'PERSON', ...n },
    });
    await this.config.event(
      'NUMBERS',
      `Numbers entered by a person: ${m.views} views`,
      { refId: postId, actorUserId },
    );
    return { ok: true };
  }
  /** One row per published post with everything known about it. The newest numbers count; platforms give totals. */
  private async rows(q: Partial<MktAnalyticsQuery> & { days: number }) {
    const since = new Date(Date.now() - q.days * DAY);
    const posts = await this.prisma.mkPost.findMany({
      where: {
        status: 'PUBLISHED',
        publishedAt: { gte: since },
        platform: q.platform,
        campaignId: q.campaignId,
        content: {
          city: q.city,
          language: q.language,
          pillar: q.pillar,
          seriesKey: q.series,
          persona: q.persona,
          format: q.format,
          cta: q.cta,
        },
      },
      take: 3000,
      include: {
        metrics: { orderBy: { day: 'desc' }, take: 1 },
        content: {
          select: {
            id: true,
            code: true,
            title: true,
            pillar: true,
            format: true,
            language: true,
            persona: true,
            emotion: true,
            cta: true,
            city: true,
            seriesKey: true,
          },
        },
      },
    });
    // The code inside a video belongs to all its posts together: it is counted once, with the first of them.
    const first = new Map<string, string>();
    for (const p of [...posts].reverse()) first.set(p.contentId, p.id);
    const codes = posts.flatMap((p) => [p.code, p.content.code]);
    const [clicks, touches] = await Promise.all([
      this.prisma.mkClick.groupBy({
        by: ['code'],
        where: { code: { in: codes } },
        _sum: { count: true },
      }),
      this.prisma.mkTouch.findMany({
        where: { code: { in: codes } },
        select: { code: true, prospectId: true, saLeadId: true, id: true },
      }),
    ]);
    const leads = await this.prisma.saLead.findMany({
      where: {
        simulated: false,
        OR: [
          {
            id: {
              in: touches.flatMap((t) => (t.saLeadId ? [t.saLeadId] : [])),
            },
          },
          {
            prospectId: {
              in: touches.flatMap((t) => (t.prospectId ? [t.prospectId] : [])),
            },
          },
        ],
      },
      select: {
        id: true,
        prospectId: true,
        qualifiedAt: true,
        onboardedAt: true,
        activatedAt: true,
      },
    });
    return posts.map((p) => {
      const mine = (code: string) =>
        code === p.code ||
        (code === p.content.code && first.get(p.contentId) === p.id);
      const people = [
        ...new Map(
          touches
            .filter((t) => mine(t.code))
            .map((t) => [t.prospectId ?? t.saLeadId ?? t.id, t]),
        ).values(),
      ];
      const found = people.map((t) =>
        leads.find(
          (l) =>
            l.id === t.saLeadId ||
            (!!t.prospectId && l.prospectId === t.prospectId),
        ),
      );
      return {
        post: p,
        content: p.content,
        m: p.metrics[0] ?? null,
        clicks: clicks
          .filter((c) => mine(c.code))
          .reduce((n, c) => n + (c._sum.count ?? 0), 0),
        leads: people.length,
        qualified: found.filter((l) => l?.qualifiedAt).length,
        onboarded: found.filter((l) => l?.onboardedAt).length,
        activated: found.filter((l) => l?.activatedAt).length,
      };
    });
  }
  private add(
    t: Sum,
    r: Awaited<ReturnType<MaGrowthService['rows']>>[number],
  ): Sum {
    t.posts++;
    for (const k of [
      'clicks',
      'leads',
      'qualified',
      'onboarded',
      'activated',
    ] as const)
      t[k] += r[k];
    for (const f of FIELDS)
      if (typeof r.m?.[f] === 'number') t.n[f] = (t.n[f] ?? 0) + r.m[f];
    const views = r.m?.views ?? 0;
    if (typeof r.m?.avgWatchSeconds === 'number' && views)
      t.watch = {
        sum: t.watch.sum + r.m.avgWatchSeconds * views,
        weight: t.watch.weight + views,
      };
    if (typeof r.m?.completionRate === 'number' && views)
      t.finished = {
        sum: t.finished.sum + r.m.completionRate * views,
        weight: t.finished.weight + views,
      };
    return t;
  }
  private show = (t: Sum) => ({
    posts: t.posts,
    clicks: t.clicks,
    leads: t.leads,
    qualified: t.qualified,
    onboarded: t.onboarded,
    activated: t.activated,
    ...Object.fromEntries(FIELDS.map((f) => [f, t.n[f] ?? null])),
    avgWatchSeconds: t.watch.weight
      ? Math.round((10 * t.watch.sum) / t.watch.weight) / 10
      : null,
    completionRate: t.finished.weight
      ? Math.round((1000 * t.finished.sum) / t.finished.weight) / 1000
      : null,
  });
  async analytics(q: MktAnalyticsQuery) {
    const since = new Date(Date.now() - q.days * DAY);
    const rows = await this.rows(q);
    const total = rows.reduce((t, r) => this.add(t, r), empty());
    const by = (
      f: (r: (typeof rows)[number]) => string | null,
      name: (k: string) => string,
    ) => {
      const m = new Map<string, Sum>();
      for (const r of rows) {
        const k = f(r);
        if (k) m.set(k, this.add(m.get(k) ?? empty(), r));
      }
      return [...m]
        .map(([k, t]) => ({ key: k, name: name(k), ...this.show(t) }))
        .sort((a, b) => b.leads - a.leads || b.clicks - a.clicks);
    };
    const contentIds = [...new Set(rows.map((r) => r.content.id))];
    const filtered = Object.keys(q).some(
      (k) => k !== 'days' && q[k as keyof MktAnalyticsQuery] !== undefined,
    );
    const usage = await this.prisma.mkUsage.groupBy({
      by: ['kind', 'actual'],
      where: {
        createdAt: { gte: since },
        ...(filtered ? { contentId: { in: contentIds } } : {}),
      },
      _sum: { costMicroUsd: true },
      _count: true,
    });
    const cost = (f: (u: (typeof usage)[number]) => boolean) =>
      usd(
        usage.filter(f).reduce((n, u) => n + (u._sum.costMicroUsd ?? 0n), 0n),
      );
    const all = cost(() => true);
    const per = (n: number) =>
      n && all ? Math.round((100 * all) / n) / 100 : null;
    return {
      total: this.show(total),
      cost: {
        usd: all,
        measuredUsd: cost((u) => u.actual),
        estimatedUsd: cost((u) => !u.actual),
        adsUsd: cost((u) => u.kind === 'AD'),
        perLead: per(total.leads),
        perQualified: per(total.qualified),
        perOnboarded: per(total.onboarded),
        perActivated: per(total.activated),
      },
      // Said plainly instead of a zero.
      notKnown: [
        'Income from salons that came through marketing is not linked to posts yet.',
        ...(rows.some((r) => !r.m)
          ? [
              `${rows.filter((r) => !r.m).length} published posts have no numbers yet.`,
            ]
          : []),
      ],
      sources: {
        provider: rows.filter((r) => r.m?.source === 'PROVIDER').length,
        person: rows.filter((r) => r.m?.source === 'PERSON').length,
      },
      by: {
        platform: by(
          (r) => r.post.platform,
          (k) => MKT_PLATFORMS[k as MktPlatform].label,
        ),
        pillar: by(
          (r) => r.content.pillar,
          (k) => nameOf('pillar', k),
        ),
        format: by(
          (r) => r.content.format,
          (k) => nameOf('format', k),
        ),
        language: by(
          (r) => r.content.language,
          (k) => nameOf('language', k),
        ),
        persona: by(
          (r) => r.content.persona,
          (k) => nameOf('persona', k),
        ),
        city: by(
          (r) => r.content.city,
          (k) => k,
        ),
        cta: by(
          (r) => r.content.cta,
          (k) => MKT_CTAS[k as MktCta].label,
        ),
        series: by(
          (r) => r.content.seriesKey,
          (k) => k,
        ),
      },
      best: rows
        .map((r) => ({
          postId: r.post.id,
          contentId: r.content.id,
          title: r.content.title,
          platform: r.post.platform,
          url: r.post.url,
          publishedAt: r.post.publishedAt,
          views: r.m?.views ?? null,
          source: r.m?.source ?? null,
          clicks: r.clicks,
          leads: r.leads,
          onboarded: r.onboarded,
        }))
        .sort(
          (a, b) =>
            b.leads - a.leads ||
            b.clicks - a.clicks ||
            (b.views ?? 0) - (a.views ?? 0),
        )
        .slice(0, 30),
    };
  }
  async overview() {
    const month = await this.analytics({ days: 30 });
    const [
      states,
      posts,
      comments,
      dead,
      learnings,
      job,
      events,
      spent,
      ideas,
    ] = await Promise.all([
      this.prisma.mkContent.groupBy({ by: ['state'], _count: true }),
      this.prisma.mkPost.findMany({
        where: { status: { in: ['PLANNED', 'MANUAL'] } },
        orderBy: { at: 'asc' },
        take: 8,
        select: {
          id: true,
          platform: true,
          at: true,
          status: true,
          contentId: true,
          content: { select: { title: true } },
        },
      }),
      this.prisma.mkComment.count({ where: { status: 'ESCALATED' } }),
      this.prisma.mkJob.count({ where: { status: 'DEAD' } }),
      this.prisma.mkLearning.count({ where: { status: 'OPEN' } }),
      this.prisma.mkJob.findFirst({
        where: { lane: 'HEAVY', status: 'RUNNING' },
        select: { progress: true, payload: true },
      }),
      this.prisma.mkEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: { id: true, type: true, summary: true, createdAt: true },
      }),
      this.config.spent({ kind: { not: 'AD' } }),
      this.prisma.mkIdea.groupBy({ by: ['state'], _count: true }),
    ]);
    const { settings: s } = await this.config.state();
    const count = (rows: Array<{ state: string; _count: number }>) =>
      Object.fromEntries(rows.map((r) => [r.state, r._count]));
    return {
      contents: count(states),
      ideas: count(ideas),
      posts,
      comments,
      dead,
      learnings,
      producing: job
        ? {
            progress: job.progress,
            contentId: (job.payload as { contentId?: string }).contentId,
          }
        : null,
      events,
      spent: {
        todayUsd: spent.today.micro / 1e6,
        monthUsd: spent.month.micro / 1e6,
        dailyLimit: s.dailyBudgetUsd,
        monthlyLimit: s.monthlyBudgetUsd,
      },
      month: month.total,
      notKnown: month.notKnown,
    };
  }

  // ---------- Comparisons ----------

  async experiments() {
    const rows = await this.prisma.mkExperiment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return Promise.all(
      rows.map(async (x) => ({
        ...x,
        now: x.status === 'RUNNING' ? await this.judge(x) : null,
      })),
    );
  }
  async createExperiment(
    w: z.infer<typeof mktExperimentSchema>,
    actorUserId: string,
  ) {
    await this.config.assertOn('abTesting');
    const { days, ...data } = w;
    if (new Set(w.contentIds).size !== w.contentIds.length)
      throw maConflict('Choose different videos.');
    if (
      (await this.prisma.mkContent.count({
        where: { id: { in: w.contentIds }, state: 'APPROVED' },
      })) !== w.contentIds.length
    )
      throw maConflict('Only approved videos can be compared.');
    const x = await this.prisma.mkExperiment.create({
      data: {
        ...data,
        endsAt: new Date(Date.now() + days * DAY),
        createdBy: actorUserId,
      },
    });
    await this.config.event('EXPERIMENT', `Comparison started: ${w.name}`, {
      refId: x.id,
      actorUserId,
    });
    return x;
  }
  /** A winner only when it is clearly better than every other one and all were seen often enough. */
  private async judge(x: {
    contentIds: string[];
    metric: string;
    minViews: number;
    startsAt: Date;
  }) {
    const rows = (
      await this.rows({
        days: Math.ceil((Date.now() - x.startsAt.getTime()) / DAY) + 60,
      })
    ).filter((r) => x.contentIds.includes(r.content.id));
    const arms = x.contentIds.map((id) => {
      const t = rows
        .filter((r) => r.content.id === id)
        .reduce((n, r) => this.add(n, r), empty());
      const views =
        x.metric === 'COMPLETION' ? t.finished.weight : (t.n.views ?? 0);
      const hits =
        x.metric === 'LEADS'
          ? t.leads
          : x.metric === 'CLICKS'
            ? t.clicks
            : x.metric === 'COMPLETION'
              ? Math.round(t.finished.sum)
              : (t.n.likes ?? 0) +
                (t.n.comments ?? 0) +
                (t.n.shares ?? 0) +
                (t.n.saves ?? 0);
      return {
        id,
        title: rows.find((r) => r.content.id === id)?.content.title ?? null,
        views,
        hits: Math.min(hits, views),
      };
    });
    const best = [...arms].sort(
      (a, b) => b.hits / Math.max(1, b.views) - a.hits / Math.max(1, a.views),
    )[0];
    const against = arms
      .filter((a) => a !== best)
      .map((a) => mktCompare(best, a, x.minViews));
    // With more than two, luck gets more chances: the bar is higher then.
    const need = arms.length > 2 ? 2.4 : 1.96;
    const verdict = against.some((r) => r.verdict === 'TOO_EARLY')
      ? 'TOO_EARLY'
      : against.every((r) => r.verdict === 'A' && r.z >= need)
        ? 'WINNER'
        : 'NO_DIFFERENCE';
    return { arms, verdict, winner: verdict === 'WINNER' ? best.id : null };
  }
  async closeExperiments() {
    for (const x of await this.prisma.mkExperiment.findMany({
      where: { status: 'RUNNING', endsAt: { lte: new Date() } },
    })) {
      const result = await this.judge(x);
      await this.prisma.mkExperiment.update({
        where: { id: x.id },
        data: { status: 'DONE', result: json(result) },
      });
      await this.config.event(
        'EXPERIMENT',
        `Comparison finished: ${x.name}. ${result.verdict === 'WINNER' ? `Clear winner: ${result.arms.find((a) => a.id === result.winner)?.title}` : result.verdict === 'TOO_EARLY' ? 'Not seen often enough, no winner' : 'No clear difference'}`,
        { refId: x.id },
      );
    }
  }

  // ---------- Learning ----------

  learnings = () =>
    this.prisma.mkLearning.findMany({
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
  /** Once a week: clear differences become suggestions. Nothing changes until an admin accepts one. */
  async learn(week = indiaDay()): Promise<number> {
    await this.config.assertOn('learning');
    const rows = (await this.rows({ days: 60 })).filter((r) => r.m?.views);
    const { settings: s } = await this.config.state();
    const out: Prisma.MkLearningCreateManyInput[] = [];
    for (const dim of Object.keys(DIMENSIONS) as Array<
      keyof typeof DIMENSIONS
    >) {
      for (const key of new Set(rows.map((r) => r.content[dim]))) {
        const sum = (rs: typeof rows) =>
          rs.reduce(
            (n, r) => ({
              views: n.views + (r.m.views ?? 0),
              clicks: n.clicks + r.clicks,
              leads: n.leads + r.leads,
              posts: n.posts + 1,
            }),
            { views: 0, clicks: 0, leads: 0, posts: 0 },
          );
        const a = sum(rows.filter((r) => r.content[dim] === key));
        const b = sum(rows.filter((r) => r.content[dim] !== key));
        if (a.posts < 3 || b.posts < 3) continue; // One lucky video is not a lesson.
        const by = a.leads + b.leads >= 20 ? 'leads' : 'clicks';
        const r = mktCompare(
          { hits: Math.min(a[by], a.views), views: a.views },
          { hits: Math.min(b[by], b.views), views: b.views },
          1000,
        );
        if ((r.verdict !== 'A' && r.verdict !== 'B') || Math.abs(r.z) < 2.6)
          continue; // Many comparisons, so a stricter bar.
        const up = r.verdict === 'A';
        const learned = { [`${dim}:${key}`]: up ? 0.5 : -0.5 };
        const mix =
          dim === 'pillar' && s.mix[key as MktPillar] !== undefined
            ? this.shift(s.mix, key as MktPillar, up)
            : null;
        out.push({
          week,
          key: `${dim}:${key}`.slice(0, 80),
          text: `"${nameOf(dim, key)}" brings ${up ? 'more' : 'fewer'} ${by === 'leads' ? 'enquiries' : 'clicks'} per view than the rest (${((100 * a[by]) / a.views).toFixed(2)}% against ${((100 * b[by]) / b.views).toFixed(2)}%). Make ${up ? 'more' : 'less'} of it.`,
          evidence: json({ this: a, others: b, z: r.z, measure: by }),
          change: json({ learned, ...(mix ? { mix } : {}) }),
        });
      }
    }
    const refused = await this.prisma.mkIdea.groupBy({
      by: ['pillar'],
      where: {
        state: 'REJECTED',
        reason: { not: null, notIn: ['Too close to an earlier idea'] },
        updatedAt: { gte: new Date(Date.now() - 30 * DAY) },
      },
      _count: true,
    });
    for (const r of refused)
      if (r._count >= 5)
        out.push({
          week,
          key: `refused:${r.pillar}`,
          text: `People refused ${r._count} ideas about "${nameOf('pillar', r.pillar)}" in 30 days. Offer fewer of them.`,
          evidence: json({ refused: r._count }),
          change: json({ learned: { [`pillar:${r.pillar}`]: -0.3 } }),
        });
    const n = (
      await this.prisma.mkLearning.createMany({
        data: out,
        skipDuplicates: true,
      })
    ).count;
    await this.config.event(
      'LEARNING',
      n
        ? `${n} suggestions from the results of 60 days`
        : 'Not enough numbers for a lesson yet',
    );
    return n;
  }
  private shift(
    mix: MktSettings['mix'],
    key: MktPillar,
    up: boolean,
  ): MktSettings['mix'] | null {
    const other = (Object.keys(mix) as MktPillar[])
      .filter((k) => k !== key)
      .sort((a, b) => mix[b] - mix[a])[0];
    const next = { ...mix };
    const step = up ? Math.min(5, mix[other]) : Math.min(5, mix[key]);
    if (!step || mix[key] + (up ? step : 0) > 40) return null;
    next[key] += up ? step : -step;
    next[other] += up ? -step : step;
    return next;
  }
  /** Accepting may change the mix and the points for new ideas. Facts, claims, offers, limits and checks are out of its reach. */
  async decideLearning(id: string, accept: boolean, actorUserId: string) {
    const l = await this.prisma.mkLearning.findUnique({ where: { id } });
    if (!l) throw maNotFound('Suggestion');
    if (
      !(
        await this.prisma.mkLearning.updateMany({
          where: { id, status: 'OPEN' },
          data: {
            status: accept ? 'ACCEPTED' : 'REFUSED',
            decidedBy: actorUserId,
            decidedAt: new Date(),
          },
        })
      ).count
    )
      throw maConflict('Already decided.');
    const mix = (l.change as { mix?: MktSettings['mix'] } | null)?.mix;
    if (accept && mix) {
      const { settings } = await this.config.state();
      const key = l.key.split(':')[1] as MktPillar;
      // Worked out again from today's mix, in case it was changed since.
      const next = this.shift(settings.mix, key, mix[key] > settings.mix[key]);
      if (next)
        await this.config.save(
          { ...settings, mix: next },
          actorUserId,
          `Suggestion accepted: ${l.text}`.slice(0, 200),
        );
    }
    await this.config.event(
      'LEARNING',
      `${accept ? 'Accepted' : 'Refused'}: ${l.text}`,
      { refId: id, actorUserId },
    );
    return { ok: true };
  }
}
