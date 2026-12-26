import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { TipSettlement } from '@prisma/client';
import { computePayeeSharePaise } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_GATEWAY, type GatewayTransfer, type PayGateway } from '../pay/gateway/pay-gateway';
import { PayRefundsService } from '../pay/pay-refunds.service';
import { PayRouteService } from '../pay/pay-route.service';
import { payRouteEnabled } from '../pay/pay-config';
import type { Tx } from '../pay/payables/payable';
import { TipAuditService } from './tip-audit.service';
import { TipEventsHook } from './tip-events.hook';
import { flagUnusualTip } from './tip-fraud';
import { TipNotifyService } from './tip-notify.service';
import { tipReconcileGate } from './tip-reconcile-gate';
import { tipConflict, tipNotFound } from './tips-config';

/** Wait before try 2, 3, 4, 5; after that a person has to look. */
const RETRY_MINUTES = [5, 30, 120, 720];
const LOCK_MS = 2 * 60_000;
/** Written on the provider's transfer, to find it again after a lost answer. */
const NOTE = 'fastque_tip_settlement';

/**
 * Sends each confirmed tip to the account of the person it belongs to, and follows it to the bank.
 * There is no path from here to any other account: a problem waits, it is never routed elsewhere.
 */
@Injectable()
export class TipSettlementService implements OnModuleInit {
  private readonly logger = new Logger(TipSettlementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: TipAuditService,
    private readonly notify: TipNotifyService,
    private readonly hook: TipEventsHook,
    private readonly refunds: PayRefundsService,
    private readonly route: PayRouteService,
    @Inject(PAY_GATEWAY) private readonly gateway: PayGateway,
  ) {}

  onModuleInit(): void {
    this.hook.register(async (e) => {
      tipReconcileGate.arm();
      if (e.type === 'paid') await this.followUp(e.orderId);
      else if (e.type === 'expired') await this.notify.failed(e.orderId);
      else if (e.type === 'refunded') {
        await this.notify.refunded(e.orderId, e.payRefundId);
        await this.reverseRefund(e.payRefundId);
      } else await this.applyTransfer(e.transfer);
    });
  }

  // ---------------------------------------------------------------- after a payment

  /** Everything that follows a confirmed payment. Each step can be repeated safely. */
  async followUp(orderId: string): Promise<void> {
    const o = await this.prisma.tipOrder.findUnique({ where: { id: orderId }, include: { allocations: { include: { settlement: true } } } });
    if (!o?.confirmedAt || !o.payIntentId) return;
    const payment = await this.prisma.payPayment.findFirst({ where: { intentId: o.payIntentId, status: 'CAPTURED' }, orderBy: { capturedAt: 'asc' } });
    if (payment && o.providerFeePaise === null && payment.feePaise !== null)
      await this.prisma.tipOrder.update({ where: { id: o.id }, data: { providerFeePaise: payment.feePaise } });
    await this.notify.paid(o.id);
    await flagUnusualTip(this.prisma, o.id);
    if (o.billPaise > 0 && payment) await this.finishBill({ ...o, payIntentId: o.payIntentId }, payment.id);
    for (const a of o.allocations) if (a.settlement) await this.send(a.settlement.id);
    await this.prisma.tipOrder.update({ where: { id: o.id }, data: { followedUpAt: new Date() } });
  }

