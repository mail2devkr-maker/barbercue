import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

export type DbDeadlineDomain = 'booking' | 'queue' | 'inventory' | 'work' | 'home' | 'talent' | 'concierge' | 'sales' | 'marketing';

export interface DbDeadlineJob {
  name: string;
  domain: DbDeadlineDomain;
  nextDueAt: () => Promise<Date | null>;
  runDue: () => Promise<void>;
}

interface JobState {
  job: DbDeadlineJob;
  timer: NodeJS.Timeout | null;
  refreshTimer: NodeJS.Timeout | null;
  running: boolean;
  refreshing: boolean;
  pendingRefresh: boolean;
}

const MIN_DELAY_MS = 250;
const MAX_TIMER_DELAY_MS = 2_000_000_000;
const DEFAULT_RECONCILE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MIN_RECONCILE_INTERVAL_MS = 15 * 60 * 1000;

/**
 * Neon compute cost (owner report 15 Nov: the free 100 CU-h ran out in ~15 days because the
 * database never slept). The reconcile tick is only a crash/manual-write safety net - every
 * booking/queue mutation already re-plans - so it runs every 6 h by default.
 * DB_DEADLINE_RECONCILE_MS overrides it (minimum 15 min).
 */
export function reconcileIntervalMs(raw: string | undefined = process.env.DB_DEADLINE_RECONCILE_MS): number {
  const parsed = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_RECONCILE_INTERVAL_MS;
  return Math.max(MIN_RECONCILE_INTERVAL_MS, Math.floor(parsed));
}

/** Notified on every domain signal and on every reconcile tick ('reconcile'). */
export type DbDeadlineListener = (reason: DbDeadlineDomain | 'reconcile') => void;

/**
 * Keeps deadline-driven database jobs accurate without waking Neon every minute.
 *
 * Each registered job does one lookup to discover its next real deadline, sleeps in-process until
 * that instant, then runs and discovers the following deadline. Domain signals from ordinary
 * booking/queue mutations trigger a cheap re-plan while the database is already awake. A coarse
 * hourly reconciliation is the crash/manual-write safety net; it is intentionally nowhere near the
 * old minute-level cadence, so an otherwise idle Neon compute can scale to zero between checks.
 */
@Injectable()
export class DbDeadlineSchedulerService implements OnModuleDestroy {
  private readonly logger = new Logger(DbDeadlineSchedulerService.name);
  private readonly jobs = new Map<string, JobState>();
  private reconcileTimer: NodeJS.Timeout | null = null;
  private readonly listeners = new Set<DbDeadlineListener>();

  /**
   * Lets a sweep that would otherwise poll the database (e.g. the Live Queue arrival reminder)
   * sleep until a related mutation or the reconcile tick says there may be work again.
   */
  onSignal(listener: DbDeadlineListener): () => void {
    this.listeners.add(listener);
    this.ensureReconcileTimer();
    return () => this.listeners.delete(listener);
  }

  private notify(reason: DbDeadlineDomain | 'reconcile'): void {
    for (const listener of this.listeners) {
      try {
        listener(reason);
      } catch (error) {
        this.logger.warn(`Deadline listener failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      }
    }
  }

  register(job: DbDeadlineJob): () => void {
    this.unregister(job.name);
    const state: JobState = {
      job,
      timer: null,
      refreshTimer: null,
      running: false,
      refreshing: false,
      pendingRefresh: false,
    };
    this.jobs.set(job.name, state);
    this.logger.log(`Registered adaptive DB deadline job: ${job.name} (${job.domain})`);
    this.ensureReconcileTimer();
    this.queueRefresh(state, 0);
    return () => this.unregister(job.name);
  }

  signal(domain: DbDeadlineDomain): void {
    this.notify(domain);
    for (const state of this.jobs.values()) {
      if (state.job.domain === domain) this.queueRefresh(state, 50);
    }
  }

  private ensureReconcileTimer(): void {
    if (this.reconcileTimer) return;
    this.reconcileTimer = setInterval(() => {
      for (const state of this.jobs.values()) this.queueRefresh(state, 0);
      this.notify('reconcile');
    }, reconcileIntervalMs());
    this.reconcileTimer.unref?.();
  }

  private queueRefresh(state: JobState, delayMs: number): void {
    if (state.refreshTimer) clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(() => {
      state.refreshTimer = null;
      void this.refresh(state);
    }, delayMs);
    state.refreshTimer.unref?.();
  }

  private async refresh(state: JobState): Promise<void> {
    if (state.running || state.refreshing) {
      state.pendingRefresh = true;
      return;
    }

    state.refreshing = true;
    state.pendingRefresh = false;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }

    try {
      const dueAt = await state.job.nextDueAt();
      if (!dueAt) return;

      const delay = Math.max(
        MIN_DELAY_MS,
        Math.min(MAX_TIMER_DELAY_MS, dueAt.getTime() - Date.now()),
      );
      state.timer = setTimeout(() => {
        state.timer = null;
        void this.run(state);
      }, delay);
      state.timer.unref?.();
    } catch (error) {
      this.logger.error(
        `Could not plan deadline job ${state.job.name}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      // Retry planning later without falling back to minute-level polling.
      state.timer = setTimeout(() => {
        state.timer = null;
        this.queueRefresh(state, 0);
      }, 5 * 60 * 1000);
      state.timer.unref?.();
    } finally {
      state.refreshing = false;
      if (state.pendingRefresh) this.queueRefresh(state, 0);
    }
  }

  private async run(state: JobState): Promise<void> {
    if (state.running) return;
    state.running = true;
    try {
      await state.job.runDue();
    } catch (error) {
      this.logger.error(
        `Deadline job ${state.job.name} failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    } finally {
      state.running = false;
      this.queueRefresh(state, 0);
    }
  }

  private unregister(name: string): void {
    const state = this.jobs.get(name);
    if (!state) return;
    if (state.timer) clearTimeout(state.timer);
    if (state.refreshTimer) clearTimeout(state.refreshTimer);
    this.jobs.delete(name);
    if (this.jobs.size === 0 && this.listeners.size === 0 && this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
  }

  onModuleDestroy(): void {
    for (const name of Array.from(this.jobs.keys())) this.unregister(name);
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    this.reconcileTimer = null;
    this.listeners.clear();
  }
}
