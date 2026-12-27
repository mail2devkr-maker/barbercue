import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  TIP_CHANNELS,
  TIP_CHANNEL_LABEL,
  TIP_SETTLEMENT_LABEL,
  TIP_STATUS_LABEL,
  TipErrorCode,
  refundablePaise,
  type AuthenticatedUser,
  type TipAdjustmentInput,
  type TipAdminOverviewDto,
  type TipDisputeDecisionInput,
  type TipMoneyRow,
  type TipRefundInput,
  type TipReportQuery,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PayRefundsService } from '../pay/pay-refunds.service';
import { applyTipAdjustment } from './tip-ledger';
import { TipAuditService } from './tip-audit.service';
import { TipNotifyService } from './tip-notify.service';
import { EARNED, NET, TipReportsService, csv, percent, rupees, stamp } from './tip-reports.service';
import { TipSettingsService } from './tip-settings.service';
import { PayIntentsService } from '../pay/pay-intents.service';
import { tipConflict, tipError, tipNotFound } from './tips-config';

const IST = 'Asia/Kolkata';
const PAGE = 50;

/** India-wide view, so days are Indian days. */
function range(q: { from?: string; to?: string }) {
  const end = q.to ? new Date(`${q.to}T24:00:00+05:30`) : new Date();
  const start = q.from ? new Date(`${q.from}T00:00:00+05:30`) : new Date(end.getTime() - 30 * 86_400_000);
  return { start, end };
}
const one = (r: { paise: number | null; count: number } | undefined): TipMoneyRow => ({ paise: r?.paise ?? 0, count: r?.count ?? 0 });

