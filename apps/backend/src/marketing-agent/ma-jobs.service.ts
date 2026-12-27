import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, type MkJob } from '@prisma/client';
import { RenderCancelled } from '../ai-studio/engine/ffmpeg';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { PermanentJobError } from '../concierge/concierge-jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { MaConfigService } from './ma-config.service';
import { json, marketingOn } from './ma-support';

export { PermanentJobError };
/** Run again at a set time without counting as a failure (switched off, limit reached, upload still processed). */
export class LaterError extends Error {
  constructor(
    readonly at: Date,
    message: string,
  ) {
    super(message);
  }
}
export interface JobContext {
  signal: AbortSignal;
  progress: (percent: number) => void;
  attempt: number;
  jobId: string;
}
type Lane = 'LIGHT' | 'HEAVY';
const MAX_ATTEMPTS = 5;
const LEASE_MS = 90_000;
const BEAT_MS = 5_000;
/** `MARKETING_RENDER_HERE=false` keeps videos off this process, for a server that only answers requests. */
const lanes = (): Lane[] =>
  process.env.MARKETING_RENDER_HERE === 'false'
    ? ['LIGHT']
    : ['LIGHT', 'HEAVY'];

/**
 * The durable work list. Videos (HEAVY) run one at a time over all servers; light work never waits for
 * them. A job shows a sign of life every few seconds; when its server dies, another one takes it over,
 * and finished parts come from the cache. Failures retry with growing pauses and end as DEAD.
 */