  /** The salon's own transfer for the bill, and back to the customer what the bill did not need. */
  private async finishBill(o: { id: string; salonId: string; payIntentId: string; billPaise: number; billAppliedPaise: number | null }, paymentId: string) {
    const applied = o.billAppliedPaise ?? 0;
    const unused = o.billPaise - applied;
    if (unused > 0 && !(await this.prisma.tipRefund.findFirst({ where: { orderId: o.id, kind: 'BILL_UNUSED' }, select: { id: true } }))) {
      const r = await this.prisma.$transaction(async (tx) => {
        const refund = await this.refunds.createRefund(o.payIntentId, { amountPaise: unused, reason: 'FULFILMENT_FAILED', note: 'The bill was already settled at the salon.', requestedById: null, autoApprove: true }, tx);
        await tx.tipRefund.create({ data: { orderId: o.id, kind: 'BILL_UNUSED', payRefundId: refund.id, amountPaise: unused } });
        return refund;
      });
      await this.refunds.execute(r.id);
    }
    if (applied <= 0 || (await this.prisma.payTransfer.findUnique({ where: { paymentId }, select: { id: true } }))) return;
    const [intent, account] = await Promise.all([
      this.prisma.payIntent.findUniqueOrThrow({ where: { id: o.payIntentId } }),
      this.prisma.payLinkedAccount.findUnique({ where: { payeeType_payeeId_provider: { payeeType: 'SALON', payeeId: o.salonId, provider: this.gateway.name } } }),
    ]);
    if (!account || account.status !== 'ACTIVE') {
      await this.audit.alert(null, { key: `bill-transfer:${o.id}`, kind: 'BILL_TRANSFER_BLOCKED', salonId: o.salonId, orderId: o.id, detail: 'The bill was paid, but the salon has no active provider account.' });
      return;
    }
    // Service commission (if any) was fixed on the bill part only; tips carry none.
    const commission = Math.min(applied, Math.round((intent.commissionPaise * applied) / o.billPaise));
    const t = await this.prisma.payTransfer
      .create({ data: { intentId: intent.id, paymentId, linkedAccountId: account.id, amountPaise: computePayeeSharePaise(applied, commission), commissionPaise: commission, idempotencyKey: `trf:${paymentId}` } })
      .catch(() => null);
    if (t) await this.route.sendTransfer(t.id);
  }

  // ---------------------------------------------------------------- transfer to the person

  async send(settlementId: string): Promise<void> {
    if (!payRouteEnabled()) return;
    const now = new Date();
    const claimed = await this.prisma.tipSettlement.updateMany({
      where: { id: settlementId, status: 'PENDING', providerTransferId: null, AND: [{ OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] }, { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }] },
      data: { lockedUntil: new Date(now.getTime() + LOCK_MS), attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return;
    const s = await this.prisma.tipSettlement.findUniqueOrThrow({ where: { id: settlementId }, include: { destination: { include: { staff: { include: { user: { select: { status: true, deletedAt: true } } } } } }, allocation: { include: { order: true } } } });
    const d = s.destination;
    if (d.staffId !== s.allocation.staffId) return this.fail(s, 'The account does not belong to this person.');
    if (d.status !== 'VERIFIED' || !d.providerAccountId || d.staff.user.status !== 'ACTIVE' || d.staff.user.deletedAt) return this.fail(s, 'The payment details are no longer verified.');
    const paymentId = s.allocation.order.providerPaymentId;
    if (!paymentId) return this.fail(s, 'The payment has no provider reference.');
    let t: GatewayTransfer;
    try {
      // After a lost answer the transfer may exist already: look before sending again.
      const known = s.attempts > 1 ? await this.gateway.findTransfer(paymentId, NOTE, s.id) : null;
      t = known ?? (await this.gateway.createTransfer({ paymentId, account: d.providerAccountId, amountPaise: s.amountPaise, notes: { [NOTE]: s.id } }));
    } catch (e) {
      const wait = RETRY_MINUTES[s.attempts - 1];
      if (wait === undefined) return this.fail(s, 'The payment provider did not accept the transfer.');
      await this.prisma.tipSettlement.update({ where: { id: s.id }, data: { lockedUntil: null, nextAttemptAt: new Date(Date.now() + wait * 60_000), lastError: 'The payment provider did not answer. It will be tried again.' } });
      this.logger.warn(`Tip settlement ${s.id} not sent: ${(e as Error).message}`);
      return;
    }
    await this.prisma.tipSettlement.update({ where: { id: s.id }, data: { providerTransferId: t.id, lockedUntil: null, nextAttemptAt: null, lastError: null } });
    await this.audit.log(null, { actorUserId: null, action: 'SETTLEMENT_SENT', salonId: s.allocation.salonId, staffId: s.allocation.staffId, entityId: s.allocationId, metadata: { amountPaise: s.amountPaise, transferId: t.id } });
    await this.applyTransfer(t);
  }

  private async fail(s: TipSettlement & { allocation: { salonId: string; staffId: string; orderId: string } }, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.setStatus(tx, s, { status: 'FAILED', lockedUntil: null, lastError: reason });
      await this.audit.alert(tx, { key: `settlement:${s.id}:${s.attempts}`, kind: 'SETTLEMENT_FAILED', salonId: s.allocation.salonId, staffId: s.allocation.staffId, orderId: s.allocation.orderId, allocationId: s.allocationId, detail: reason });
    });
    await this.notify.settlementFailed(s.allocationId, String(s.attempts));
  }

