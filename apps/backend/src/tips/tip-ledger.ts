import { InvoicePaymentKind, InvoicePaymentMethod, InvoiceStatus, Prisma, type TipPaymentStatus } from '@prisma/client';
import { decimalStringToPaise } from '@barbercue/shared';
import type { Tx } from '../pay/payables/payable';
import { raiseTipAlert } from './tip-audit.service';

// The only code that turns a payment event into a change of a tip. Always called inside the
// transaction that changes the payment, and safe to call again for the same event.

const OPEN: TipPaymentStatus[] = ['CREATED', 'INITIATED', 'PENDING'];
/** Money can still arrive for these: a payment finished after we gave up on it is still a payment. */
const NOT_PAID: TipPaymentStatus[] = [...OPEN, 'FAILED', 'CANCELLED', 'EXPIRED'];

const lockOrder = (tx: Tx, orderId: string) => tx.$queryRaw`SELECT id FROM tip_orders WHERE id = ${orderId} FOR UPDATE`;

async function setStatus(tx: Tx, orderId: string, from: TipPaymentStatus[], status: TipPaymentStatus, reason: string | null) {
  const n = await tx.tipOrder.updateMany({ where: { id: orderId, status: { in: from } }, data: { status, failureReason: reason?.slice(0, 200) ?? null } });
  if (n.count) await tx.tipAllocation.updateMany({ where: { orderId, paymentStatus: { in: from } }, data: { paymentStatus: status } });
  return n.count === 1;
}

/** The provider captured the money: allocations are confirmed, earned and queued for transfer. */
export async function confirmTipOrder(
  tx: Tx,
  orderId: string,
  payment: { intentId: string; providerPaymentId: string; method: string | null },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  await lockOrder(tx, orderId);
  const order = await tx.tipOrder.findUnique({ where: { id: orderId }, include: { allocations: true } });
  if (!order || order.method !== 'PROVIDER') return { ok: false, reason: 'This tip does not exist.' };
  // Paid before: the same payment seen again is fine, a second payment is given back.
  if (!NOT_PAID.includes(order.status)) return order.payIntentId === payment.intentId ? { ok: true } : { ok: false, reason: 'This tip was already paid.' };
  const now = new Date();
  const billAppliedPaise = order.billPaise > 0 ? await recordBill(tx, order, payment) : null;
  for (const a of order.allocations) {
    await tx.tipAllocation.update({ where: { id: a.id }, data: { paymentStatus: 'CONFIRMED', settlementStatus: 'PENDING', confirmedAt: now } });
    await tx.tipLedgerEntry.create({ data: { key: `tip:${a.id}`, allocationId: a.id, salonId: a.salonId, staffId: a.staffId, kind: 'TIP', amountPaise: a.amountPaise } });
    await tx.tipSettlement.create({ data: { allocationId: a.id, destinationId: a.destinationId, amountPaise: a.amountPaise } });
  }
  await tx.tipOrder.update({
    where: { id: order.id },
    data: { status: 'CONFIRMED', confirmedAt: now, failureReason: null, payIntentId: payment.intentId, providerPaymentId: payment.providerPaymentId, billAppliedPaise },
  });
  return { ok: true };
}

