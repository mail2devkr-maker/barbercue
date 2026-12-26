import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, type LiArea, type LiRunTask } from '@prisma/client';
import {
  LEAD_RUN_SOURCES,
  leadPhone,
  nextLeadRunAt,
  type LeadFrequency,
  type LeadRunInput,
  type LeadRunSource,
  type LeadSettings,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { LiConfigService } from './li-config.service';
import { LiProspectsService } from './li-prospects.service';
import { LiSignalsService } from './li-signals.service';
import { leadAgentGate, leadFlag, liFail } from './li-support';
import { OsmSource } from './sources/osm.source';
import { OvertureSource } from './sources/overture.source';
import {
  InstagramSource,
  RedditSource,
  YouTubeSource,
  type SocialSource,
} from './sources/social.sources';
import { RateLimitedError, type FetchMeter } from './sources/source-types';
import { WebsiteSource } from './sources/website.source';

const LEASE_MS = 10 * 60_000;
const MAX_ATTEMPTS = 4;
/** One timer tick stops taking new tasks after this long; the next tick continues. */
const TICK_MS = 4 * 60_000;
const WEBSITE_RECHECK_DAYS = 90;
type Json = Prisma.InputJsonValue;
class Stopped extends Error {}

export const retryDelayMs = (attempt: number, random = Math.random()) =>
  Math.min(6 * 3600_000, 60_000 * 4 ** (attempt - 1)) * (0.8 + 0.4 * random);
const add = (a: Record<string, number>, b: object) => {
  for (const [k, v] of Object.entries(b))
    if (typeof v === 'number') a[k] = (a[k] ?? 0) + v;
  return a;
};
export function sourceReady(
  source: LeadRunSource,
  social: readonly SocialSource[],
): boolean {
  const s = social.find((x) => x.name === source);
  return s ? s.configured() : true;
}

/**
 * The agent: plans runs, works through their tasks one at a time and records what happened. Plain
 * database rows are the queue (this project has no Redis): a task is claimed with a lease, saves a
 * checkpoint after every block, and is picked up again if the server stops in the middle.
 */
@Injectable()
export class LiAgentService {
  private readonly log = new Logger(LiAgentService.name);
  private busy = false;
  overture = new OvertureSource();
  osm = new OsmSource();
  website = new WebsiteSource();
  social: SocialSource[] = [
    new YouTubeSource(),
    new InstagramSource(),
    new RedditSource(),
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: LiConfigService,
    private readonly prospects: LiProspectsService,
    private readonly signals: LiSignalsService,
  ) {}

  // ---------- Timer ----------

  @Cron('30 * * * * *')
  async tick(): Promise<void> {
    if (!leadFlag('LEAD_INTEL_ENABLED') || this.busy) return;
    this.busy = true;
    try {
      await leadAgentGate.run(() => this.step());
    } catch (e) {
      this.log.warn(
        `Lead agent: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      this.busy = false;
    }
  }

  /** Starts what is due, works on waiting tasks, and returns when to look again. */
  async step(now = new Date()): Promise<Date | null> {
    const { paused } = await this.config.state();
    const scheduled = leadFlag('LEAD_INTEL_SCHEDULER_ENABLED') && !paused;
    if (scheduled) {
      await this.config.planAreas(now);
      await this.startDue(now);
    }
    if (!paused) await this.work();
    const task = await this.prisma.liRunTask.findFirst({
      where: { status: { in: ['PENDING', 'RETRY', 'RUNNING'] } },
      orderBy: { nextAttemptAt: 'asc' },
      select: { status: true, nextAttemptAt: true, leaseUntil: true },
    });
    const area = scheduled
      ? await this.prisma.liArea.findFirst({
          where: { enabled: true, nextRunAt: { not: null } },
          orderBy: { nextRunAt: 'asc' },
          select: { nextRunAt: true },
        })
      : null;
    // While paused nothing can happen until someone resumes, which arms the gate.
    const times = [
      paused
        ? null
        : task?.status === 'RUNNING'
          ? task.leaseUntil
          : task?.nextAttemptAt,
      area?.nextRunAt,
    ]
      .filter((d): d is Date => !!d)
      .map((d) => d.getTime());
    return times.length ? new Date(Math.min(...times)) : null;
  }

  private async startDue(now: Date) {
    const due = await this.prisma.liArea.findMany({
      where: { enabled: true, nextRunAt: { lte: now } },
      orderBy: { priority: 'asc' },
    });
    if (!due.length) return;
    const slotKey = `${due
      .map((a) => a.id.slice(0, 8))
      .join(',')
      .slice(0, 150)}@${due[0].nextRunAt!.toISOString()}`;
    try {
      await this.createRun('SCHEDULE', due, null, false, slotKey);
    } catch (e) {
      // Another server has just started the same slot.
      if (!(
        e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'
      ))
        throw e;
    }
    for (const a of due)
      await this.prisma.liArea.updateMany({
        where: { id: a.id, nextRunAt: a.nextRunAt },
        data: {
          nextRunAt: nextLeadRunAt(
            a.frequency as LeadFrequency,
            a.hourIst,
            now,
          ),
        },
      });
  }

  // ---------- Runs ----------

  async startManual(input: LeadRunInput, actorUserId: string) {
    if ((await this.config.state()).paused)
      throw liFail(
        'PAUSED',
        'The agent is paused. Resume it first.',
        HttpStatus.LOCKED,
      );
    if (
      await this.prisma.liRun.findFirst({
        where: { status: 'RUNNING' },
        select: { id: true },
      })
    )
      throw liFail(
        'BUSY',
        'A run is already in progress.',
        HttpStatus.CONFLICT,
      );
    const areas = await this.prisma.liArea.findMany({
      where: input.areaIds?.length
        ? { id: { in: input.areaIds } }
        : { enabled: true },
      orderBy: { priority: 'asc' },
    });
    if (!areas.length)
      throw liFail('NO_AREA', 'Turn on at least one area first.');
    const run = await this.createRun(
      'MANUAL',
      areas,
      input.sources ?? null,
      !!input.force,
      null,
      actorUserId,
    );
    await this.config.event('RUN', 'Run started by hand', {
      actorUserId,
      data: { runId: run.id },
    });
    leadAgentGate.arm();
    return run;
  }

  private async createRun(
    trigger: 'SCHEDULE' | 'MANUAL',
    areas: LiArea[],
    only: readonly LeadRunSource[] | null,
    force: boolean,
    slotKey: string | null,
    startedByUserId?: string,
  ) {
    const { settings } = await this.config.state();
    const on = LEAD_RUN_SOURCES.filter(
      (s) =>
        settings.sources[s].enabled &&
        (!only || only.includes(s)) &&
        sourceReady(s, this.social),
    );
    const tasks: Array<{
      areaId: string | null;
      source: string;
      position: number;
      checkpoint?: Json;
    }> = [];
    let position = 0;
    for (const a of areas)
      for (const s of on.filter((x) => x === 'OVERTURE' || x === 'OSM'))
        tasks.push({
          areaId: a.id,
          source: s,
          position: position++,
          ...(force ? { checkpoint: { force: true } } : {}),
        });
    for (const s of on.filter((x) => this.social.some((y) => y.name === x)))
      tasks.push({ areaId: null, source: s, position: position++ });
    if (on.includes('WEBSITE'))
      for (const a of areas)
        tasks.push({ areaId: a.id, source: 'WEBSITE', position: position++ });
    // Always last: read sales outcomes, learn phrases, delete what has expired, refresh recency.
    tasks.push({ areaId: null, source: 'UPKEEP', position: position++ });
    return this.prisma.liRun.create({
      data: {
        trigger,
        slotKey,
        startedByUserId: startedByUserId ?? null,
        tasks: { create: tasks },
      },
      include: { tasks: { orderBy: { position: 'asc' } } },
    });
  }

  async cancel(id: string, actorUserId: string) {
    const r = await this.prisma.liRun.updateMany({
      where: { id, status: 'RUNNING' },
      data: { cancelRequested: true },
    });
    if (!r.count)
      throw liFail(
        'NOT_RUNNING',
        'This run has already ended.',
        HttpStatus.CONFLICT,
      );
    await this.prisma.liRunTask.updateMany({
      where: { runId: id, status: { in: ['PENDING', 'RETRY'] } },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    });
    await this.config.event('RUN', 'Run cancelled', {
      actorUserId,
      data: { runId: id },
    });
    await this.finish(id);
    return { ok: true };
  }

  async retry(taskId: string, actorUserId: string) {
    if (
      await this.prisma.liRun.findFirst({
        where: { status: 'RUNNING' },
        select: { id: true },
      })
    )
      throw liFail(
        'BUSY',
        'Wait for the current run to end.',
        HttpStatus.CONFLICT,
      );
    const t = await this.prisma.liRunTask.findFirst({
      where: { id: taskId, status: 'FAILED' },
    });
    if (!t)
      throw liFail(
        'NOT_FAILED',
        'Only a failed step can be tried again.',
        HttpStatus.CONFLICT,
      );
    await this.prisma.$transaction([
      this.prisma.liRunTask.update({
        where: { id: taskId },
        data: {
          status: 'PENDING',
          attempts: 0,
          nextAttemptAt: new Date(),
          finishedAt: null,
          note: null,
        },
      }),
      this.prisma.liRun.update({
        where: { id: t.runId },
        data: { status: 'RUNNING', finishedAt: null, cancelRequested: false },
      }),
    ]);
    await this.config.event('RUN', 'A failed step was started again', {
      actorUserId,
      data: { taskId },
    });
    leadAgentGate.arm();
    return { ok: true };
  }

  private async finish(runId: string) {
    const tasks = await this.prisma.liRunTask.findMany({
      where: { runId },
      select: { status: true },
    });
    if (tasks.some((t) => ['PENDING', 'RETRY', 'RUNNING'].includes(t.status)))
      return;
    this.overture.forget();
    const n = (s: string) => tasks.filter((t) => t.status === s).length;
    const status = n('CANCELLED')
      ? 'CANCELLED'
      : n('FAILED') === 0
        ? 'COMPLETED'
        : n('DONE') > 1
          ? 'PARTIAL'
          : 'FAILED';
    await this.prisma.liRun.updateMany({
      where: { id: runId, status: 'RUNNING' },
      data: { status, finishedAt: new Date() },
    });
  }

  /** Works through waiting tasks. Also called directly by tests and the pilot script. */
  async work(limitMs = TICK_MS): Promise<number> {
    const until = Date.now() + limitMs;
    let done = 0;
    while (Date.now() < until) {
      const t = await this.claim();
      if (!t) break;
      await this.execute(t);
      done += 1;
      if ((await this.config.state()).paused) break;
    }
    return done;
  }

  private async claim(): Promise<LiRunTask | null> {
    const now = new Date();
    // A task whose server died keeps its checkpoint and goes on from there.
    const waiting = {
      OR: [
        { status: { in: ['PENDING', 'RETRY'] }, nextAttemptAt: { lte: now } },
        { status: 'RUNNING', leaseUntil: { lt: now } },
      ],
    };
    for (const t of await this.prisma.liRunTask.findMany({
      where: waiting,
      orderBy: [{ run: { startedAt: 'asc' } }, { position: 'asc' }],
      take: 5,
    })) {
      const r = await this.prisma.liRunTask.updateMany({
        where: { id: t.id, attempts: t.attempts, status: t.status, ...waiting },
        data: {
          status: 'RUNNING',
          attempts: { increment: 1 },
          leaseUntil: new Date(now.getTime() + LEASE_MS),
          startedAt: t.startedAt ?? now,
        },
      });
      if (r.count) return { ...t, attempts: t.attempts + 1 };
    }
    return null;
  }

  private async execute(t: LiRunTask) {
    const meter: FetchMeter = { requests: 0, bytes: 0 };
    let ok = true;
    let rateLimited = false;
    const counts = { ...(t.counts as Record<string, number>) };
    /** Renews the lease and saves progress; stops here if someone cancelled or paused. */
    const save = async (checkpoint: Json | undefined) => {
      await this.prisma.liRunTask.update({
        where: { id: t.id },
        data: {
          leaseUntil: new Date(Date.now() + LEASE_MS),
          counts,
          ...(checkpoint ? { checkpoint } : {}),
        },
      });
      const run = await this.prisma.liRun.findUnique({
        where: { id: t.runId },
        select: { cancelRequested: true },
      });
      if (!run || run.cancelRequested) throw new Stopped();
    };
    try {
      if (t.attempts > MAX_ATTEMPTS)
        throw new Error('The server stopped several times during this step');
      const note = await this.runTask(t, counts, meter, save);
      await this.prisma.liRunTask.update({
        where: { id: t.id },
        data: {
          status: note?.startsWith('Skipped') ? 'SKIPPED' : 'DONE',
          counts,
          note,
          leaseUntil: null,
          finishedAt: new Date(),
        },
      });
    } catch (e) {
      if (e instanceof Stopped)
        await this.prisma.liRunTask.updateMany({
          where: { id: t.id },
          data: {
            status: 'CANCELLED',
            counts,
            leaseUntil: null,
            finishedAt: new Date(),
          },
        });
      else {
        ok = false;
        rateLimited = e instanceof RateLimitedError;
        const slow =
          e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name);
        const message = slow
          ? 'The source did not answer in time'
          : (e instanceof Error ? e.message : String(e)).slice(0, 480);
        this.log.warn(`Lead agent ${t.source}: ${message}`);
        const last = t.attempts >= MAX_ATTEMPTS;
        const wait = Math.max(
          retryDelayMs(t.attempts),
          e instanceof RateLimitedError ? e.retryAfterMs : 0,
        );
        await this.prisma.liRunTask.update({
          where: { id: t.id },
          data: {
            status: last ? 'FAILED' : 'RETRY',
            counts,
            note: message,
            leaseUntil: null,
            nextAttemptAt: new Date(Date.now() + wait),
            finishedAt: last ? new Date() : null,
          },
        });
      }
    }
    if (t.source !== 'UPKEEP')
      await this.config.usage(t.source, meter, {
        runId: t.runId,
        ok,
        rateLimited,
      });
    await this.finish(t.runId);
  }

  private async runTask(
    t: LiRunTask,
    counts: Record<string, number>,
    meter: FetchMeter,
    save: (c?: Json) => Promise<void>,
  ): Promise<string | null> {
    const { settings } = await this.config.state();
    if (t.source === 'UPKEEP') return this.upkeep(counts);
    const source = t.source as LeadRunSource;
    if (!settings.sources[source]?.enabled)
      return 'Skipped: this source was turned off';
    if ((await this.config.requestsLeft(source, settings)) <= 0)
      return "Skipped: today's request limit for this source is used up";
    const area = t.areaId
      ? await this.prisma.liArea.findUnique({ where: { id: t.areaId } })
      : null;
    if (t.areaId && !area) return 'Skipped: the area was removed';
    if (source === 'OVERTURE')
      return this.readOverture(t, area!, settings, counts, meter, save);
    if (source === 'OSM')
      return this.readOsm(t, area!, settings, counts, meter);
    if (source === 'WEBSITE')
      return this.readWebsites(area!, settings, counts, meter, save);
    return this.searchSocial(
      this.social.find((s) => s.name === source)!,
      settings,
      counts,
      meter,
      save,
    );
  }

  private tooSoon(
    area: LiArea,
    source: LeadRunSource,
    settings: LeadSettings,
    t: LiRunTask,
  ): boolean {
    const state = (area.sourceState as Record<string, { at?: string }>)[source];
    const force = !!(t.checkpoint as { force?: boolean } | null)?.force;
    return (
      !force &&
      !!state?.at &&
      Date.now() - new Date(state.at).getTime() <
        settings.sources[source].minHoursBetweenRuns * 3600_000 - 600_000
    );
  }
  private async remember(
    areaId: string,
    source: string,
    state: Record<string, unknown>,
  ) {
    await this.prisma
      .$executeRaw`UPDATE li_areas SET "sourceState" = "sourceState" || jsonb_build_object(${source}::text, ${JSON.stringify(state)}::jsonb) WHERE id = ${areaId}::uuid`;
  }

  private async readOverture(
    t: LiRunTask,
    area: LiArea,
    settings: LeadSettings,
    counts: Record<string, number>,
    meter: FetchMeter,
    save: (c?: Json) => Promise<void>,
  ) {
    const cp = (t.checkpoint ?? {}) as {
      force?: boolean;
      release?: string;
      block?: number;
    };
    const release = cp.release ?? (await this.overture.latestRelease(meter));
    const seen = (
      area.sourceState as Record<
        string,
        { release?: string; categories?: string }
      >
    ).OVERTURE;
    const categories = [...settings.categories].sort().join(',');
    if (
      !cp.force &&
      seen?.release === release &&
      seen.categories === categories
    )
      return `Skipped: nothing new since release ${release}`;
    for await (const b of this.overture.read(
      release,
      area,
      meter,
      cp.block ?? 0,
    )) {
      if (b.records.length)
        add(
          counts,
          (
            await this.prospects.ingest(b.records, area, {
              categories: settings.categories,
            })
          ).counts,
        );
      await save({ ...cp, release, block: b.block + 1 });
    }
    await this.remember(area.id, 'OVERTURE', {
      release,
      categories,
      at: new Date().toISOString(),
    });
    return `Release ${release}`;
  }

  private async readOsm(
    t: LiRunTask,
    area: LiArea,
    settings: LeadSettings,
    counts: Record<string, number>,
    meter: FetchMeter,
  ) {
    if (this.tooSoon(area, 'OSM', settings, t)) return 'Skipped: read recently';
    const records = await this.osm.read(area, meter);
    add(
      counts,
      (
        await this.prospects.ingest(records, area, {
          categories: settings.categories,
        })
      ).counts,
    );
    await this.remember(area.id, 'OSM', { at: new Date().toISOString() });
    return null;
  }

  /** Reads salon websites that were not read in the last months, best leads first, a few at a time. */
  private async readWebsites(
    area: LiArea,
    settings: LeadSettings,
    counts: Record<string, number>,
    meter: FetchMeter,
    save: (c?: Json) => Promise<void>,
  ) {
    const left = await this.config.requestsLeft('WEBSITE', settings);
    // Up to three pages per site (robots.txt, home, about), shared fairly between today's areas.
    const areas = Math.max(
      1,
      await this.prisma.liArea.count({ where: { enabled: true } }),
    );
    const take = Math.max(
      1,
      Math.floor(settings.sources.WEBSITE.dailyRequests / 3 / areas),
    );
    const rows = await this.prisma.liProspect.findMany({
      where: {
        areaId: area.id,
        status: { in: ['NEW', 'REVIEWED', 'IN_CRM'] },
        domain: { not: null },
        website: { not: null },
        OR: [
          { websiteCheckedAt: null },
          {
            websiteCheckedAt: {
              lt: new Date(Date.now() - WEBSITE_RECHECK_DAYS * 86_400_000),
            },
          },
        ],
      },
      orderBy: [{ fit: 'desc' }, { id: 'asc' }],
      take: Math.min(take, Math.floor(left / 3)),
      select: {
        id: true,
        website: true,
        phone: true,
        otherPhones: true,
        email: true,
        socials: true,
        ownerName: true,
        ownerStatus: true,
        onlineBooking: true,
        existingSoftware: true,
        lockedFields: true,
        sources: true,
      },
    });
    for (let i = 0; i < rows.length; i += 4) {
      const part = rows.slice(i, i + 4);
      await Promise.all(
        part.map(async (p) => {
          add(counts, { found: 1 });
          const data: Prisma.LiProspectUncheckedUpdateInput = {
            websiteCheckedAt: new Date(),
          };
          try {
            const f = await this.website.read(p.website!, meter);
            if (f === 'BLOCKED') add(counts, { blocked: 1 });
            else if (f) {
              const free = (k: string) => !p.lockedFields.includes(k);
              const phones = f.phones.filter((n) => leadPhone(n));
              if (!p.phone && phones[0] && free('phone'))
                data.phone = phones[0];
              data.otherPhones = [
                ...new Set([
                  ...p.otherPhones,
                  ...phones.filter((n) => n !== (p.phone ?? phones[0])),
                ]),
              ].slice(0, 5);
              if (!p.email && f.email && free('email')) data.email = f.email;
              data.socials = [...new Set([...p.socials, ...f.socials])].slice(
                0,
                6,
              );
              if (free('onlineBooking')) data.onlineBooking = f.onlineBooking;
              if (f.software && !p.existingSoftware && free('existingSoftware'))
                data.existingSoftware = f.software;
              // A name on the salon's own site is a good hint, not a verification.
              if (
                f.ownerName &&
                !p.ownerName &&
                free('ownerName') &&
                free('ownerStatus')
              ) {
                data.ownerName = f.ownerName;
                data.ownerDesignation = f.ownerDesignation;
                if (['UNKNOWN', 'GENERAL_CONTACT'].includes(p.ownerStatus))
                  data.ownerStatus = 'PROBABLE_OWNER';
                add(counts, { owners: 1 });
              }
              if (!p.sources.includes('WEBSITE'))
                data.sources = [...p.sources, 'WEBSITE'];
              const proof = {
                url: f.pages[0].slice(0, 500),
                data: { ...f } as unknown as Json,
                confidence: 0.8,
                collectedAt: new Date(),
              };
              await this.prisma.liEvidence.upsert({
                where: {
                  source_externalId: { source: 'WEBSITE', externalId: p.id },
                },
                create: {
                  ...proof,
                  source: 'WEBSITE',
                  externalId: p.id,
                  prospectId: p.id,
                },
                update: proof,
              });
              add(counts, { updated: 1 });
            } else add(counts, { unreachable: 1 });
          } catch {
            // One broken or unsafe website must not stop the rest.
            add(counts, { unreachable: 1 });
          }
          await this.prisma.liProspect.updateMany({
            where: { id: p.id },
            data,
          });
        }),
      );
      await this.prospects.rescore(part.map((p) => p.id));
      await save();
    }
    return rows.length ? null : 'Skipped: no unread websites';
  }

  /** The approved phrases that were searched longest ago, so the whole library is covered over time. */
  private async searchSocial(
    source: SocialSource,
    settings: LeadSettings,
    counts: Record<string, number>,
    meter: FetchMeter,
    save: (c?: Json) => Promise<void>,
  ) {
    if (!source.configured()) return 'Skipped: not connected';
    const all = await this.config.activeKeywords();
    const rows = await this.prisma.liKeyword.findMany({
      where: {
        status: 'ACTIVE',
        category: { notIn: ['NEGATIVE', 'OWNER'] },
        language: { in: settings.languages },
      },
      orderBy: [
        { lastSearchedAt: { sort: 'asc', nulls: 'first' } },
        { category: 'asc' },
        { phrase: 'asc' },
      ],
      take: 400,
    });
    const pick = rows
      .filter((k) => source.accepts(k.phrase))
      .slice(0, source.name === 'INSTAGRAM' ? 4 : 5);
    const ai = { left: settings.aiMaxPerRun };
    const left = await this.config.requestsLeft(source.name, settings);
    for (const k of pick) {
      if (meter.requests >= left) return "Stopped at today's request limit";
      const texts = await source.search(k.phrase, '', meter);
      add(counts, await this.signals.ingest(texts, all, ai));
      await this.prisma.liKeyword.update({
        where: { id: k.id },
        data: { lastSearchedAt: new Date() },
      });
      await save();
    }
    return pick.length ? null : 'Skipped: no phrase for this source';
  }

  private async upkeep(counts: Record<string, number>) {
    add(counts, await this.prospects.syncCrm());
    add(counts, { phrases: await this.signals.learnKeywords() });
    const purged = await this.config.purge();
    add(counts, {
      deleted: purged.signals + purged.evidence + purged.rejected,
    });
    // Recency fades with time, and expired posts no longer count.
    await this.prospects.rescore();
    return null;
  }
}
