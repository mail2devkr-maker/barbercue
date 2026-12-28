import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleInit,
} from '@nestjs/common';
import {
  addDays,
  dateOnly,
  indiaDay,
  indiaDayStart,
} from '../growth/growth-support';
import { PrismaService } from '../prisma/prisma.service';
import { MaConfigService } from './ma-config.service';
import { MaGrowthService } from './ma-growth.service';
import { MaIdeasService } from './ma-ideas.service';
import { MaJobsService } from './ma-jobs.service';
import { MaLibraryService } from './ma-library.service';
import { MaPublishService } from './ma-publish.service';
import { MaStudioService } from './ma-studio.service';
import { marketingLive, marketingOn } from './ma-support';

const HOUR = 3_600_000;
/** 6:00 in India. */
const morning = (day: string) => new Date(dateOnly(day).getTime() + 0.5 * HOUR);

/** The agent's working day: research, ideas, today's videos, numbers, adverts and, on Mondays, lessons. */
@Injectable()
export class MaDailyService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger('MarketingAgentDaily');
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: MaConfigService,
    private readonly jobs: MaJobsService,
    private readonly library: MaLibraryService,
    private readonly ideas: MaIdeasService,
    private readonly studio: MaStudioService,
    private readonly publish: MaPublishService,
    private readonly growth: MaGrowthService,
  ) {}

  onModuleInit() {
    this.jobs.on<{ day: string }>('DAILY', async ({ day }) => {
      await this.next();
      if (!marketingLive())
        await this.jobs.add({
          kind: 'LEADS',
          key: `leads:${day}`,
          payload: {},
        });
      await this.run();
    });
    this.jobs.on<Record<string, never>>('HOURLY', async () => {
      await this.next();
      for (const kind of ['LEADS', 'ADS'])
        await this.jobs.add({
          kind,
          key: `${kind.toLowerCase()}:${Math.floor(Date.now() / HOUR)}`,
          payload: {},
        });
    });
  }
  /** The first link of both chains. Asking again changes nothing, so a restart never doubles them. */
  async onApplicationBootstrap() {
    if (marketingOn())
      await this.next().catch((e: unknown) =>
        this.logger.error(
          `Could not plan the day: ${e instanceof Error ? e.message : 'error'}`,
        ),
      );
  }
  private async next(now = new Date()) {
    const today = indiaDay(now);
    const day = morning(today) > now ? today : addDays(today, 1);
    await this.jobs.add({
      kind: 'DAILY',
      key: `daily:${day}`,
      payload: { day },
      runAt: morning(day),
    });
    // Nothing is online in draft mode, so there is no reason to wake the database every hour.
    if (!marketingLive()) return;
    const h = Math.floor(now.getTime() / HOUR) + 1;
    await this.jobs.add({
      kind: 'HOURLY',
      key: `hourly:${h}`,
      payload: {},
      runAt: new Date(h * HOUR),
    });
  }

  /** Each part stands alone: a failing source or a missing key never costs the whole day. */
  async run(day = indiaDay()): Promise<{ started: string[]; notes: string[] }> {
    const notes: string[] = [];
    const part = async (name: string, f: () => Promise<unknown>) => {
      try {
        await f();
      } catch (e) {
        notes.push(
          `${name}: ${e instanceof Error ? e.message : 'error'}`.slice(0, 200),
        );
      }
    };
    await part('Research', () => this.ideas.research());
    const started: string[] = [];
    await part('Ideas', async () =>
      started.push(...(await this.produce(day, notes))),
    );
    const { settings: s } = await this.config.state();
    // Only when an admin has switched on publishing without a person: finished videos get their place in the calendar.
    if (s.features.autonomous && !s.features.humanApproval)
      await part('Calendar', async () => {
        for (const c of await this.prisma.mkContent.findMany({
          where: {
            state: 'APPROVED',
            approvedBy: 'agent',
            posts: { none: {} },
          },
          select: { id: true },
          take: 5,
        }))
          await this.publish.plan(c.id, day);
      });
    await part('Numbers', () => this.publish.numbers());
    await part('Comparisons', () => this.growth.closeExperiments());
    if (new Date(`${day}T06:30:00Z`).getUTCDay() === 1)
      await part('Lessons', () => this.growth.learn(day));
    await part('Cleanup', () => this.cleanup(s.retentionDays));
    await this.config.event(
      'DIRECTOR',
      `The day is planned: ${started.length ? `in production: ${started.join(', ')}` : 'no new video'}`,
      { data: { notes } },
    );
    return { started, notes };
  }
  private async produce(day: string, notes: string[]): Promise<string[]> {
    const { settings: s } = await this.config.state();
    const { chosen } = await this.ideas.direct(day);
    const made = await this.prisma.mkContent.groupBy({
      by: ['kind'],
      where: { createdBy: null, createdAt: { gte: indiaDayStart(day) } },
      _count: true,
    });
    const left = {
      REEL: s.features.reels ? s.reelsPerDay : 0,
      GRAPHIC: s.features.graphics ? s.graphicsPerDay : 0,
    };
    for (const m of made) left[m.kind as keyof typeof left] -= m._count;
    const out: string[] = [];
    for (const i of chosen) {
      const kind = i.format === 'POSTER' ? 'GRAPHIC' : 'REEL';
      if (left[kind] <= 0) continue;
      try {
        const c = await this.studio.write(i.id, {}, null);
        left[kind]--;
        await this.studio.produce(
          c.id,
          { ratios: kind === 'GRAPHIC' ? ['4:5'] : ['9:16'] },
          null,
        );
        out.push(c.title);
      } catch (e) {
        notes.push(
          `"${i.title}": ${e instanceof Error ? e.message : 'error'}`.slice(
            0,
            200,
          ),
        );
      }
    }
    return out;
  }
  private async cleanup(retentionDays: number) {
    const before = (days: number) => ({
      lt: new Date(Date.now() - days * 24 * HOUR),
    });
    await this.library.cleanup();
    await this.prisma.mkJob.deleteMany({
      where: { status: { in: ['DONE', 'CANCELLED'] }, doneAt: before(30) },
    });
    await this.prisma.mkInsight.deleteMany({
      where: { expiresAt: before(30) },
    });
    // Comments carry names: they go after the time set in the settings.
    await this.prisma.mkComment.deleteMany({
      where: { at: before(retentionDays) },
    });
    await this.prisma.mkTouch.deleteMany({
      where: { at: before(retentionDays) },
    });
    await this.prisma.mkEvent.deleteMany({
      where: { createdAt: before(Math.max(365, retentionDays)) },
    });
  }
}
