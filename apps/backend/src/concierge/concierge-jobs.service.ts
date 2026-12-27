import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { CgJob, Prisma } from '@prisma/client';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { PrismaService } from '../prisma/prisma.service';
import { conciergeFlag } from './concierge-config.service';

const MAX_ATTEMPTS = 6;
const LEASE_MS = 120_000;
/** Give up now: trying again cannot help (closed window, blocked contact, bad request). */
export class PermanentJobError extends Error {}

/**
 * Durable work list for WhatsApp and follow-ups. A webhook only stores a row and answers Meta, so a
 * restart, a slow model or a database hiccup loses nothing. Rows with the same `orderKey` (one
 * conversation) run strictly one after another. Nothing polls the database: rows are run when they
 * are added, and the shared deadline scheduler wakes for the next retry.
 */
@Injectable()
export class ConciergeJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConciergeJobsService.name);
  private readonly handlers = new Map<
    string,
    (payload: never) => Promise<void>
  >();
  private draining: Promise<void> | null = null;
  private again = false;
  private off: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduler: DbDeadlineSchedulerService,
  ) {}

  onModuleInit() {
    if (!conciergeFlag('CONCIERGE_ENABLED')) return;
    this.off = this.scheduler.register({
      name: 'concierge-jobs',
      domain: 'concierge',
      nextDueAt: async () => {
        const [p, r] = await Promise.all([
          this.prisma.cgJob.findFirst({
            where: { status: 'PENDING' },
            orderBy: { runAt: 'asc' },
            select: { runAt: true },
          }),
          this.prisma.cgJob.findFirst({
            where: { status: 'RUNNING' },
            orderBy: { lockUntil: 'asc' },
            select: { lockUntil: true },
          }),
        ]);
        const t = [p?.runAt, r?.lockUntil].flatMap((d) =>
          d ? [d.getTime()] : [],
        );
        return t.length ? new Date(Math.min(...t)) : null;
      },
      runDue: () => this.drain(),
    });
  }
  onModuleDestroy() {
    this.off?.();
  }

  on<T>(kind: string, run: (payload: T) => Promise<void>) {
    this.handlers.set(kind, run);
  }

  /** False when this exact work was already stored: a redelivered webhook changes nothing. */
  async add(job: {
    kind: string;
    dedupeKey: string;
    payload: unknown;
    orderKey?: string;
    runAt?: Date;
  }): Promise<boolean> {
    const r = await this.prisma.cgJob.createMany({
      data: [
        {
          kind: job.kind,
          dedupeKey: job.dedupeKey.slice(0, 260),
          orderKey: job.orderKey,
          runAt: job.runAt,
          payload: job.payload as Prisma.InputJsonValue,
        },
      ],
      skipDuplicates: true,
    });
    if (!job.runAt || job.runAt.getTime() <= Date.now()) void this.drain();
    else this.scheduler.signal('concierge');
    return r.count === 1;
  }

  /** Runs everything due. Safe to call from several servers at once. */
  drain(): Promise<void> {
    if (this.draining) {
      this.again = true;
      return this.draining;
    }
    this.draining = (async () => {
      do {
        this.again = false;
        for (
          let batch = await this.claim();
          batch.length;
          batch = await this.claim()
        )
          await Promise.all(batch.map((j) => this.run(j)));
      } while (this.again);
    })()
      .catch((e: unknown) =>
        this.logger.error(
          `Concierge jobs stopped: ${e instanceof Error ? e.message : 'error'}`,
        ),
      )
      .finally(() => {
        this.draining = null;
        this.scheduler.signal('concierge');
      });
    return this.draining;
  }

  private claim(): Promise<CgJob[]> {
    const kinds = [...this.handlers.keys()];
    if (!kinds.length) return Promise.resolve([]);
    return this.prisma.$transaction(async (tx) => {
      // One claimer at a time, so two servers cannot both take the head of one conversation.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cg_jobs_claim'))`;
      return tx.$queryRaw<CgJob[]>(Prisma.sql`
        UPDATE "cg_jobs" SET "status" = 'RUNNING', "attempts" = "attempts" + 1,
          "lockUntil" = now() + ${LEASE_MS} * interval '1 millisecond'
        WHERE "id" IN (
          SELECT j."id" FROM "cg_jobs" j
          WHERE j."kind" IN (${Prisma.join(kinds)})
            AND ((j."status" = 'PENDING' AND j."runAt" <= now()) OR (j."status" = 'RUNNING' AND j."lockUntil" < now()))
            AND (j."orderKey" IS NULL OR NOT EXISTS (
              SELECT 1 FROM "cg_jobs" e WHERE e."orderKey" = j."orderKey" AND e."id" <> j."id"
                AND e."status" IN ('PENDING', 'RUNNING')
                AND (e."createdAt", e."id") < (j."createdAt", j."id")))
          ORDER BY j."runAt" LIMIT 5)
        RETURNING *`);
    });
  }

  private async run(job: CgJob) {
    try {
      if (job.attempts > MAX_ATTEMPTS)
        throw new PermanentJobError('Stopped after repeated crashes');
      await this.handlers.get(job.kind)!(job.payload as never);
      // The payload held a customer's message; it is not needed once handled.
      await this.prisma.cgJob.update({
        where: { id: job.id },
        data: {
          status: 'DONE',
          doneAt: new Date(),
          lockUntil: null,
          payload: {},
        },
      });
    } catch (e) {
      const dead =
        e instanceof PermanentJobError || job.attempts >= MAX_ATTEMPTS;
      const lastError = (e instanceof Error ? e.message : 'error').slice(
        0,
        300,
      );
      this.logger.warn(
        `Concierge job ${job.kind} ${job.id} ${dead ? 'gave up' : 'will retry'}: ${lastError}`,
      );
      const wait = Math.min(3_600_000, 5_000 * 4 ** (job.attempts - 1));
      await this.prisma.cgJob
        .update({
          where: { id: job.id },
          data: {
            status: dead ? 'DEAD' : 'PENDING',
            runAt: new Date(Date.now() + wait),
            lockUntil: null,
            lastError,
          },
        })
        .catch(() => undefined); // the lease runs out and the job is taken again
    }
  }

  dead = () =>
    this.prisma.cgJob.findMany({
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
    const r = await this.prisma.cgJob.updateMany({
      where: { id, status: 'DEAD' },
      data: { status: 'PENDING', attempts: 0, runAt: new Date() },
    });
    if (r.count) void this.drain();
    return { ok: r.count === 1 };
  }
}
