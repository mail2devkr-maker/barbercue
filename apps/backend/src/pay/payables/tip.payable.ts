import { Injectable } from '@nestjs/common';
import { computeCommissionPaise, type AuthenticatedUser } from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { applyTipRefund, confirmTipOrder, expireTipOrder, noteTipAttempt } from '../../tips/tip-ledger';
import { TipEventsHook } from '../../tips/tip-events.hook';
import { tipsEnabled } from '../../tips/tips-config';
import { payNotFound } from '../pay-config';
import { PayRouteService } from '../pay-route.service';
import { paysIntent, type FulfilResult, type PayableIntent, type PayableQuote, type PayableResolver, type Tx } from './payable';
import { nothingDue } from './salon.payables';

/**
 * A tip for the staff who served a visit, optionally together with the visit's bill. The order was
 * checked and priced by TipOrdersService. The intent names no salon and no payee, so a tip never
 * shows up in a salon's totals; the people are paid from the tips tables, one transfer each.
 */
@Injectable()
export class StaffTipPayable implements PayableResolver {
  readonly purpose = 'STAFF_TIP' as const;
  readonly ownTransfers = true;

  constructor(
    private readonly prisma: PrismaService,
    private readonly route: PayRouteService,
    private readonly events: TipEventsHook,
  ) {}

  async quote(input: { referenceId: string }, actor: AuthenticatedUser): Promise<PayableQuote> {
    const o = tipsEnabled()
      ? await this.prisma.tipOrder.findUnique({ where: { id: input.referenceId }, include: { visit: { select: { salon: { select: { name: true } } } }, allocations: { select: { staffName: true } } } })
      : null;
    if (!o || o.method !== 'PROVIDER' || !paysIntent({ customerUserId: o.customerId, purpose: 'STAFF_TIP', referenceId: o.id }, actor.id)) throw payNotFound('Tip');
    if (!['CREATED', 'INITIATED', 'PENDING', 'FAILED', 'EXPIRED'].includes(o.status)) throw nothingDue('This tip is already closed.');
    const who = o.allocations.map((a) => a.staffName).join(', ');
    const rule = o.billPaise > 0 ? await this.route.commissionRuleFor('SALON_INVOICE', 'SALON', o.salonId) : null;
    return {
      grossPaise: o.totalPaise + o.billPaise,
      description: `${o.billPaise > 0 ? 'Bill and tip' : 'Tip'} for ${who} at ${o.visit.salon.name}`.slice(0, 200),
      payeeType: 'SALON_STAFF',
      payeeId: null,
      salonId: null,
      customerUserId: o.customerId,
      // Zero on the tip, always. A bill paid along carries the salon's usual service commission.
      commissionPaise: computeCommissionPaise(o.billPaise, rule),
    };
  }

  fulfil(tx: Tx, intent: PayableIntent, payment: { providerPaymentId: string; method: string | null }): Promise<FulfilResult> {
    return confirmTipOrder(tx, intent.referenceId, { intentId: intent.id, ...payment });
  }

  onAttempt(tx: Tx, intent: { referenceId: string }, a: { failed: boolean; reason: string | null }): Promise<void> {
    return noteTipAttempt(tx, intent.referenceId, a.failed, a.reason);
  }

  async onExpired(tx: Tx, intent: { referenceId: string }): Promise<void> {
    await expireTipOrder(tx, intent.referenceId);
  }

  onRefunded(tx: Tx, intent: PayableIntent, refund: { id: string; amountPaise: number }): Promise<void> {
    return applyTipRefund(tx, intent.referenceId, refund, intent.id);
  }

  afterCommit(intent: { referenceId: string }, e: { type: 'paid' | 'expired' } | { type: 'refunded'; refundId: string }): Promise<void> {
    return this.events.notify(e.type === 'refunded' ? { type: 'refunded', orderId: intent.referenceId, payRefundId: e.refundId } : { type: e.type, orderId: intent.referenceId });
  }
}
