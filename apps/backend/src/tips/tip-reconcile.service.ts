import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_GATEWAY, type PayGateway } from '../pay/gateway/pay-gateway';
import { expireTipOrder } from './tip-ledger';
import { TipAuditService } from './tip-audit.service';
import { tipReconcileGate } from './tip-reconcile-gate';
import { TipSettlementService } from './tip-settlement.service';
import { tipsEnabled } from './tips-config';

const TICK_MS = 5 * 60_000;
const BATCH = 200;
/** A direct UPI order nobody reported, or a payment nobody started. */
const STALE_ORDER_MS = 24 * 3_600_000;
/** A transfer this old that still is not in the bank deserves a look. */
const SLOW_SETTLEMENT_DAYS = 5;

export interface TipReconcileResult {
  followedUp: number;
  sent: number;
  checked: number;
  expired: number;
  problems: number;
}

/**
 * The safety net behind webhooks. FastQue Pay's own reconciliation finds lost payments; this one
 * finishes what should follow a payment (transfers, bill part, notices), asks the provider how each
 * transfer is doing, takes refunds back, and checks that the books agree with themselves.
 */
@Injectable()
export class TipReconcileService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TipReconcileService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settlement: TipSettlementService,
    private readonly audit: TipAuditService,
    @Inject(PAY_GATEWAY) private readonly gateway: PayGateway,
  ) {}

  onModuleInit(): void {
    if (!tipsEnabled() || process.env.TIPS_RECONCILE === 'false') return;
    this.timer = setInterval(() => void this.tick().catch((e) => this.logger.error(`Tips check failed: ${(e as Error).message}`)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    await tipReconcileGate.run(async () => {
      await this.run(null);
      const busy = await this.prisma.tipSettlement.findFirst({ where: { status: { in: ['PENDING', 'PROCESSING'] } }, select: { id: true } });
      const open = busy ?? (await this.prisma.tipOrder.findFirst({ where: { status: { in: ['CREATED', 'INITIATED', 'PENDING'] } }, select: { id: true } }));
      return open ? new Date(Date.now() + (busy ? 30 : 60) * 60_000) : null;
    });
  }

  async run(actorId: string | null): Promise<TipReconcileResult | null> {
    if (this.running) return null;
    this.running = true;
    const r: TipReconcileResult = { followedUp: 0, sent: 0, checked: 0, expired: 0, problems: 0 };
    try {
      const minuteAgo = new Date(Date.now() - 60_000);
      const missed = await this.prisma.tipOrder.findMany({ where: { confirmedAt: { lt: minuteAgo }, followedUpAt: null }, select: { id: true }, take: BATCH });
      for (const o of missed) {
        await this.safely(() => this.settlement.followUp(o.id));
        r.followedUp++;
      }
      const now = new Date();
      const pending = await this.prisma.tipSettlement.findMany({ where: { status: 'PENDING', OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }, select: { id: true }, orderBy: { createdAt: 'asc' }, take: BATCH });
      for (const s of pending) {
        await this.safely(() => this.settlement.send(s.id));
        r.sent++;
      }
      const onTheWay = await this.prisma.tipSettlement.findMany({ where: { status: 'PROCESSING', providerTransferId: { not: null }, updatedAt: { lt: minuteAgo } }, orderBy: { updatedAt: 'asc' }, take: BATCH });
      for (const s of onTheWay) {
        await this.safely(async () => this.settlement.applyTransfer(await this.gateway.fetchTransfer(s.providerTransferId!)));
        r.checked++;
        if (s.createdAt.getTime() < now.getTime() - SLOW_SETTLEMENT_DAYS * 86_400_000) {
          const still = await this.prisma.tipSettlement.findFirst({ where: { id: s.id, status: 'PROCESSING' }, include: { allocation: true } });
          if (still) await this.audit.alert(null, { key: `slow:${s.id}`, kind: 'SETTLEMENT_SLOW', salonId: still.allocation.salonId, staffId: still.allocation.staffId, allocationId: s.allocationId, detail: `Still not paid out after ${SLOW_SETTLEMENT_DAYS} days.` });
        }
        // Look at the oldest first next time, also when nothing changed.
        await this.prisma.tipSettlement.updateMany({ where: { id: s.id, status: 'PROCESSING' }, data: { updatedAt: new Date() } });
      }
      const toReverse = await this.prisma.tipRefund.findMany({ where: { reversalPaise: { gt: 0 }, processedAt: { not: null } }, select: { payRefundId: true }, take: BATCH });
      for (const x of toReverse) await this.safely(() => this.settlement.reverseRefund(x.payRefundId));

      const stale = await this.prisma.tipOrder.findMany({ where: { status: { in: ['CREATED', 'INITIATED'] }, updatedAt: { lt: new Date(now.getTime() - STALE_ORDER_MS) } }, select: { id: true }, take: BATCH });
      for (const o of stale) if (await this.prisma.$transaction((tx) => expireTipOrder(tx, o.id))) r.expired++;

      r.problems = await this.checkBooks();
    } finally {
      this.running = false;
    }
    await this.prisma.tipPlatformConfig.upsert({ where: { id: 'default' }, update: { lastReconciledAt: new Date(), lastReconcileProblems: r.problems }, create: { id: 'default', lastReconciledAt: new Date(), lastReconcileProblems: r.problems } });
    if (actorId) await this.audit.log(null, { actorUserId: actorId, action: 'RECONCILED', metadata: { ...r } });
    return r;
  }

  /**
   * Three things that must always be true. A difference is reported, never repaired by itself:
   *  1. a tip's ledger adds up to amount - refunds + corrections;
   *  2. every tip paid at the provider is confirmed here, for the same amount;
   *  3. what is transferred to a person is what that person earned.
   */
  private async checkBooks(): Promise<number> {
    const since = new Date(Date.now() - 90 * 86_400_000);
    const ledger = await this.prisma.$queryRaw<Array<{ id: string; orderId: string; salonId: string; staffId: string }>>`
      SELECT a.id, a."orderId", a."salonId", a."staffId" FROM tip_allocations a
      LEFT JOIN tip_ledger_entries l ON l."allocationId" = a.id
      WHERE a."createdAt" > ${since}
      GROUP BY a.id
      HAVING COALESCE(SUM(l."amountPaise"), 0) <> CASE WHEN a."confirmedAt" IS NULL THEN 0 ELSE a."amountPaise" - a."refundedPaise" + a."adjustedPaise" END
      LIMIT 100`;
    const paid = await this.prisma.$queryRaw<Array<{ id: string; salonId: string }>>`
      SELECT o.id, o."salonId" FROM pay_intents i
      JOIN tip_orders o ON o.id = i."referenceId"
      WHERE i.purpose::text = 'STAFF_TIP' AND i.fulfilment::text = 'FULFILLED' AND i."createdAt" > ${since}
        AND (o."confirmedAt" IS NULL OR i."amountPaise" <> o."totalPaise" + o."billPaise")
      LIMIT 100`;
    const sent = await this.prisma.$queryRaw<Array<{ id: string; orderId: string; salonId: string; staffId: string }>>`
      SELECT a.id, a."orderId", a."salonId", a."staffId" FROM tip_settlements s
      JOIN tip_allocations a ON a.id = s."allocationId"
      LEFT JOIN (SELECT "allocationId", SUM("reversalPaise") AS open FROM tip_refunds WHERE "processedAt" IS NOT NULL GROUP BY "allocationId") r ON r."allocationId" = a.id
      WHERE s.status::text = ANY (ARRAY['PROCESSING'::text,'SETTLED'::text]) AND s."createdAt" > ${since}
        AND s."amountPaise" - s."reversedPaise" - COALESCE(r.open, 0) <> a."amountPaise" - a."refundedPaise" + a."adjustedPaise"
      LIMIT 100`;
    for (const x of ledger) await this.audit.alert(null, { key: `ledger:${x.id}`, kind: 'LEDGER_MISMATCH', salonId: x.salonId, staffId: x.staffId, orderId: x.orderId, allocationId: x.id, detail: 'The ledger does not add up to this tip.' });
    for (const x of paid) await this.audit.alert(null, { key: `paid:${x.id}`, kind: 'PAYMENT_MISMATCH', salonId: x.salonId, orderId: x.id, detail: 'The payment and the tip do not match.' });
    for (const x of sent) await this.audit.alert(null, { key: `sent:${x.id}`, kind: 'TRANSFER_MISMATCH', salonId: x.salonId, staffId: x.staffId, orderId: x.orderId, allocationId: x.id, detail: 'The amount sent differs from the amount earned (for example after a chargeback).' });
    return ledger.length + paid.length + sent.length;
  }

  private async safely(f: () => Promise<unknown>): Promise<void> {
    await f().catch((e: unknown) => this.logger.warn(`Tips check step failed: ${e instanceof Error ? e.message : 'unknown error'}`));
  }
}
