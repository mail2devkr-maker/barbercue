import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const PUSH_EVERY_MS = 3_000;

/**
 * Tells open dashboards "something changed, refetch" (never positions), at most every 3 s, and
 * remembers whether anyone is on duty so the background sweep leaves an idle database asleep.
 */
@Injectable()
export class FieldLiveService implements OnModuleDestroy {
  /** Unknown after a restart, so the first sweep always looks. */
  mayHaveWork = true;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly gateway: RealtimeGateway) {}

  changed(): void {
    this.mayHaveWork = true;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.gateway.emitFieldLive();
    }, PUSH_EVERY_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}