/** Platform view and the few things an administrator may do. Each is written down; none edits a past record. */
@Injectable()
export class TipAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: PayRefundsService,
    private readonly intents: PayIntentsService,
    private readonly audit: TipAuditService,
    private readonly notify: TipNotifyService,
    private readonly settings: TipSettingsService,
    private readonly reports: TipReportsService,
  ) {}

  // ---------------------------------------------------------------- overview

  async overview(q: TipReportQuery): Promise<TipAdminOverviewDto> {
    const { start, end } = range(q);
    const paidIn = Prisma.sql`a."confirmedAt" >= ${start} AND a."confirmedAt" < ${end}`;
    const money = (where: Prisma.Sql, value: Prisma.Sql = NET) => this.prisma.$queryRaw<Array<{ paise: number | null; count: number }>>`SELECT SUM(${value})::bigint::float8 AS paise, COUNT(*)::int AS count FROM tip_allocations a WHERE ${where}`;
    const createdIn = Prisma.sql`a."createdAt" >= ${start} AND a."createdAt" < ${end}`;
    const [confirmed, refunded, reversed, unverified, waiting, stuck, orders, fees, visits, byChannel, byCity, bySalon, config] = await Promise.all([
      money(Prisma.sql`${EARNED} AND ${paidIn}`),
      money(Prisma.sql`a."refundedPaise" > 0 AND ${paidIn}`, Prisma.sql`a."refundedPaise"`),
      money(Prisma.sql`a."adjustedPaise" < 0 AND ${paidIn}`, Prisma.sql`-a."adjustedPaise"`),
      money(Prisma.sql`a."paymentStatus"::text = 'UNVERIFIED' AND ${createdIn}`, Prisma.sql`a."amountPaise"`),
      // Money on its way or stuck matters whatever period is chosen.
      money(Prisma.sql`${EARNED} AND a."settlementStatus"::text = ANY (ARRAY['PENDING'::text,'PROCESSING'::text])`),
      money(Prisma.sql`${EARNED} AND a."settlementStatus"::text = 'FAILED'`),
      this.prisma.tipOrder.groupBy({ by: ['status'], where: { createdAt: { gte: start, lt: end }, method: 'PROVIDER' }, _count: true }),
      this.prisma.tipOrder.aggregate({ where: { confirmedAt: { gte: start, lt: end } }, _sum: { providerFeePaise: true } }),
      this.reports.adoption(Prisma.sql`TRUE`, start, end),
      this.prisma.$queryRaw<Array<{ channel: string; paise: number; count: number }>>`SELECT o.channel::text AS channel, SUM(${NET})::int AS paise, COUNT(*)::int AS count FROM tip_allocations a JOIN tip_orders o ON o.id = a."orderId" WHERE ${EARNED} AND ${paidIn} GROUP BY 1`,
      this.prisma.$queryRaw<Array<{ city: string; paise: number; count: number }>>`SELECT c.name AS city, SUM(${NET})::int AS paise, COUNT(*)::int AS count FROM tip_allocations a JOIN salons s ON s.id = a."salonId" JOIN cities c ON c.id = s."cityId" WHERE ${EARNED} AND ${paidIn} GROUP BY 1 ORDER BY 2 DESC LIMIT 50`,
      this.prisma.$queryRaw<Array<{ salonId: string; salonName: string; paise: number; count: number }>>`SELECT s.id AS "salonId", s.name AS "salonName", SUM(${NET})::int AS paise, COUNT(*)::int AS count FROM tip_allocations a JOIN salons s ON s.id = a."salonId" WHERE ${EARNED} AND ${paidIn} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 50`,
      this.settings.config(),
    ]);
    const [salonsAllowed, salonsEnabled, staffVerified, staffActive, destinationsWaiting, qrLinksIssued, qrLinksOpened, openDisputes, openAlerts] = await Promise.all([
      this.prisma.tipSalonSetting.count({ where: { allowed: true } }),
      this.prisma.tipSalonSetting.count({ where: { allowed: true, enabled: true } }),
      this.prisma.tipDestination.count({ where: { status: 'VERIFIED' } }),
      this.prisma.tipStaffProfile.count({ where: { enabled: true, staff: { tipDestinations: { some: { status: 'VERIFIED' } } } } }),
      this.prisma.tipDestination.count({ where: { status: { in: ['PENDING', 'VERIFICATION_REQUIRED'] }, staffConfirmedAt: { not: null } } }),
      this.prisma.tipLink.count({ where: { createdAt: { gte: start, lt: end } } }),
      this.prisma.tipLink.count({ where: { createdAt: { gte: start, lt: end }, openCount: { gt: 0 } } }),
      this.prisma.tipDispute.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
      this.prisma.tipAlert.count({ where: { resolvedAt: null } }),
    ]);
    const n = (...s: string[]) => orders.filter((o) => s.includes(o.status)).reduce((t, o) => t + o._count, 0);
    const paid = n('CONFIRMED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REVERSED');
    const failed = n('FAILED');
    const total = one(confirmed[0]);
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      testMode: this.intents.gateway.testMode,
      confirmed: total,
      averagePaise: total.count ? Math.round(total.paise / total.count) : 0,
      salonsAllowed,
      salonsEnabled,
      staffVerified,
      staffActive,
      destinationsWaiting,
      eligibleVisits: visits[0].eligible,
      tippedVisits: visits[0].tipped,
      adoptionPercent: percent(visits[0].tipped, visits[0].eligible),
      transactions: orders.reduce((t, o) => t + o._count, 0),
      successPercent: percent(paid, paid + failed),
      failed,
      refunded: one(refunded[0]),
      reversed: one(reversed[0]),
      unverified: one(unverified[0]),
      pendingSettlement: one(waiting[0]),
      failedSettlement: one(stuck[0]),
      providerFeesPaise: fees._sum.providerFeePaise ?? 0,
      qrLinksOpened,
      qrLinksIssued,
      openDisputes,
      openAlerts,
      byChannel: TIP_CHANNELS.map((channel) => ({ channel, paise: 0, count: 0, ...byChannel.find((c) => c.channel === channel) })) as TipAdminOverviewDto['byChannel'],
      byCity,
      bySalon,
      lastReconciliation: config.lastReconciledAt ? { at: config.lastReconciledAt.toISOString(), problems: config.lastReconcileProblems } : null,
    };
  }

  // ---------------------------------------------------------------- lists

  private transactionsWhere(q: TipReportQuery & { salonId?: string; settlement?: string }): Prisma.TipAllocationWhereInput {
    const { start, end } = range(q);
    return {
      createdAt: { gte: start, lt: end },
      ...(q.status ? { paymentStatus: q.status } : {}),
      ...(q.settlement ? { settlementStatus: q.settlement as 'FAILED' } : {}),
      ...(q.salonId ? { salonId: q.salonId } : {}),
      ...(q.channel ? { order: { channel: q.channel } } : {}),
      ...(q.q
        ? {
            OR: [
              { order: { reference: { contains: q.q, mode: 'insensitive' as const } } },
              { order: { providerPaymentId: q.q } },
              { staffName: { contains: q.q, mode: 'insensitive' as const } },
              { settlement: { is: { OR: [{ utr: q.q }, { providerTransferId: q.q }] } } },
              { order: { visit: { salon: { name: { contains: q.q, mode: 'insensitive' as const } } } } },
            ],
          }
        : {}),
    };
  }

  async transactions(q: TipReportQuery & { salonId?: string; settlement?: string }, take = q.limit) {
    const rows = await this.prisma.tipAllocation.findMany({
      where: this.transactionsWhere(q),
      include: { order: { include: { visit: { select: { salon: { select: { name: true } } } } } }, settlement: true, adjustments: { orderBy: { createdAt: 'desc' } }, refunds: { orderBy: { createdAt: 'desc' } }, destination: { select: { version: true, vpaMasked: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: take + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, take);
    return {
      nextCursor: rows.length > take ? page[page.length - 1].id : null,
      items: page.map((a) => ({
        id: a.id,
        orderId: a.orderId,
        reference: a.order.reference,
        createdAt: a.createdAt.toISOString(),
        confirmedAt: a.confirmedAt?.toISOString() ?? null,
        salonId: a.salonId,
        salonName: a.order.visit.salon.name,
        staffId: a.staffId,
        staffName: a.staffName,
        services: a.services,
        channel: a.order.channel,
        method: a.order.method,
        amountPaise: a.amountPaise,
        netPaise: a.confirmedAt ? a.amountPaise - a.refundedPaise + a.adjustedPaise : 0,
        billPaise: a.order.billAppliedPaise ?? 0,
        paymentStatus: a.paymentStatus,
        settlementStatus: a.settlementStatus,
        paymentReference: a.order.providerPaymentId,
        transferId: a.settlement?.providerTransferId ?? null,
        utr: a.settlement?.utr ?? null,
        settlementError: a.settlement?.lastError ?? null,
        failureReason: a.order.failureReason,
        account: `${a.destination.vpaMasked} (version ${a.destination.version})`,
        adjustments: a.adjustments.map((x) => ({ id: x.id, kind: x.kind, amountPaise: x.amountPaise, reason: x.reason, status: x.status })),
        refunds: a.refunds.map((x) => ({ id: x.id, amountPaise: x.amountPaise, processed: !!x.processedAt })),
      })),
    };
  }

  async transactionsCsv(actorId: string, q: TipReportQuery & { salonId?: string; settlement?: string }): Promise<Buffer> {
    const { items } = await this.transactions({ ...q, cursor: undefined }, 5000);
    await this.audit.log(null, { actorUserId: actorId, action: 'ADMIN_REPORT_EXPORTED', metadata: { rows: items.length } });
    return csv(
      ['Date', 'Reference', 'Salon', 'Staff', 'Services', 'Tip (INR)', 'Net (INR)', 'Payment', 'Bank transfer', 'Came from', 'Method', 'Payment reference', 'Transfer', 'UTR'],
      items.map((r) => [stamp(r.createdAt, IST), r.reference, r.salonName, r.staffName, r.services.join(' + '), rupees(r.amountPaise), rupees(r.netPaise), TIP_STATUS_LABEL[r.paymentStatus].en, TIP_SETTLEMENT_LABEL[r.settlementStatus].en, TIP_CHANNEL_LABEL[r.channel], r.method === 'PROVIDER' ? 'Tracked' : 'Direct UPI', r.paymentReference, r.transferId, r.utr]),
    );
  }

  async destinationsWaiting() {
    const rows = await this.prisma.tipDestination.findMany({
      where: { status: { in: ['PENDING', 'VERIFICATION_REQUIRED', 'VERIFIED'] } },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
      include: { staff: { select: { displayName: true, salonId: true, salon: { select: { name: true } }, tipProfile: { select: { enabled: true } } } } },
    });
    const hashes = await this.prisma.tipDestination.groupBy({ by: ['vpaHash'], where: { vpaHash: { in: rows.map((r) => r.vpaHash) }, status: { in: ['PENDING', 'VERIFIED'] } }, _count: true });
    return rows.map((d) => ({
      id: d.id,
      staffId: d.staffId,
      staffName: d.staff.displayName,
      salonName: d.staff.salon.name,
      version: d.version,
      status: d.status,
      holderName: d.holderName,
      vpaMasked: d.vpaMasked,
      providerAccountId: d.providerAccountId,
      submittedBy: d.submittedBy,
      confirmedByStaff: !!d.staffConfirmedAt,
      sharedWithOthers: (hashes.find((h) => h.vpaHash === d.vpaHash)?._count ?? 0) > 1,
      tipsOn: d.staff.tipProfile?.enabled ?? false,
      createdAt: d.createdAt.toISOString(),
    }));
  }

  /** Allowed salons first; type a name to find another one to open. */
  async salons(search: string | undefined) {
    const rows = await this.prisma.salon.findMany({
      where: { status: 'ACTIVE', ...(search ? { name: { contains: search, mode: 'insensitive' } } : { tipSetting: { is: { allowed: true } } }) },
      orderBy: { name: 'asc' },
      take: PAGE,
      select: { id: true, name: true, city: { select: { name: true } }, tipSetting: { select: { allowed: true, enabled: true } } },
    });
    return rows.map((s) => ({ id: s.id, name: s.name, city: s.city.name, allowed: s.tipSetting?.allowed ?? false, enabled: s.tipSetting?.enabled ?? false }));
  }

  alerts() {
    return this.prisma.tipAlert.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async resolveAlert(actorId: string, id: string, note: string): Promise<void> {
    const n = await this.prisma.tipAlert.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedById: actorId, note } });
    if (!n.count) throw tipNotFound('Alert');
    await this.audit.log(null, { actorUserId: actorId, action: 'ALERT_RESOLVED', entityId: id, metadata: { note } });
  }

  auditTrail() {
    return this.prisma.tipAuditEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }

  // ---------------------------------------------------------------- disputes

  async disputes(open: boolean) {
    const rows = await this.prisma.tipDispute.findMany({
      where: open ? { status: { in: ['OPEN', 'IN_REVIEW'] } } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { allocation: { include: { order: { select: { reference: true, visit: { select: { salon: { select: { name: true } } } } } } } } },
    });
    return rows.map((d) => ({
      id: d.id,
      allocationId: d.allocationId,
      reference: d.allocation.order.reference,
      salonName: d.allocation.order.visit.salon.name,
      staffName: d.allocation.staffName,
      amountPaise: d.allocation.amountPaise,
      raisedBy: d.raisedBy,
      reason: d.reason,
      details: d.details,
      status: d.status,
      answer: d.decisionNote,
      createdAt: d.createdAt.toISOString(),
    }));
  }

  async decideDispute(actorId: string, id: string, input: TipDisputeDecisionInput): Promise<void> {
    const d = await this.prisma.tipDispute.findUnique({ where: { id }, include: { allocation: true } });
    if (!d) throw tipNotFound('Question');
    if (d.raisedById === actorId) throw tipError(TipErrorCode.SELF_APPROVAL, 'Someone else must answer your own question.', 403);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.tipDispute.updateMany({ where: { id, status: { in: ['OPEN', 'IN_REVIEW'] } }, data: { status: input.status, decisionNote: input.note, decidedById: actorId, decidedAt: new Date() } });
      if (!n.count) throw tipConflict('This question is already closed.');
      await this.audit.log(tx, { actorUserId: actorId, action: `DISPUTE_${input.status}`, salonId: d.allocation.salonId, staffId: d.allocation.staffId, entityId: id });
    });
    await this.notify.dispute(d.raisedById, d.id, input.status, d.raisedBy === 'STAFF' ? d.allocation.salonId : null);
  }

  // ---------------------------------------------------------------- refunds and corrections

  /** Asks for a refund of one person's tip. Another administrator decides it in the FastQue Pay queue. */
  async refundTip(actor: AuthenticatedUser, allocationId: string, input: TipRefundInput) {
    const a = await this.prisma.tipAllocation.findUnique({ where: { id: allocationId }, include: { order: true } });
    if (!a) throw tipNotFound();
    return this.refund(actor, a.order, { kind: 'TIP', allocationId }, input, () => this.prisma.tipAllocation.findUniqueOrThrow({ where: { id: allocationId } }).then((x) => x.amountPaise - x.refundedPaise + x.adjustedPaise));
  }

  /** The bill part of a joint payment. */
  async refundBill(actor: AuthenticatedUser, orderId: string, input: TipRefundInput) {
    const o = await this.prisma.tipOrder.findUnique({ where: { id: orderId } });
    if (!o?.billAppliedPaise) throw tipNotFound('Bill payment');
    return this.refund(actor, o, { kind: 'BILL', allocationId: null }, input, async () => {
      const done = await this.prisma.tipRefund.aggregate({ where: { orderId, kind: 'BILL', processedAt: { not: null } }, _sum: { amountPaise: true } });
      return o.billAppliedPaise! - (done._sum.amountPaise ?? 0);
    });
  }

  private async refund(actor: AuthenticatedUser, o: { id: string; salonId: string; payIntentId: string | null; confirmedAt: Date | null; method: string }, of: { kind: string; allocationId: string | null }, input: TipRefundInput, balance: () => Promise<number>) {
    if (o.method !== 'PROVIDER' || !o.confirmedAt || !o.payIntentId) throw tipConflict('Only a payment FastQue confirmed can be refunded here.');
    const refund = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tip_orders WHERE id = ${o.id} FOR UPDATE`;
      // What another open request already asks for cannot be asked for twice.
      const planned = await tx.tipRefund.findMany({ where: { orderId: o.id, ...of, processedAt: null }, select: { payRefundId: true, amountPaise: true } });
      const live = planned.length ? await tx.payRefund.findMany({ where: { id: { in: planned.map((p) => p.payRefundId) }, status: { in: ['REQUESTED', 'APPROVED', 'PROCESSING'] } }, select: { id: true } }) : [];
      const left = refundablePaise(await balance(), []) - planned.filter((p) => live.some((l) => l.id === p.payRefundId)).reduce((t, p) => t + p.amountPaise, 0);
      const amountPaise = input.amountPaise ?? left;
      if (amountPaise <= 0 || amountPaise > left) throw tipConflict('The refund is more than what is left.', undefined, { refundablePaise: Math.max(0, left) });
      const r = await this.refunds.createRefund(o.payIntentId!, { amountPaise, reason: 'CUSTOMER_REQUEST', note: input.note ?? null, requestedById: actor.id, autoApprove: false }, tx);
      await tx.tipRefund.create({ data: { orderId: o.id, ...of, payRefundId: r.id, amountPaise } });
      await this.audit.log(tx, { actorUserId: actor.id, action: 'REFUND_REQUESTED', salonId: o.salonId, entityId: of.allocationId ?? o.id, metadata: { amountPaise, kind: of.kind, note: input.note ?? null } });
      return r;
    });
    return { refundId: refund.id, status: refund.status, amountPaise: refund.amountPaise };
  }

  async requestAdjustment(actorId: string, allocationId: string, input: TipAdjustmentInput) {
    const a = await this.prisma.tipAllocation.findUnique({ where: { id: allocationId } });
    if (!a) throw tipNotFound();
    const net = a.amountPaise - a.refundedPaise + a.adjustedPaise + input.amountPaise;
    if (!a.confirmedAt || net < 0 || net > a.amountPaise) throw tipConflict('A correction can take a confirmed tip down to zero or back up to its amount, not further.');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.tipAdjustment.create({ data: { allocationId, kind: input.kind, amountPaise: input.amountPaise, reason: input.reason, requestedById: actorId } });
      await this.audit.log(tx, { actorUserId: actorId, action: 'ADJUSTMENT_REQUESTED', salonId: a.salonId, staffId: a.staffId, entityId: r.id, metadata: { ...input, allocationId } });
      return { id: r.id, status: r.status };
    });
  }

  async adjustments() {
    const rows = await this.prisma.tipAdjustment.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { allocation: { include: { order: { select: { reference: true } } } } } });
    return rows.map((r) => ({ id: r.id, reference: r.allocation.order.reference, staffName: r.allocation.staffName, kind: r.kind, amountPaise: r.amountPaise, reason: r.reason, status: r.status, requestedById: r.requestedById, createdAt: r.createdAt.toISOString() }));
  }

  async decideAdjustment(actorId: string, id: string, approve: boolean, note: string | undefined) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.tipAdjustment.findUnique({ where: { id }, include: { allocation: { include: { staff: { select: { userId: true } } } } } });
      if (!r) throw tipNotFound('Correction');
      if (r.requestedById === actorId || r.allocation.staff.userId === actorId) throw tipError(TipErrorCode.SELF_APPROVAL, 'A second administrator must decide this correction.', 403);
      const n = await tx.tipAdjustment.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: actorId, decidedAt: new Date(), decisionNote: note ?? null } });
      if (!n.count) throw tipConflict('This correction was already decided.');
      if (approve && !(await applyTipAdjustment(tx, { id: r.id, allocationId: r.allocationId, kind: r.kind as 'CHARGEBACK', amountPaise: r.amountPaise, reason: r.reason }))) throw tipConflict('This correction no longer fits the tip.');
      await this.audit.log(tx, { actorUserId: actorId, action: approve ? 'ADJUSTMENT_APPROVED' : 'ADJUSTMENT_REJECTED', salonId: r.allocation.salonId, staffId: r.allocation.staffId, entityId: id });
      return { id, status: approve ? 'APPROVED' : 'REJECTED' };
    });
  }
}
