import { randomUUID } from 'crypto';
import type { StyleJobState } from '@barbercue/shared';

/**
 * Pictures waiting for FastQue's own image computer (a laptop that polls the server; the server
 * never calls it). Kept in memory on purpose: the customer's photo is never written to disk or the
 * database. A server restart drops the queue, and the customer is asked to try again.
 */
export interface LaptopImageJob<P> {
  id: string;
  userId: string;
  photo: Buffer | null;
  styleName: string;
  kind: 'hair';
  description?: string;
  payment: P;
  state: StyleJobState;
  lookId?: string;
  createdAt: number;
  changedAt: number;
}

export const LAPTOP_QUEUE_LIMITS = {
  waiting: 6,
  workerSilentMs: 90_000,
  queuedMs: 60 * 60_000,
  workingMs: 15 * 60_000,
  finishedMs: 2 * 60 * 60_000,
} as const;

export class LaptopImageQueue<P> {
  private readonly jobs = new Map<string, LaptopImageJob<P>>();
  private workerSeenAt = 0;

  constructor(private readonly now: () => number = Date.now) {}

  workerOnline(): boolean {
    return this.now() - this.workerSeenAt < LAPTOP_QUEUE_LIMITS.workerSilentMs;
  }

  seen(): void {
    this.workerSeenAt = this.now();
  }

  /** True when one more job fits: the queue has room and this customer has none in progress. */
  accepts(userId: string): boolean {
    const open = [...this.jobs.values()].filter((j) => j.state === 'queued' || j.state === 'working');
    return open.length < LAPTOP_QUEUE_LIMITS.waiting && !open.some((j) => j.userId === userId);
  }

  add(job: Pick<LaptopImageJob<P>, 'userId' | 'styleName' | 'description' | 'payment'> & { photo: Buffer }) {
    const at = this.now();
    const full: LaptopImageJob<P> = { ...job, id: randomUUID(), kind: 'hair', state: 'queued', createdAt: at, changedAt: at };
    this.jobs.set(full.id, full);
    return full;
  }

  get(id: string): LaptopImageJob<P> | undefined {
    return this.jobs.get(id);
  }

  /** Oldest waiting job, marked as being worked on. */
  take(): LaptopImageJob<P> | undefined {
    const job = [...this.jobs.values()].find((j) => j.state === 'queued');
    if (job) this.move(job, 'working');
    return job;
  }

  move(job: LaptopImageJob<P>, state: StyleJobState): void {
    job.state = state;
    job.changedAt = this.now();
    if (state === 'done' || state === 'failed') job.photo = null;
  }

  /** Fails jobs that waited too long (returned so they can be refunded) and forgets old ones. */
  sweep(): LaptopImageJob<P>[] {
    const at = this.now();
    const expired: LaptopImageJob<P>[] = [];
    for (const job of this.jobs.values()) {
      const age = at - job.changedAt;
      if (
        (job.state === 'queued' && age > LAPTOP_QUEUE_LIMITS.queuedMs) ||
        (job.state === 'working' && age > LAPTOP_QUEUE_LIMITS.workingMs)
      ) {
        this.move(job, 'failed');
        expired.push(job);
      } else if ((job.state === 'done' || job.state === 'failed') && age > LAPTOP_QUEUE_LIMITS.finishedMs) {
        this.jobs.delete(job.id);
      }
    }
    return expired;
  }
}