  private async setStatus(tx: Tx, s: { id: string; allocationId: string }, data: Partial<Pick<TipSettlement, 'status' | 'lockedUntil' | 'lastError' | 'processedAt' | 'settledAt' | 'utr' | 'reversedPaise'>>) {
    await tx.tipSettlement.update({ where: { id: s.id }, data });
    if (data.status) await tx.tipAllocation.update({ where: { id: s.allocationId }, data: { settlementStatus: data.status, ...(data.settledAt ? { settledAt: data.settledAt } : {}) } });
  }

  /**
   * What the provider says about a transfer (answer, webhook or lookup), in any order. "Processed"
   * only means it reached the person's provider account; "settled" means it was paid out to the bank.
   */
  async applyTransfer(t: GatewayTransfer & { errorReason?: string | null }): Promise<void> {
    const done = await this.prisma.$transaction(async (tx) => {
      const found = await tx.tipSettlement.findUnique({ where: { providerTransferId: t.id }, select: { id: true } });
      if (!found) return null;
      await tx.$queryRaw`SELECT id FROM tip_settlements WHERE id = ${found.id} FOR UPDATE`;
      const s = await tx.tipSettlement.findUniqueOrThrow({ where: { id: found.id }, include: { allocation: true } });
      if (s.status === 'SETTLED' || s.status === 'REVERSED') return null;
      if (t.settlementStatus === 'settled') {
        await this.setStatus(tx, s, { status: 'SETTLED', settledAt: new Date(), processedAt: s.processedAt ?? new Date(), utr: t.utr?.slice(0, 60) ?? null, lastError: null });
        return { s, event: 'settled' as const };
      }
      if (t.status === 'reversed') {
        await this.setStatus(tx, s, { status: 'REVERSED' });
        return null;
      }
      if (t.status === 'failed') {
        if (s.status === 'FAILED') return null;
        const reason = t.errorReason ?? 'The bank transfer failed at the payment provider.';
        await this.setStatus(tx, s, { status: 'FAILED', lastError: reason.slice(0, 300) });
        await this.audit.alert(tx, { key: `settlement:${s.id}:${t.id}`, kind: 'SETTLEMENT_FAILED', salonId: s.allocation.salonId, staffId: s.allocation.staffId, orderId: s.allocation.orderId, allocationId: s.allocationId, detail: reason });
        return { s, event: 'failed' as const };
      }
      if (s.status === 'PENDING' || (s.status === 'PROCESSING' && t.status === 'processed' && !s.processedAt))
        await this.setStatus(tx, s, { status: 'PROCESSING', ...(t.status === 'processed' ? { processedAt: new Date() } : {}) });
      return null;
    });
    if (done?.event === 'settled') {
      // Webhooks do not carry the bank's reference; the lookup does. Nice to have, never a reason to fail.
      const utr = t.utr ?? (await this.gateway.fetchTransfer(t.id).then((x) => x.utr ?? null, () => null));
      if (utr && !t.utr) await this.prisma.tipSettlement.updateMany({ where: { id: done.s.id, utr: null }, data: { utr: utr.slice(0, 60) } });
      await this.notify.settled(done.s.allocationId);
    }
    if (done?.event === 'failed') await this.notify.settlementFailed(done.s.allocationId, t.id);
  }

