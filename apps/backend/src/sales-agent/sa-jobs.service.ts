import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, type SaJob } from '@prisma/client';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { PermanentJobError } from '../concierge/concierge-jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { json, salesOn } from './sa-support';

const MAX_ATTEMPTS = 6;
const LEASE_MS = 180_000;
/** Run again at a set time without counting as a failure (outside working hours, daily limit). */
export class RunLaterError extends Error {
  constructor(
    readonly at: Date,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The agent's durable work list, in the way of the Concierge's: a webhook only stores a row; rows with
 * one `orderKey` run one after another; nothing polls the database; failures retry with growing pauses
 * and end as DEAD, where an admin can look and retry.
 */
@Injectable()
export class SaJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('SalesAgentJobs');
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
    if (!salesOn()) return;
    this.off = this.scheduler.register({
      name: 'sales-agent-jobs',
      domain: 'sales',
      nextDueAt: async () => {
        const [p, r] = await Promise.all([
          this.prisma.saJob.findFirst({
            where: { status: 'PENDING' },
            orderBy: { runAt: 'asc' },
            select: { runAt: true },
          }),
          this.prisma.saJob.findFirst({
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

  /** False when this exact work is already stored, so a repeated webhook changes nothing. */
  async add(j: {
    kind: string;
    key: string;
    payload: unknown;
    order?: string;
    runAt?: Date;
  }): Promise<boolean> {
    const r = await this.prisma.saJob.createMany({
      data: [
        {
          kind: j.kind,
          dedupeKey: j.key.slice(0, 260),
          orderKey: j.order,
          runAt: j.runAt,
          payload: json(j.payload),
        },
      ],
      skipDuplicates: true,
    });
    if (!j.runAt || j.runAt.getTime() <= Date.now()) void this.drain();
    else this.scheduler.signal('sales');
    return r.count === 1;
  }

  drain(): Promise<void> {
    if (!salesOn()) return Promise.resolve();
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
          `Sales agent jobs stopped: ${e instanceof Error ? e.message : 'error'}`,
        ),
      )
      .finally(() => {
        this.draining = null;
        this.scheduler.signal('sales');
      });
    return this.draining;
  }

  private claim(): Promise<SaJob[]> {
    const kinds = [...this.handlers.keys()];
    if (!kinds.length) return Promise.resolve([]);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sa_jobs_claim'))`;
      return tx.$queryRaw<SaJob[]>(Prisma.sql`
        UPDATE "sa_jobs" SET "status" = 'RUNNING', "attempts" = "attempts" + 1, "lockUntil" = now() + ${LEASE_MS} * interval '1 millisecond'
        WHERE "id" IN (
          SELECT j."id" FROM "sa_jobs" j
          WHERE j."kind" IN (${Prisma.join(kinds)})
            AND ((j."status" = 'PENDING' AND j."runAt" <= now()) OR (j."status" = 'RUNNING' AND j."lockUntil" < now()))
            AND (j."orderKey" IS NULL OR NOT EXISTS (
              SELECT 1 FROM "sa_jobs" e WHERE e."orderKey" = j."orderKey" AND e."id" <> j."id"
                AND (e."status" = 'RUNNING' OR (e."status" = 'PENDING' AND e."runAt" <= now()))
                AND (e."createdAt", e."id") < (j."createdAt", j."id")))
            AND (j."orderKey" IS NULL OR NOT EXISTS (
              SELECT 1 FROM "sa_jobs" r WHERE r."orderKey" = j."orderKey" AND r."id" <> j."id" AND r."status" = 'RUNNING' AND r."lockUntil" >= now()))
          ORDER BY j."runAt" LIMIT 5)
        RETURNING *`);
    });
  }

  private async run(job: SaJob) {
    const save = (data: Prisma.SaJobUpdateInput) =>
      this.prisma.saJob.update({
        where: { id: job.id },
        data: { lockUntil: null, ...data },
      });
    try {
      if (job.attempts > MAX_ATTEMPTS)
        throw new PermanentJobError('Stopped after repeated crashes');
      await this.handlers.get(job.kind)!(job.payload as never);
      // The payload held an owner's message; it is not needed once handled.
      await save({ status: 'DONE', doneAt: new Date(), payload: {} });
    } catch (e) {
      if (e instanceof RunLaterError) {
        await save({
          status: 'PENDING',
          attempts: 0,
          runAt: e.at,
          lastError: e.message.slice(0, 300),
        }).catch(() => undefined);
        return;
      }
      const dead =
        e instanceof PermanentJobError || job.attempts >= MAX_ATTEMPTS;
      const lastError = (e instanceof Error ? e.message : 'error').slice(
        0,
        300,
      );
      this.logger.warn(
        `Sales agent job ${job.kind} ${job.id} ${dead ? 'gave up' : 'will retry'}: ${lastError}`,
      );
      await save({
        status: dead ? 'DEAD' : 'PENDING',
        runAt: new Date(
          Date.now() + Math.min(3_600_000, 5_000 * 4 ** (job.attempts - 1)),
        ),
        lastError,
      }).catch(() => undefined);
    }
  }

  dead = () =>
    this.prisma.saJob.findMany({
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
    const r = await this.prisma.saJob.updateMany({
      where: { id, status: 'DEAD' },
      data: { status: 'PENDING', attempts: 0, runAt: new Date() },
    });
    if (r.count) void this.drain();
    return { ok: r.count === 1 };
  }
}
