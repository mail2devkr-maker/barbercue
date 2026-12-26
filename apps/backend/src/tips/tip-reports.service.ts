import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  TIP_CHANNEL_LABEL,
  TIP_CHANNELS,
  TIP_SETTLEMENT_LABEL,
  TIP_STATUS_LABEL,
  csvSafeCell,
  type AuthenticatedUser,
  type TipCashDto,
  type TipCashInput,
  type TipDestinationStatus,
  type TipDisputeInput,
  type TipMoneyRow,
  type TipOwnerDashboardDto,
  type TipReportQuery,
  type TipStaffDashboardDto,
  type TipStaffRowDto,
  type TipTrendPoint,
} from '@barbercue/shared';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { addZonedCalendarDays, utcToZonedDateStr, zonedDateToDayOfWeek, zonedWallTimeToUtc } from '../common/timezone/timezone';
import { PrismaService } from '../prisma/prisma.service';
import { TipAuditService } from './tip-audit.service';
import { TipDestinationsService } from './tip-destinations.service';
import { TipSettingsService } from './tip-settings.service';
import { renderTipStatement } from './tip-statement-pdf';
import { tipConflict, tipNotFound } from './tips-config';

const EXPORT_MAX = 5000;
const DEFAULT_TZ = 'Asia/Kolkata';
/** Money that is really there: confirmed, less what went back. */
export const NET = Prisma.sql`(a."amountPaise" - a."refundedPaise" + a."adjustedPaise")`;
export const EARNED = Prisma.sql`a."confirmedAt" IS NOT NULL AND a."paymentStatus"::text = ANY (ARRAY['CONFIRMED'::text,'PARTIALLY_REFUNDED'::text])`;

interface DayRow {
  day: string;
  paise: number;
  count: number;
}

const monday = (d: string) => addZonedCalendarDays(d, -((zonedDateToDayOfWeek(d) + 6) % 7));
const sum = (rows: DayRow[]): TipMoneyRow => rows.reduce((t, r) => ({ paise: t.paise + r.paise, count: t.count + r.count }), { paise: 0, count: 0 });

/** One point per period, empty ones too, so a chart never hides a quiet day. Exported for tests. */
export function trend(days: DayRow[], starts: string[]): TipTrendPoint[] {
  return starts.map((date, i) => ({ date, ...sum(days.filter((d) => d.day >= date && (i + 1 >= starts.length || d.day < starts[i + 1]))) }));
}
export const lastDays = (today: string, n: number) => Array.from({ length: n }, (_, i) => addZonedCalendarDays(today, i - n + 1));
export const lastWeeks = (today: string, n: number) => Array.from({ length: n }, (_, i) => addZonedCalendarDays(monday(today), (i - n + 1) * 7));
export function lastMonths(today: string, n: number): string[] {
  const [y, m] = today.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - n + i, 1)).toISOString().slice(0, 10));
}

const rowInclude = {
  order: {
    include: {
      visit: { select: { bookingId: true, queueEntryId: true, salon: { select: { name: true } } } },
    },
  },
  settlement: { select: { utr: true } },
} satisfies Prisma.TipAllocationInclude;
type Row = Prisma.TipAllocationGetPayload<{ include: typeof rowInclude }>;