  /** An admin tries a failed transfer again, to the same person's account that is verified today. */
  async retry(actorId: string, allocationId: string, note: string): Promise<void> {
    const id = await this.prisma.$transaction(async (tx) => {
      const s = await tx.tipSettlement.findUnique({ where: { allocationId }, include: { allocation: true } });
      if (!s) throw tipNotFound('Settlement');
      await tx.$queryRaw`SELECT id FROM tip_settlements WHERE id = ${s.id} FOR UPDATE`;
      const fresh = await tx.tipSettlement.findUniqueOrThrow({ where: { id: s.id } });
      if (fresh.status !== 'FAILED') throw tipConflict('Only a failed transfer can be tried again.');
      const d = await tx.tipDestination.findFirst({ where: { staffId: s.allocation.staffId, status: 'VERIFIED', providerAccountId: { not: null } } });
      if (!d) throw tipConflict('This person has no verified account yet. The tip keeps waiting for them.');
      await tx.tipSettlement.update({ where: { id: s.id }, data: { status: 'PENDING', destinationId: d.id, providerTransferId: null, attempts: 0, nextAttemptAt: null, lockedUntil: null } });
      await tx.tipAllocation.update({ where: { id: allocationId }, data: { settlementStatus: 'PENDING' } });
      await this.audit.log(tx, { actorUserId: actorId, action: 'SETTLEMENT_RETRIED', salonId: s.allocation.salonId, staffId: s.allocation.staffId, entityId: allocationId, metadata: { note, previousTransferId: fresh.providerTransferId, destinationVersion: d.version } });
      return s.id;
    });
    await this.send(id);
  }

  // ---------------------------------------------------------------- taking a refund back

  /** A refunded tip that was already transferred has to come back from the person's provider account. */
  async reverseRefund(payRefundId: string): Promise<void> {
    const r = await this.prisma.tipRefund.findUnique({ where: { payRefundId }, include: { allocation: { include: { settlement: true } } } });
    const s = r?.allocation?.settlement;
    if (!r || !s || !r.processedAt || r.reversalPaise <= 0) return;
    if (r.kind === 'BILL') return;
    const now = new Date();
    if (!s.providerTransferId) {
      // It was being sent when the refund came and was not accepted in the end: send less instead.
      if (s.lockedUntil && s.lockedUntil > now) return;
      const net = s.amountPaise - r.reversalPaise;
      await this.prisma.$transaction(async (tx) => {
        await tx.tipRefund.update({ where: { id: r.id }, data: { reversalPaise: 0 } });
        if (net > 0) await tx.tipSettlement.update({ where: { id: s.id }, data: { amountPaise: net } });
        else await this.setStatus(tx, s, { status: 'REVERSED' });
      });
      return;
    }
    const claimed = await this.prisma.tipSettlement.updateMany({ where: { id: s.id, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] }, data: { lockedUntil: new Date(now.getTime() + LOCK_MS) } });
    if (claimed.count !== 1) return;
    try {
      const seen = await this.gateway.fetchTransfer(s.providerTransferId);
      // Done before, with the answer lost? Then only write it down.
      if ((seen.reversedPaise ?? 0) < s.reversedPaise + r.reversalPaise) await this.gateway.reverseTransfer(s.providerTransferId, r.reversalPaise);
      const reversed = s.reversedPaise + r.reversalPaise;
      await this.prisma.$transaction(async (tx) => {
        await tx.tipRefund.update({ where: { id: r.id }, data: { reversalPaise: 0 } });
        await this.setStatus(tx, s, { reversedPaise: reversed, lockedUntil: null, ...(reversed >= s.amountPaise ? { status: 'REVERSED' as const } : {}) });
        await this.audit.log(tx, { actorUserId: null, action: 'SETTLEMENT_REVERSED', salonId: r.allocation!.salonId, staffId: r.allocation!.staffId, entityId: s.allocationId, metadata: { amountPaise: r.reversalPaise } });
      });
    } catch (e) {
      this.logger.warn(`Tip reversal for refund ${r.id} failed: ${(e as Error).message}`);
      await this.prisma.tipSettlement.update({ where: { id: s.id }, data: { lockedUntil: null } });
      await this.audit.alert(null, { key: `reversal:${r.id}`, kind: 'REVERSAL_FAILED', salonId: r.allocation!.salonId, staffId: r.allocation!.staffId, orderId: r.orderId, allocationId: s.allocationId, detail: 'The customer was refunded, but the money could not be taken back from the transfer yet.' });
    }
  }
}
