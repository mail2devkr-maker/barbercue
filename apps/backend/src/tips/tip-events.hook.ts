import { Injectable, Logger } from '@nestjs/common';
import type { GatewayTransfer } from '../pay/gateway/pay-gateway';

export type TipEvent =
  | { type: 'paid'; orderId: string }
  | { type: 'expired'; orderId: string }
  | { type: 'refunded'; orderId: string; payRefundId: string }
  | { type: 'transfer'; transfer: GatewayTransfer & { errorReason: string | null } };

/**
 * Dependency-free seam (like ServiceCompletedHook) from FastQue Pay to the tips module, called after
 * the database change is committed: transfers to staff and notices. A failure here never undoes a
 * payment; TipReconcileService picks up whatever was missed.
 */
@Injectable()
export class TipEventsHook {
  private readonly logger = new Logger(TipEventsHook.name);
  private handler: ((e: TipEvent) => Promise<void>) | null = null;

  register(handler: (e: TipEvent) => Promise<void>): void {
    this.handler = handler;
  }

  async notify(e: TipEvent): Promise<void> {
    await this.handler?.(e).catch((err: unknown) => this.logger.warn(`Tip follow-up (${e.type}) failed: ${err instanceof Error ? err.message : 'unknown error'}`));
  }
}