/** What staff and owners see. Staff see their own tips; owners see sums and exceptions, never accounts. */
@Injectable()
export class TipReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalonAccessService,
    private readonly destinations: TipDestinationsService,
    private readonly settings: TipSettingsService,
    private readonly audit: TipAuditService,
  ) {}

  private days(where: Prisma.Sql, tz: string): Promise<DayRow[]> {
    return this.prisma.$queryRaw<DayRow[]>`
      SELECT to_char(a."confirmedAt" AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day, SUM(${NET})::int AS paise, COUNT(*)::int AS count
      FROM tip_allocations a WHERE ${EARNED} AND ${where} GROUP BY 1 ORDER BY 1`;
  }

  // ---------------------------------------------------------------- staff member

  async staffDashboard(userId: string, salonId: string): Promise<TipStaffDashboardDto> {
    const s = await this.destinations.ownStaff(userId, salonId);
    const tz = s.salon.timezone ?? DEFAULT_TZ;
    const mine = Prisma.sql`a."staffId" = ${s.id}`;
    const [days, [people], states, cash] = await Promise.all([
      this.days(mine, tz),
      this.prisma.$queryRaw<Array<{ customers: number; highest: number | null }>>`
        SELECT COUNT(DISTINCT COALESCE(o."customerId", o."visitId"))::int AS customers, MAX(${NET})::int AS highest
        FROM tip_allocations a JOIN tip_orders o ON o.id = a."orderId" WHERE ${EARNED} AND ${mine}`,
      this.prisma.$queryRaw<Array<{ payment: string; settlement: string; amount: number; net: number; returned: number; count: number }>>`
        SELECT a."paymentStatus"::text AS payment, a."settlementStatus"::text AS settlement, SUM(a."amountPaise")::int AS amount, SUM(${NET})::int AS net,
               SUM(a."refundedPaise" - a."adjustedPaise")::int AS returned, COUNT(*)::int AS count
        FROM tip_allocations a WHERE ${mine} GROUP BY 1, 2`,
      this.prisma.tipCashRecord.aggregate({ where: { staffId: s.id, removedAt: null }, _sum: { amountPaise: true }, _count: true }),
    ]);
    const today = utcToZonedDateStr(new Date(), tz);
    const yesterday = addZonedCalendarDays(today, -1);
    const lifetime = sum(days);
    const earned = ['CONFIRMED', 'PARTIALLY_REFUNDED'];
    const add = (f: (x: (typeof states)[number]) => boolean, k: 'amount' | 'net' | 'returned'): TipMoneyRow =>
      states.filter(f).reduce((t, x) => ({ paise: t.paise + x[k], count: t.count + x.count }), { paise: 0, count: 0 });
    return {
      today: sum(days.filter((d) => d.day === today)),
      yesterday: sum(days.filter((d) => d.day === yesterday)),
      week: sum(days.filter((d) => d.day >= monday(today))),
      month: sum(days.filter((d) => d.day >= `${today.slice(0, 8)}01`)),
      lifetime,
      customers: people.customers,
      averagePaise: lifetime.count ? Math.round(lifetime.paise / lifetime.count) : 0,
      highestPaise: people.highest ?? 0,
      pendingPayments: add((x) => ['INITIATED', 'PENDING'].includes(x.payment), 'amount'),
      pendingSettlement: add((x) => earned.includes(x.payment) && ['PENDING', 'PROCESSING'].includes(x.settlement), 'net'),
      settled: add((x) => earned.includes(x.payment) && x.settlement === 'SETTLED', 'net'),
      settlementFailed: add((x) => earned.includes(x.payment) && x.settlement === 'FAILED', 'net'),
      failed: add((x) => x.payment === 'FAILED', 'amount'),
      reversed: add((x) => ['REFUNDED', 'REVERSED', 'PARTIALLY_REFUNDED'].includes(x.payment), 'returned'),
      unverified: add((x) => x.payment === 'UNVERIFIED', 'amount'),
      cash: { paise: cash._sum.amountPaise ?? 0, count: cash._count },
      daily: trend(days, lastDays(today, 14)),
      weekly: trend(days.filter((d) => d.day >= lastWeeks(today, 8)[0]), lastWeeks(today, 8)),
      monthly: trend(days.filter((d) => d.day >= lastMonths(today, 6)[0]), lastMonths(today, 6)),
    };
  }

  /** Attempts nobody paid are noise; everything the person may ask about is listed. */
  private rowsWhere(base: Prisma.TipAllocationWhereInput, q: TipReportQuery, tz: string): Prisma.TipAllocationWhereInput {
    const from = q.from ? zonedWallTimeToUtc(q.from, '00:00', tz) : null;
    const to = q.to ? zonedWallTimeToUtc(addZonedCalendarDays(q.to, 1), '00:00', tz) : null;
    return {
      AND: [
        base,
        { paymentStatus: q.status ?? { notIn: ['CREATED', 'CANCELLED', 'EXPIRED'] } },
        ...(from ? [{ createdAt: { gte: from } }] : []),
        ...(to ? [{ createdAt: { lt: to } }] : []),
        ...(q.channel ? [{ order: { channel: q.channel } }] : []),
        ...(q.q
          ? [
              {
                OR: [
                  { order: { reference: { contains: q.q, mode: 'insensitive' as const } } },
                  { order: { message: { contains: q.q, mode: 'insensitive' as const } } },
                  { order: { providerPaymentId: q.q } },
                  { settlement: { is: { utr: q.q } } },
                  { services: { has: q.q } },
                ],
              },
            ]
          : []),
      ],
    };
  }

  async staffTransactions(userId: string, salonId: string, q: TipReportQuery): Promise<{ items: TipStaffRowDto[]; nextCursor: string | null }> {
    const s = await this.destinations.ownStaff(userId, salonId);
    const rows = await this.prisma.tipAllocation.findMany({
      where: this.rowsWhere({ staffId: s.id }, q, s.salon.timezone ?? DEFAULT_TZ),
      include: rowInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    return { items: await this.staffRows(page), nextCursor: rows.length > q.limit ? page[page.length - 1].id : null };
  }

  private async staffRows(rows: Row[]): Promise<TipStaffRowDto[]> {
    const b = rows.flatMap((r) => r.order.visit.bookingId ?? []);
    const e = rows.flatMap((r) => r.order.visit.queueEntryId ?? []);
    const [invoices, profiles] = await Promise.all([
      this.prisma.invoice.findMany({ where: { status: 'ISSUED', OR: [{ bookingId: { in: b } }, { queueEntryId: { in: e } }] }, select: { number: true, bookingId: true, queueEntryId: true } }),
      this.prisma.userProfile.findMany({ where: { userId: { in: rows.flatMap((r) => (r.order.anonymous ? [] : (r.order.customerId ?? []))) } }, select: { userId: true, displayName: true } }),
    ]);
    return rows.map((r) => {
      const v = r.order.visit;
      // Who did not finish paying is nobody's business, least of all the person waiting for a tip.
      const given = !!r.confirmedAt || r.paymentStatus === 'UNVERIFIED';
      const named = given && !r.order.anonymous;
      return {
        id: r.id,
        reference: r.order.reference,
        amountPaise: r.amountPaise,
        netPaise: r.confirmedAt ? r.amountPaise - r.refundedPaise + r.adjustedPaise : 0,
        createdAt: r.createdAt.toISOString(),
        confirmedAt: r.confirmedAt?.toISOString() ?? null,
        salonName: v.salon.name,
        // Hiding the name but showing the booking would give the name away.
        bookingId: named ? v.bookingId : null,
        invoiceNumber: named ? (invoices.find((i) => (i.bookingId && i.bookingId === v.bookingId) || (i.queueEntryId && i.queueEntryId === v.queueEntryId))?.number ?? null) : null,
        services: r.services,
        channel: r.order.channel,
        method: r.order.method,
        paymentStatus: r.paymentStatus,
        settlementStatus: r.settlementStatus,
        paymentReference: r.order.providerPaymentId ?? r.order.reportedUtr,
        utr: r.settlement?.utr ?? null,
        message: given ? r.order.message : null,
        customerName: named ? (r.order.displayName ?? profiles.find((p) => p.userId === r.order.customerId)?.displayName ?? null) : null,
        staffAcknowledged: r.staffAcknowledged,
      };
    });
  }

  private async staffExport(userId: string, salonId: string, q: TipReportQuery) {
    const s = await this.destinations.ownStaff(userId, salonId);
    const tz = s.salon.timezone ?? DEFAULT_TZ;
    const rows = await this.prisma.tipAllocation.findMany({ where: this.rowsWhere({ staffId: s.id }, q, tz), include: rowInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: EXPORT_MAX });
    return { s, tz, rows: await this.staffRows(rows) };
  }

  async staffCsv(userId: string, salonId: string, q: TipReportQuery): Promise<Buffer> {
    const { rows, tz } = await this.staffExport(userId, salonId, q);
    return csv(
      ['Date', 'Reference', 'Salon', 'Services', 'Tip (INR)', 'Counts as earned (INR)', 'Payment', 'Bank transfer', 'Came from', 'Booking', 'Invoice', 'Payment reference', 'UTR', 'Customer', 'Message'],
      rows.map((r) => [stamp(r.createdAt, tz), r.reference, r.salonName, r.services.join(' + '), rupees(r.amountPaise), rupees(r.netPaise), TIP_STATUS_LABEL[r.paymentStatus].en, TIP_SETTLEMENT_LABEL[r.settlementStatus].en, TIP_CHANNEL_LABEL[r.channel], r.bookingId, r.invoiceNumber, r.paymentReference, r.utr, r.customerName ?? 'Not shown', r.message]),
    );
  }

  async staffPdf(userId: string, salonId: string, q: TipReportQuery): Promise<Buffer> {
    const { s, rows, tz } = await this.staffExport(userId, salonId, q);
    return renderTipStatement({ staffName: s.displayName, salonName: s.salon.name, from: q.from ?? null, to: q.to ?? null, timeZone: tz, rows, truncated: rows.length === EXPORT_MAX });
  }

  /** "Yes, it arrived" for a direct UPI tip. A note between the two of them; the tip stays unverified. */
  async acknowledge(userId: string, salonId: string, allocationId: string, received: boolean): Promise<void> {
    const s = await this.destinations.ownStaff(userId, salonId);
    const n = await this.prisma.tipAllocation.updateMany({ where: { id: allocationId, staffId: s.id, paymentStatus: 'UNVERIFIED' }, data: { staffAcknowledged: received, staffAcknowledgedAt: new Date() } });
    if (!n.count) throw tipNotFound();
  }

  // ---------------------------------------------------------------- cash, for the person's own notes

  async listCash(userId: string, salonId: string): Promise<TipCashDto[]> {
    const s = await this.destinations.ownStaff(userId, salonId);
    return (await this.prisma.tipCashRecord.findMany({ where: { staffId: s.id, removedAt: null }, orderBy: [{ receivedOn: 'desc' }, { createdAt: 'desc' }], take: 200 })).map(toCash);
  }

  async addCash(userId: string, salonId: string, input: TipCashInput): Promise<TipCashDto> {
    const s = await this.destinations.ownStaff(userId, salonId);
    if (input.receivedOn > utcToZonedDateStr(new Date(), s.salon.timezone ?? DEFAULT_TZ)) throw tipConflict('The day cannot be in the future.');
    if (input.bookingId && !(await this.prisma.booking.findFirst({ where: { id: input.bookingId, salonId }, select: { id: true } }))) throw tipNotFound('Booking');
    return toCash(await this.prisma.tipCashRecord.create({ data: { staffId: s.id, amountPaise: input.amountPaise, receivedOn: new Date(`${input.receivedOn}T00:00:00Z`), bookingId: input.bookingId ?? null, note: input.note || null } }));
  }

  async removeCash(userId: string, salonId: string, id: string): Promise<void> {
    const s = await this.destinations.ownStaff(userId, salonId);
    const n = await this.prisma.tipCashRecord.updateMany({ where: { id, staffId: s.id, removedAt: null }, data: { removedAt: new Date() } });
    if (!n.count) throw tipNotFound('Cash note');
  }

  // ---------------------------------------------------------------- questions about a tip

  async disputeAsStaff(userId: string, salonId: string, allocationId: string, input: TipDisputeInput) {
    const s = await this.destinations.ownStaff(userId, salonId);
    const a = await this.prisma.tipAllocation.findFirst({ where: { id: allocationId, staffId: s.id }, select: { id: true, salonId: true, staffId: true } });
    return this.dispute(userId, 'STAFF', a, input);
  }

  async disputeAsCustomer(userId: string, allocationId: string, input: TipDisputeInput) {
    const a = await this.prisma.tipAllocation.findFirst({ where: { id: allocationId, order: { customerId: userId } }, select: { id: true, salonId: true, staffId: true } });
    return this.dispute(userId, 'CUSTOMER', a, input);
  }

  private async dispute(userId: string, raisedBy: 'STAFF' | 'CUSTOMER', a: { id: string; salonId: string; staffId: string } | null, input: TipDisputeInput) {
    if (!a) throw tipNotFound();
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tip_allocations WHERE id = ${a.id} FOR UPDATE`;
      if (await tx.tipDispute.findFirst({ where: { allocationId: a.id, raisedById: userId, status: { in: ['OPEN', 'IN_REVIEW'] } }, select: { id: true } })) throw tipConflict('You already asked about this tip. FastQue will answer.');
      const d = await tx.tipDispute.create({ data: { allocationId: a.id, raisedById: userId, raisedBy, reason: input.reason, details: input.details || null } });
      await this.audit.log(tx, { actorUserId: userId, action: 'DISPUTE_OPENED', salonId: a.salonId, staffId: a.staffId, entityId: d.id, metadata: { reason: input.reason } });
      return { id: d.id, status: d.status };
    });
  }

  async disputesOf(userId: string) {
    const rows = await this.prisma.tipDispute.findMany({ where: { raisedById: userId }, orderBy: { createdAt: 'desc' }, take: 50, include: { allocation: { select: { order: { select: { reference: true } } } } } });
    return rows.map((d) => ({ id: d.id, allocationId: d.allocationId, reference: d.allocation.order.reference, reason: d.reason, status: d.status, answer: d.decisionNote, createdAt: d.createdAt.toISOString() }));
  }

  // ---------------------------------------------------------------- owner

  async ownerDashboard(actor: AuthenticatedUser, salonId: string, q: TipReportQuery): Promise<TipOwnerDashboardDto> {
    await this.access.assertOwnerOrAdminAccess(actor.id, salonId);
    const salon = await this.prisma.salon.findUniqueOrThrow({ where: { id: salonId }, select: { ownerUserId: true, timezone: true } });
    const tz = salon.timezone ?? DEFAULT_TZ;
    const today = utcToZonedDateStr(new Date(), tz);
    const from = q.from ?? addZonedCalendarDays(today, -29);
    const to = q.to ?? today;
    const start = zonedWallTimeToUtc(from, '00:00', tz)!;
    const end = zonedWallTimeToUtc(addZonedCalendarDays(to, 1), '00:00', tz)!;
    const inRange = Prisma.sql`a."confirmedAt" >= ${start} AND a."confirmedAt" < ${end}`;
    const here = Prisma.sql`${EARNED} AND a."salonId" = ${salonId} AND ${inRange}`;
    const [days, byChannel, byService, byBranch, [people], [visits], money, staff, problems, settings] = await Promise.all([
      this.days(Prisma.sql`a."salonId" = ${salonId} AND ${inRange}`, tz),
      this.prisma.$queryRaw<Array<{ channel: string; paise: number; count: number }>>`SELECT o.channel::text AS channel, SUM(${NET})::int AS paise, COUNT(*)::int AS count FROM tip_allocations a JOIN tip_orders o ON o.id = a."orderId" WHERE ${here} GROUP BY 1`,
      this.prisma.$queryRaw<Array<{ service: string; paise: number; count: number }>>`SELECT array_to_string(a.services, ' + ') AS service, SUM(${NET})::int AS paise, COUNT(*)::int AS count FROM tip_allocations a WHERE ${here} GROUP BY 1 ORDER BY 2 DESC LIMIT 20`,
      this.prisma.$queryRaw<Array<{ salonId: string; salonName: string; paise: number; count: number }>>`SELECT s.id AS "salonId", s.name AS "salonName", SUM(${NET})::int AS paise, COUNT(*)::int AS count FROM tip_allocations a JOIN salons s ON s.id = a."salonId" WHERE ${EARNED} AND ${inRange} AND (s.id = ${salonId} OR (s."ownerUserId" = ${actor.id} AND s."ownerUserId" = ${salon.ownerUserId})) GROUP BY 1, 2 ORDER BY 2`,
      this.prisma.$queryRaw<Array<{ n: number }>>`SELECT COUNT(DISTINCT COALESCE(o."customerId", o."visitId"))::int AS n FROM tip_allocations a JOIN tip_orders o ON o.id = a."orderId" WHERE ${here}`,
      this.adoption(Prisma.sql`v."salonId" = ${salonId}`, start, end),
      this.prisma.$queryRaw<Array<{ settlement: string; paise: number }>>`SELECT a."settlementStatus"::text AS settlement, SUM(${NET})::int AS paise FROM tip_allocations a WHERE ${here} GROUP BY 1`,
      this.prisma.salonStaff.findMany({ where: { salonId, accessRevokedAt: null }, orderBy: { displayName: 'asc' }, select: { id: true, displayName: true, tipProfile: { select: { enabled: true } }, tipDestinations: { orderBy: { version: 'desc' }, take: 5, select: { status: true, staffConfirmedAt: true } } } }),
      this.prisma.tipAllocation.count({ where: { salonId, settlementStatus: 'FAILED' } }),
      this.settings.salonDto(salonId),
    ]);
    const confirmed = sum(days);
    const settled = (s: string[]) => money.filter((m) => s.includes(m.settlement)).reduce((t, m) => t + m.paise, 0);
    return {
      settings,
      confirmed,
      averagePaise: confirmed.count ? Math.round(confirmed.paise / confirmed.count) : 0,
      customers: people.n,
      eligibleVisits: visits.eligible,
      tippedVisits: visits.tipped,
      adoptionPercent: percent(visits.tipped, visits.eligible),
      trend: trend(days, rangeStarts(from, to)),
      byChannel: TIP_CHANNELS.map((channel) => ({ channel, paise: 0, count: 0, ...byChannel.find((c) => c.channel === channel) })) as TipOwnerDashboardDto['byChannel'],
      byService,
      byBranch,
      pendingSettlementPaise: settled(['PENDING', 'PROCESSING']),
      settledPaise: settled(['SETTLED']),
      settlementProblems: problems,
      staff: staff.map((s) => {
        const shown = s.tipDestinations.find((d) => d.status === 'VERIFIED') ?? s.tipDestinations[0];
        return {
          staffId: s.id,
          name: s.displayName,
          enabled: s.tipProfile?.enabled ?? false,
          destinationStatus: (shown?.status ?? 'NONE') as TipDestinationStatus | 'NONE',
          awaitingStaffConfirmation: s.tipDestinations.some((d) => d.status === 'PENDING' && !d.staffConfirmedAt),
        };
      }),
    };
  }

  /** Completed visits with a known performer, and how many of them were tipped. */
  adoption(where: Prisma.Sql, start: Date, end: Date) {
    return this.prisma.$queryRaw<Array<{ eligible: number; tipped: number }>>`
      SELECT COUNT(*)::int AS eligible,
             COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM tip_orders o WHERE o."visitId" = v.id AND o."confirmedAt" IS NOT NULL))::int AS tipped
      FROM tip_visits v
      WHERE ${where} AND v."completedAt" >= ${start} AND v."completedAt" < ${end}
        AND EXISTS (SELECT 1 FROM tip_visit_credits c WHERE c."visitId" = v.id AND c."supersededAt" IS NULL AND c."staffId" IS NOT NULL)`;
  }

  /** Transfers that need attention, by name, without any account detail. */
  async ownerExceptions(actor: AuthenticatedUser, salonId: string) {
    await this.access.assertOwnerOrAdminAccess(actor.id, salonId);
    const rows = await this.prisma.tipAllocation.findMany({ where: { salonId, settlementStatus: 'FAILED' }, orderBy: { confirmedAt: 'desc' }, take: 100, include: { order: { select: { reference: true } } } });
    return rows.map((r) => ({ reference: r.order.reference, staffName: r.staffName, confirmedAt: r.confirmedAt?.toISOString() ?? null, note: 'FastQue is looking into it. The tip still belongs to this person.' }));
  }

  /** Totals per day, service and way of paying. No names: tips are not a staff ranking. */
  async ownerCsv(actor: AuthenticatedUser, salonId: string, q: TipReportQuery): Promise<Buffer> {
    await this.access.assertOwnerOrAdminAccess(actor.id, salonId);
    const salon = await this.prisma.salon.findUniqueOrThrow({ where: { id: salonId }, select: { timezone: true } });
    const tz = salon.timezone ?? DEFAULT_TZ;
    const today = utcToZonedDateStr(new Date(), tz);
    const start = zonedWallTimeToUtc(q.from ?? addZonedCalendarDays(today, -29), '00:00', tz)!;
    const end = zonedWallTimeToUtc(addZonedCalendarDays(q.to ?? today, 1), '00:00', tz)!;
    const rows = await this.prisma.$queryRaw<Array<{ day: string; service: string; channel: keyof typeof TIP_CHANNEL_LABEL; settlement: keyof typeof TIP_SETTLEMENT_LABEL; count: number; paise: number }>>`
      SELECT to_char(a."confirmedAt" AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day, array_to_string(a.services, ' + ') AS service, o.channel::text AS channel, a."settlementStatus"::text AS settlement, COUNT(*)::int AS count, SUM(${NET})::int AS paise
      FROM tip_allocations a JOIN tip_orders o ON o.id = a."orderId"
      WHERE ${EARNED} AND a."salonId" = ${salonId} AND a."confirmedAt" >= ${start} AND a."confirmedAt" < ${end}
      GROUP BY 1, 2, 3, 4 ORDER BY 1, 2 LIMIT ${EXPORT_MAX}`;
    await this.audit.log(null, { actorUserId: actor.id, action: 'OWNER_REPORT_EXPORTED', salonId });
    return csv(['Date', 'Services', 'Came from', 'Bank transfer', 'Tips', 'Confirmed tips (INR)'], rows.map((r) => [r.day, r.service, TIP_CHANNEL_LABEL[r.channel], TIP_SETTLEMENT_LABEL[r.settlement].en, r.count, rupees(r.paise)]));
  }
}

export const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
export const rupees = (paise: number) => (paise / 100).toFixed(2);

/** By day for up to a month, by week for up to half a year, then by month. */
export function rangeStarts(from: string, to: string): string[] {
  const n = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (n <= 0) return [from];
  if (n <= 31) return Array.from({ length: n }, (_, i) => addZonedCalendarDays(from, i));
  if (n <= 184) return Array.from({ length: Math.ceil(n / 7) }, (_, i) => addZonedCalendarDays(from, i * 7));
  const out = [from];
  for (let [y, m] = from.split('-').map(Number); ; m++) {
    const d = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    if (d > to) return out;
    out.push(d);
  }
}

export function stamp(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(iso));
}

export function csv(head: string[], rows: unknown[][]): Buffer {
  return Buffer.from(`\uFEFF${[head, ...rows].map((r) => r.map(csvSafeCell).join(',')).join('\r\n')}\r\n`, 'utf8');
}

const toCash = (c: { id: string; amountPaise: number; receivedOn: Date; bookingId: string | null; note: string | null; createdAt: Date }): TipCashDto => ({
  id: c.id,
  amountPaise: c.amountPaise,
  receivedOn: c.receivedOn.toISOString().slice(0, 10),
  bookingId: c.bookingId,
  note: c.note,
  createdAt: c.createdAt.toISOString(),
});