@Injectable()
export class MaJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('MarketingAgentJobs');
  private readonly handlers = new Map<
    string,
    (payload: never, ctx: JobContext) => Promise<void>
  >();
  private readonly gaveUp = new Map<
    string,
    (payload: never, reason: string) => Promise<void>
  >();
  private readonly busy = new Map<Lane, Promise<void>>();
  private readonly again = new Set<Lane>();
  private readonly running = new Map<string, AbortController>();
  private off: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduler: DbDeadlineSchedulerService,
    private readonly config: MaConfigService,
  ) {}

  onModuleInit() {
    if (!marketingOn()) return;
    this.off = this.scheduler.register({
      name: 'marketing-agent-jobs',
      domain: 'marketing',
      nextDueAt: async () => {
        const t: number[] = [];
        for (const lane of lanes()) {
          const r = await this.prisma.mkJob.findFirst({
            where: { status: 'RUNNING', lane },
            orderBy: { lockUntil: 'asc' },
            select: { lockUntil: true },
          });
          if (r?.lockUntil) t.push(r.lockUntil.getTime());
          // The next video waits for the end of the running one, which wakes this list itself.
          if (lane === 'HEAVY' && r) continue;
          const p = await this.prisma.mkJob.findFirst({
            where: { status: 'PENDING', lane },
            orderBy: { runAt: 'asc' },
            select: { runAt: true },
          });
          if (p) t.push(p.runAt.getTime());
        }
        return t.length ? new Date(Math.min(...t)) : null;
      },
      // Not waited for: a video takes minutes, and light work must go on meanwhile.
      runDue: async () => {
        if (lanes().includes('HEAVY')) void this.lane('HEAVY');
        await this.lane('LIGHT');
      },
    });
  }
  onModuleDestroy() {
    this.off?.();
    this.running.forEach((a) => a.abort());
  }
  on<T>(
    kind: string,
    run: (payload: T, ctx: JobContext) => Promise<void>,
    onDead?: (payload: T, reason: string) => Promise<void>,
  ) {
    this.handlers.set(kind, run);
    if (onDead) this.gaveUp.set(kind, onDead);
  }

  /** False when this exact work is already stored: asking twice never does it twice. */
  async add(j: {
    kind: string;
    key: string;
    payload: unknown;
    lane?: Lane;
    runAt?: Date;
  }): Promise<boolean> {
    const r = await this.prisma.mkJob.createMany({
      data: [
        {
          kind: j.kind,
          dedupeKey: j.key.slice(0, 200),
          lane: j.lane ?? 'LIGHT',
          runAt: j.runAt,
          payload: json(j.payload),
        },
      ],
      skipDuplicates: true,
    });
    if (!j.runAt || j.runAt.getTime() <= Date.now()) void this.drain();
    else this.scheduler.signal('marketing');
    return r.count === 1;
  }
  /** Takes waiting work off the list and breaks off what runs, also on another server (seen at its next sign of life). */
  async cancel(where: Prisma.MkJobWhereInput, reason: string): Promise<number> {
    const rows = await this.prisma.mkJob.findMany({
      where: { AND: [where, { status: { in: ['PENDING', 'RUNNING'] } }] },
      select: { id: true },
    });
    const ids = rows.map((r) => r.id);
    const r = await this.prisma.mkJob.updateMany({
      where: { id: { in: ids }, status: { in: ['PENDING', 'RUNNING'] } },
      data: {
        status: 'CANCELLED',
        lastError: reason.slice(0, 400),
        lockUntil: null,
        doneAt: new Date(),
      },
    });
    ids.forEach((id) => this.running.get(id)?.abort());
    return r.count;
  }
  /** After the stop button: break off at once instead of at the next sign of life. */
  abortAll = () => this.running.forEach((a) => a.abort());

  async drain(): Promise<void> {
    if (!marketingOn()) return;
    await Promise.all(lanes().map((l) => this.lane(l)));
  }
  private lane(lane: Lane): Promise<void> {
    const now = this.busy.get(lane);
    if (now) {
      this.again.add(lane);
      return now;
    }
    const run = (async () => {
      do {
        this.again.delete(lane);
        for (
          let batch = await this.claim(lane);
          batch.length;
          batch = await this.claim(lane)
        )
          await Promise.all(batch.map((j) => this.run(j)));
      } while (this.again.has(lane));
    })()
      .catch((e: unknown) =>
        this.logger.error(
          `Marketing jobs stopped: ${e instanceof Error ? e.message : 'error'}`,
        ),
      )
      .finally(() => {
        this.busy.delete(lane);
        this.scheduler.signal('marketing');
      });
    this.busy.set(lane, run);
    return run;
  }
  private claim(lane: Lane): Promise<MkJob[]> {
    const kinds = [...this.handlers.keys()];
    if (!kinds.length) return Promise.resolve([]);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mk_jobs_claim'))`;
      if (
        lane === 'HEAVY' &&
        (await tx.mkJob.count({
          where: { lane, status: 'RUNNING', lockUntil: { gte: new Date() } },
        }))
      )
        return [];
      return tx.$queryRaw<MkJob[]>(Prisma.sql`
        UPDATE "mk_jobs" SET "status" = 'RUNNING', "attempts" = "attempts" + 1, "progress" = 0, "lockUntil" = now() + ${LEASE_MS} * interval '1 millisecond'
        WHERE "id" IN (
          SELECT "id" FROM "mk_jobs" WHERE "lane" = ${lane} AND "kind" IN (${Prisma.join(kinds)})
            AND (("status" = 'PENDING' AND "runAt" <= now()) OR ("status" = 'RUNNING' AND "lockUntil" < now()))
          ORDER BY "runAt", "createdAt" LIMIT ${lane === 'HEAVY' ? 1 : 4})
        RETURNING *`);
    });
  }

  private async run(job: MkJob) {
    const abort = new AbortController();
    this.running.set(job.id, abort);
    let progress = 0;
    // Only while it is still ours: a cancelled job, or one another server took over, is left alone.
    const mine = { id: job.id, status: 'RUNNING', attempts: job.attempts };
    const beat = setInterval(() => {
      void (async () => {
        const r = await this.prisma.mkJob.updateMany({
          where: mine,
          data: { lockUntil: new Date(Date.now() + LEASE_MS), progress },
        });
        if (!r.count || (await this.config.blocked())) abort.abort();
      })().catch(() => undefined);
    }, BEAT_MS);
    const save = (data: Prisma.MkJobUpdateManyMutationInput) =>
      this.prisma.mkJob.updateMany({
        where: mine,
        data: { lockUntil: null, ...data },
      });
    try {
      if (job.attempts > MAX_ATTEMPTS)
        throw new PermanentJobError('Stopped after repeated crashes');
      const off = await this.config.blocked();
      if (off) throw new LaterError(new Date(Date.now() + 30 * 60_000), off);
      await this.handlers.get(job.kind)!(job.payload as never, {
        signal: abort.signal,
        progress: (p) => (progress = Math.max(0, Math.min(100, Math.round(p)))),
        attempt: job.attempts,
        jobId: job.id,
      });
      await save({
        status: 'DONE',
        doneAt: new Date(),
        progress: 100,
        lastError: null,
      });
    } catch (e) {
      const stopped = e instanceof RenderCancelled || abort.signal.aborted;
      if (e instanceof LaterError || stopped) {
        await save({
          status: 'PENDING',
          attempts: Math.max(0, job.attempts - 1),
          runAt:
            e instanceof LaterError ? e.at : new Date(Date.now() + 5 * 60_000),
          lastError:
            e instanceof LaterError
              ? e.message.slice(0, 400)
              : 'Broken off, goes on later',
        }).catch(() => undefined);
        return;
      }
      const dead =
        e instanceof PermanentJobError || job.attempts >= MAX_ATTEMPTS;
      const reason = (e instanceof Error ? e.message : 'error').slice(0, 400);
      this.logger.warn(
        `Marketing job ${job.kind} ${job.id} ${dead ? 'gave up' : 'will retry'}: ${reason}`,
      );
      const r = await save({
        status: dead ? 'DEAD' : 'PENDING',
        runAt: new Date(
          Date.now() + Math.min(3_600_000, 10_000 * 4 ** (job.attempts - 1)),
        ),
        lastError: reason,
      }).catch(() => ({ count: 0 }));
      if (dead && r.count)
        await this.gaveUp
          .get(job.kind)?.(job.payload as never, reason)
          .catch(() => undefined);
    } finally {
      clearInterval(beat);
      this.running.delete(job.id);
    }
  }
  /** Started again: what waited because of the stop button goes on now. */
  async wake() {
    await this.prisma.mkJob.updateMany({
      where: {
        status: 'PENDING',
        lastError: {
          in: ['The marketing agent is stopped', 'Broken off, goes on later'],
        },
      },
      data: { runAt: new Date(), lastError: null },
    });
    void this.drain();
  }
  dead = () =>
    this.prisma.mkJob.findMany({
      where: { status: 'DEAD' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        kind: true,
        attempts: true,
        lastError: true,
        createdAt: true,
      },
    });
  async retry(id: string) {
    const r = await this.prisma.mkJob.updateMany({
      where: { id, status: 'DEAD' },
      data: { status: 'PENDING', attempts: 0, runAt: new Date(), doneAt: null },
    });
    if (r.count) void this.drain();
    return { ok: r.count === 1 };
  }
}