/** The bill part of a joint payment becomes an ordinary invoice payment. Returns what the bill needed. */
async function recordBill(
  tx: Tx,
  order: { id: string; billPaise: number; billInvoiceId: string | null; customerId: string | null },
  payment: { intentId: string; providerPaymentId: string; method: string | null },
): Promise<number> {
  if (!order.billInvoiceId) return 0;
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${order.billInvoiceId} FOR UPDATE`;
  const balance = await invoiceBalancePaise(tx, order.billInvoiceId);
  const applied = Math.min(order.billPaise, Math.max(0, balance?.duePaise ?? 0));
  if (!balance || applied <= 0) return 0;
  await tx.invoicePayment.create({
    data: {
      invoiceId: order.billInvoiceId,
      salonId: balance.salonId,
      kind: InvoicePaymentKind.PAYMENT,
      method: payment.method === 'upi' ? InvoicePaymentMethod.UPI : payment.method === 'card' ? InvoicePaymentMethod.CARD : InvoicePaymentMethod.OTHER,
      amount: new Prisma.Decimal(applied).div(100),
      reference: `fastque-pay:${payment.providerPaymentId}`.slice(0, 80),
      note: 'Paid online with FastQue Pay',
      recordedByUserId: order.customerId ?? 'fastque-pay',
      idempotencyKey: `pay:${payment.intentId}`,
    },
  });
  return applied;
}

/** Null when the bill cannot be paid (void or missing). */
export async function invoiceBalancePaise(db: Pick<Tx, 'invoice'>, invoiceId: string) {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, include: { payments: { select: { kind: true, amount: true } } } });
  if (!inv || inv.status !== InvoiceStatus.ISSUED || inv.currency !== 'INR') return null;
  const paid = inv.payments.reduce((s, p) => s + (p.kind === InvoicePaymentKind.PAYMENT ? 1 : -1) * decimalStringToPaise(p.amount.toString()), 0);
  return { salonId: inv.salonId, number: inv.number, customerId: inv.customerId, duePaise: decimalStringToPaise(inv.total.toString()) - paid };
}

/** A payment attempt was seen. Never touches a tip that is already paid. */
export async function noteTipAttempt(tx: Tx, orderId: string, failed: boolean, reason: string | null): Promise<void> {
  await lockOrder(tx, orderId);
  if (failed) await setStatus(tx, orderId, OPEN, 'FAILED', reason ?? 'The payment failed.');
  else await setStatus(tx, orderId, [...OPEN, 'FAILED', 'EXPIRED'], 'PENDING', null);
}

export async function expireTipOrder(tx: Tx, orderId: string): Promise<boolean> {
  await lockOrder(tx, orderId);
  return setStatus(tx, orderId, OPEN, 'EXPIRED', 'Not paid in time.');
}

export async function cancelTipOrder(tx: Tx, orderId: string): Promise<boolean> {
  await lockOrder(tx, orderId);
  return setStatus(tx, orderId, [...OPEN, 'FAILED'], 'CANCELLED', null);
}

/** Order status follows its allocations. */
async function refreshOrder(tx: Tx, orderId: string) {
  const all = await tx.tipAllocation.findMany({ where: { orderId }, select: { paymentStatus: true } });
  const s = all.map((a) => a.paymentStatus);
  const gone: TipPaymentStatus[] = ['REFUNDED', 'REVERSED'];
  const status: TipPaymentStatus = s.every((x) => x === 'REVERSED')
    ? 'REVERSED'
    : s.every((x) => gone.includes(x))
      ? 'REFUNDED'
      : s.every((x) => x === 'CONFIRMED')
        ? 'CONFIRMED'
        : 'PARTIALLY_REFUNDED';
  await tx.tipOrder.update({ where: { id: orderId }, data: { status } });
}

const isSent = (s: { providerTransferId: string | null; lockedUntil: Date | null }) => !!s.providerTransferId || (s.lockedUntil !== null && s.lockedUntil > new Date());

/** A refund was really paid out by the provider. */
export async function applyTipRefund(tx: Tx, orderId: string, refund: { id: string; amountPaise: number }, intentId: string): Promise<void> {
  await lockOrder(tx, orderId);
  const order = await tx.tipOrder.findUnique({ where: { id: orderId }, select: { payIntentId: true } });
  // Money of another payment attempt; it never counted as a tip.
  if (order?.payIntentId !== intentId) return;
  const plan = await tx.tipRefund.findUnique({ where: { payRefundId: refund.id }, include: { allocation: true } });
  if (!plan) {
    await raiseTipAlert(tx, { key: `refund-unmapped:${refund.id}`, kind: 'REFUND_UNMAPPED', orderId, detail: 'A refund arrived that belongs to no person. Check it by hand.' });
    return;
  }
  if (plan.processedAt) return;
  const a = plan.allocation;
  if (!a) {
    if (plan.kind === 'BILL') await recordBillRefund(tx, orderId, refund);
    await tx.tipRefund.update({ where: { id: plan.id }, data: { processedAt: new Date() } });
    return;
  }
  const refunded = a.refundedPaise + plan.amountPaise;
  const settlement = await tx.tipSettlement.findUnique({ where: { allocationId: a.id } });
  // "Being sent right now" counts as sent: the amount on its way can no longer be changed.
  const sent = !!settlement && isSent(settlement);
  const net = a.amountPaise - refunded + a.adjustedPaise;
  await tx.tipLedgerEntry.create({ data: { key: `refund:${refund.id}`, allocationId: a.id, salonId: a.salonId, staffId: a.staffId, kind: 'REFUND', amountPaise: -plan.amountPaise } });
  await tx.tipAllocation.update({
    where: { id: a.id },
    data: { refundedPaise: refunded, paymentStatus: net <= 0 ? 'REFUNDED' : 'PARTIALLY_REFUNDED', ...(net <= 0 && !sent ? { settlementStatus: 'REVERSED' as const } : {}) },
  });
  // Not transferred yet: simply transfer less. Already transferred: it has to come back.
  if (settlement && !sent)
    await tx.tipSettlement.update({ where: { id: settlement.id }, data: net <= 0 ? { status: 'REVERSED', reversedPaise: settlement.amountPaise } : { amountPaise: net } });
  await tx.tipRefund.update({ where: { id: plan.id }, data: { processedAt: new Date(), reversalPaise: sent ? plan.amountPaise : 0 } });
  await refreshOrder(tx, orderId);
}

async function recordBillRefund(tx: Tx, orderId: string, refund: { id: string; amountPaise: number }) {
  const order = await tx.tipOrder.findUniqueOrThrow({ where: { id: orderId } });
  if (!order.billInvoiceId) return;
  const inv = await tx.invoice.findUnique({ where: { id: order.billInvoiceId }, select: { id: true, salonId: true } });
  if (!inv) return;
  await tx.invoicePayment.create({
    data: {
      invoiceId: inv.id,
      salonId: inv.salonId,
      kind: InvoicePaymentKind.REFUND,
      method: InvoicePaymentMethod.OTHER,
      amount: new Prisma.Decimal(refund.amountPaise).div(100),
      note: 'Refunded through FastQue Pay',
      recordedByUserId: 'fastque-pay',
      idempotencyKey: `pay-refund:${refund.id}`,
    },
  });
}

/** An approved chargeback or correction: a new entry, never a change of an old one. */
export async function applyTipAdjustment(tx: Tx, adj: { id: string; allocationId: string; kind: 'CHARGEBACK' | 'CORRECTION'; amountPaise: number; reason: string }): Promise<boolean> {
  const first = await tx.tipAllocation.findUniqueOrThrow({ where: { id: adj.allocationId } });
  await lockOrder(tx, first.orderId);
  const a = await tx.tipAllocation.findUniqueOrThrow({ where: { id: adj.allocationId } });
  const net = a.amountPaise - a.refundedPaise + a.adjustedPaise + adj.amountPaise;
  if (!a.confirmedAt || net < 0 || net > a.amountPaise) return false;
  await tx.tipLedgerEntry.create({ data: { key: `adjustment:${adj.id}`, allocationId: a.id, salonId: a.salonId, staffId: a.staffId, kind: adj.kind, amountPaise: adj.amountPaise, note: adj.reason } });
  const paymentStatus: TipPaymentStatus = net === 0 ? 'REVERSED' : net === a.amountPaise ? 'CONFIRMED' : 'PARTIALLY_REFUNDED';
  await tx.tipAllocation.update({ where: { id: a.id }, data: { adjustedPaise: a.adjustedPaise + adj.amountPaise, paymentStatus } });
  // Money not sent yet must match what the person is still owed.
  const s = await tx.tipSettlement.findUnique({ where: { allocationId: a.id } });
  if (s && !isSent(s)) {
    await tx.tipSettlement.update({ where: { id: s.id }, data: net === 0 ? { status: 'REVERSED' } : { amountPaise: net } });
    if (net === 0) await tx.tipAllocation.update({ where: { id: a.id }, data: { settlementStatus: 'REVERSED' } });
  }
  await refreshOrder(tx, a.orderId);
  return true;
}
