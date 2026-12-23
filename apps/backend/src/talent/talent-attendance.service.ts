import { createHash, randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import { Prisma, TalentBookingStatus } from '@prisma/client';
import {
  distanceKm,
  talentShiftPay,
  talentWorkedMinutes,
  TALENT_BOOKING_DISPUTABLE,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  BOOKING_INCLUDE,
  TalentBookingCore,
  type BookingRow,
  type Terms,
  type Tx,
} from './talent-booking-core';
import {
  invalid,
  invalidState,
  isUnique,
  notFound,
  TalentCoreService,
} from './talent-core';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOKEN_MS = 10 * 60_000;
const EARLY_MS = 60 * 60_000;
const hash = (code: string) =>
  createHash('sha256').update(`talent-attendance:${code}`).digest('hex');
const newCode = () =>
  [...randomBytes(10)].map((b) => ALPHABET[b & 31]).join('');

/**
 * Attendance, offline payment records and disputes. FastQue holds and moves no money: a payment is
 * real only when the professional says it arrived.
 */
@Injectable()
export class TalentAttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
    private readonly bc: TalentBookingCore,
  ) {}

  // ---------- QR / code ----------
  /** Shown by the employer on site. One use, ten minutes, only for this booking's professional. */
  async issue(userId: string, id: string, purpose: 'IN' | 'OUT') {
    const b = await this.bc.employerBooking(userId, id);
    if (purpose === 'IN') {
      this.bc.need(b, 'ACCEPTED', 'ARRIVAL_PENDING');
      this.window(b);
    } else this.bc.need(b, 'STARTED');
    const code = newCode();
    await this.prisma.$transaction([
      this.prisma.talentAttendanceToken.deleteMany({
        where: { bookingId: id, purpose, usedAt: null },
      }),
      this.prisma.talentAttendanceToken.create({
        data: {
          bookingId: id,
          purpose,
          tokenHash: hash(code),
          expiresAt: new Date(Date.now() + TOKEN_MS),
        },
      }),
    ]);
    return { code, purpose, expiresAt: new Date(Date.now() + TOKEN_MS) };
  }

  private window(b: { startsAt: Date; endsAt: Date }) {
    const now = Date.now();
    if (now < b.startsAt.getTime() - EARLY_MS)
      throw invalidState('Check-in opens one hour before the shift.');
    if (now > b.endsAt.getTime())
      throw invalidState('This shift has already ended.');
  }

  async scan(
    userId: string,
    input: { code: string; lat?: number; lng?: number },
  ) {
    const token = await this.prisma.talentAttendanceToken.findUnique({
      where: { tokenHash: hash(input.code) },
      include: { booking: { include: { professional: true } } },
    });
    // Same answer for a wrong code and for someone else's, so codes cannot be probed.
    if (!token || token.booking.professional.userId !== userId)
      throw invalid('This code is not valid for your shift.');
    const id = token.bookingId;
    await this.bc.locked(id, async (tx, b) => {
      const used = await tx.talentAttendanceToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (!used.count)
        throw invalidState(
          'This code was used or has expired. Ask for a new one.',
        );
      const now = new Date();
      if (token.purpose === 'IN') {
        this.bc.need(b, 'ACCEPTED', 'ARRIVAL_PENDING');
        this.window(b);
        const s = b.shift;
        const distanceM =
          input.lat !== undefined &&
          input.lng !== undefined &&
          s.lat !== null &&
          s.lng !== null
            ? Math.round(
                distanceKm(
                  { lat: input.lat, lng: input.lng },
                  { lat: s.lat, lng: s.lng },
                ) * 1000,
              )
            : null;
        await tx.talentAttendance.upsert({
          where: { bookingId: id },
          update: { inAt: now, distanceM },
          create: { bookingId: id, inAt: now, distanceM },
        });
        await this.bc.to(tx, b, 'CHECKED_IN', 'CHECKED_IN', userId);
      } else {
        this.bc.need(b, 'STARTED');
        await tx.talentAttendance.update({
          where: { bookingId: id },
          data: { outAt: now },
        });
        await this.core.audit(tx, {
          entityType: 'BOOKING',
          entityId: id,
          action: 'CHECKED_OUT',
          actorUserId: userId,
        });
      }
    });
    const b = await this.bc.myBooking(userId, id);
    await this.bc.tellEmployer(
      b,
      'talent.attendance',
      token.purpose,
      token.purpose === 'IN' ? 'Checked in' : 'Checked out',
      `${b.professional.fullName}: ${b.shift.title}.`,
    );
    return this.bc.one(id, 'PROFESSIONAL');
  }

  async confirmStart(userId: string, id: string) {
    await this.bc.employerBooking(userId, id);
    await this.bc.locked(id, async (tx, b) => {
      this.bc.need(b, 'CHECKED_IN');
      await tx.talentAttendance.update({
        where: { bookingId: id },
        data: { startConfirmedAt: new Date() },
      });
      await this.bc.to(tx, b, 'STARTED', 'START_CONFIRMED', userId);
    });
    return this.bc.one(id, 'EMPLOYER');
  }

  /** The professional checked out; the employer confirms the hours. Then, and only then, pay is computed. */
  async confirmHours(userId: string, id: string, breakMinutes: number) {
    const row = await this.bc.employerBooking(userId, id);
    await this.bc.locked(id, async (tx, b) => {
      this.bc.need(b, 'STARTED');
      const a = b.attendance;
      if (!a?.inAt || !a.outAt)
        throw invalidState('Wait for the professional to check out.');
      const agreed = (b.terms as unknown as Terms).breakMinutes;
      if (breakMinutes > agreed)
        throw invalid(
          `A break longer than the agreed ${agreed} minutes needs a correction the professional approves.`,
        );
      await this.finish(tx, b, a.inAt, a.outAt, breakMinutes, userId);
    });
    await this.bc.tellPro(
      row,
      'talent.attendance',
      'hours',
      'Hours confirmed',
      `Your hours for ${row.shift.title} are confirmed.`,
    );
    return this.bc.one(id, 'EMPLOYER');
  }

  private async finish(
    tx: Tx,
    b: BookingRow,
    inAt: Date,
    outAt: Date,
    breakMinutes: number,
    actor: string,
  ) {
    const t = b.terms as unknown as Terms;
    const workedMinutes = talentWorkedMinutes(
      inAt,
      outAt,
      b.startsAt,
      breakMinutes,
    );
    const approvedOvertimeMinutes = b.changes
      .filter((c) => c.kind === 'EXTENSION' && c.status === 'APPROVED')
      .reduce((n, c) => n + (c.minutes ?? 0), 0);
    const pay = talentShiftPay({
      ...t,
      workedMinutes,
      approvedOvertimeMinutes,
    });
    const now = new Date();
    const data = {
      inAt,
      outAt,
      breakMinutes,
      workedMinutes,
      startConfirmedAt: b.attendance?.startConfirmedAt ?? now,
      hoursConfirmedAt: now,
    };
    await tx.talentAttendance.upsert({
      where: { bookingId: b.id },
      update: data,
      create: { ...data, bookingId: b.id },
    });
    await this.core.audit(tx, {
      entityType: 'BOOKING',
      entityId: b.id,
      action: 'COMPLETED',
      fromStatus: b.status,
      toStatus: 'COMPLETED',
      actorUserId: actor,
    });
    const incentivePaise = b.payment?.incentivePaise ?? 0;
    const money = { ...pay, payablePaise: pay.payablePaise + incentivePaise };
    await tx.talentPayment.upsert({
      where: { bookingId: b.id },
      update: { ...money, status: 'PENDING' },
      create: { ...money, bookingId: b.id },
    });
    await this.bc.to(
      tx,
      { id: b.id, status: 'COMPLETED' },
      'PAYMENT_PENDING',
      'PAYMENT_PENDING',
      actor,
    );
  }

  // ---------- Extensions and corrections: one side proposes, the other agrees ----------
  async proposeExtension(userId: string, id: string, minutes: number) {
    const { b, side } = await this.bc.party(userId, id);
    this.bc.need(b, 'CHECKED_IN', 'STARTED');
    await this.propose(userId, b, side, { kind: 'EXTENSION', minutes });
    return this.bc.one(id, side);
  }

  async proposeCorrection(
    userId: string,
    id: string,
    c: {
      inAt: string;
      outAt?: string | null;
      breakMinutes: number;
      reason: string;
    },
  ) {
    const { b, side } = await this.bc.party(userId, id);
    this.bc.need(b, 'ACCEPTED', 'ARRIVAL_PENDING', 'CHECKED_IN', 'STARTED');
    const inAt = new Date(c.inAt);
    const outAt = c.outAt ? new Date(c.outAt) : null;
    const now = Date.now();
    if (
      inAt.getTime() > now ||
      (outAt && outAt.getTime() > now) ||
      inAt.getTime() < b.startsAt.getTime() - EARLY_MS ||
      (outAt && outAt.getTime() > b.endsAt.getTime() + 4 * 3_600_000)
    )
      throw invalid('These times do not fit this shift.');
    await this.propose(userId, b, side, {
      kind: 'CORRECTION',
      inAt,
      outAt,
      breakMinutes: c.breakMinutes,
      reason: c.reason,
    });
    return this.bc.one(id, side);
  }

  private async propose(
    userId: string,
    row: BookingRow,
    side: 'EMPLOYER' | 'PROFESSIONAL',
    data: {
      kind: string;
      minutes?: number;
      inAt?: Date;
      outAt?: Date | null;
      breakMinutes?: number;
      reason?: string;
    },
  ) {
    await this.bc.locked(row.id, async (tx, b) => {
      if (b.changes.some((c) => c.kind === data.kind && c.status === 'PENDING'))
        throw invalidState('A request like this is already waiting.');
      await tx.talentShiftChange.create({
        data: {
          ...data,
          bookingId: row.id,
          proposedBy: side,
          proposedById: userId,
        },
      });
      await this.core.audit(tx, {
        entityType: 'BOOKING',
        entityId: row.id,
        action: `${data.kind}_PROPOSED`,
        actorUserId: userId,
        note: data.reason ?? null,
      });
    });
    const key = `${data.kind}:${Date.now()}`;
    const text = `Please check a request for ${row.shift.title}.`;
    if (side === 'EMPLOYER')
      await this.bc.tellPro(
        row,
        'talent.attendance',
        key,
        'Your agreement is needed',
        text,
      );
    else
      await this.bc.tellEmployer(
        row,
        'talent.attendance',
        key,
        'Your agreement is needed',
        text,
      );
  }

  async decide(userId: string, changeId: string, approve: boolean) {
    const c = await this.prisma.talentShiftChange.findUnique({
      where: { id: changeId },
    });
    if (!c) throw notFound('Request not found.');
    const { side } = await this.bc.party(userId, c.bookingId);
    if (side === c.proposedBy)
      throw invalidState('The other side has to agree to this.');
    await this.bc.locked(c.bookingId, async (tx, b) => {
      this.bc.need(b, 'ACCEPTED', 'ARRIVAL_PENDING', 'CHECKED_IN', 'STARTED');
      const n = await tx.talentShiftChange.updateMany({
        where: { id: changeId, status: 'PENDING' },
        data: {
          status: approve ? 'APPROVED' : 'REJECTED',
          decidedById: userId,
          decidedAt: new Date(),
        },
      });
      if (!n.count) throw invalidState('This was already answered.');
      await this.core.audit(tx, {
        entityType: 'BOOKING',
        entityId: b.id,
        action: `${c.kind}_${approve ? 'APPROVED' : 'REJECTED'}`,
        actorUserId: userId,
      });
      if (!approve) return;
      if (c.kind === 'EXTENSION') {
        // The trigger re-checks overlaps against the new end time.
        await tx.talentShiftBooking.update({
          where: { id: b.id },
          data: {
            endsAt: new Date(b.endsAt.getTime() + (c.minutes ?? 0) * 60_000),
          },
        });
        return;
      }
      if (c.outAt) {
        // Both sides have now agreed on the whole record.
        await this.finish(tx, b, c.inAt!, c.outAt, c.breakMinutes ?? 0, userId);
      } else {
        const data = { inAt: c.inAt, startConfirmedAt: new Date() };
        await tx.talentAttendance.upsert({
          where: { bookingId: b.id },
          update: data,
          create: { ...data, bookingId: b.id },
        });
        if (b.status !== 'STARTED')
          await this.bc.to(tx, b, 'STARTED', 'START_AGREED', userId);
      }
    });
    return this.bc.one(c.bookingId, side);
  }

  // ---------- Payment records ----------
  private async paymentRow(tx: Tx, bookingId: string) {
    await tx.$queryRaw`SELECT "id" FROM "talent_payments" WHERE "bookingId" = ${bookingId} FOR UPDATE`;
    const p = await tx.talentPayment.findUnique({
      where: { bookingId },
      include: { entries: true },
    });
    if (!p) throw invalidState('Nothing is payable for this shift yet.');
    if (p.status === 'DISPUTED')
      throw invalidState('This payment is being reviewed.');
    const sum = (st: string) =>
      p.entries
        .filter((e) => e.status === st)
        .reduce((n, e) => n + e.amountPaise, 0);
    return { p, confirmed: sum('CONFIRMED'), marked: sum('MARKED') };
  }

  async incentive(userId: string, id: string, incentivePaise: number) {
    await this.bc.employerBooking(userId, id);
    await this.bc.locked(id, async (tx, b) => {
      this.bc.need(b, 'PAYMENT_PENDING');
      const { p } = await this.paymentRow(tx, id);
      if (incentivePaise < p.incentivePaise)
        throw invalid('An incentive can only be increased.');
      await tx.talentPayment.update({
        where: { id: p.id },
        data: {
          incentivePaise,
          payablePaise: p.payablePaise + incentivePaise - p.incentivePaise,
        },
      });
      await this.core.audit(tx, {
        entityType: 'BOOKING',
        entityId: id,
        action: 'INCENTIVE_SET',
        actorUserId: userId,
        note: String(incentivePaise),
      });
    });
    return this.bc.one(id, 'EMPLOYER');
  }

  /** "I paid this." It changes nothing for the professional until they confirm it. */
  async markPaid(
    userId: string,
    id: string,
    m: { amountPaise: number; method: string; reference?: string | null },
  ) {
    const row = await this.bc.employerBooking(userId, id);
    await this.bc.locked(id, async (tx) => {
      const { p, confirmed, marked } = await this.paymentRow(tx, id);
      if (m.amountPaise > p.payablePaise - confirmed - marked)
        throw invalid('That is more than the amount still open.');
      await tx.talentPaymentEntry.create({
        data: {
          paymentId: p.id,
          amountPaise: m.amountPaise,
          method: m.method,
          reference: m.reference || null,
          markedById: userId,
        },
      });
      await tx.talentPayment.update({
        where: { id: p.id },
        data: { status: 'EMPLOYER_MARKED_PAID' },
      });
      await this.core.audit(tx, {
        entityType: 'BOOKING',
        entityId: id,
        action: 'PAYMENT_MARKED',
        actorUserId: userId,
      });
    });
    await this.bc.tellPro(
      row,
      'talent.payment',
      `marked:${Date.now()}`,
      'Did you receive this payment?',
      `${row.shift.employer.displayName} says they paid you for ${row.shift.title}.`,
    );
    return this.bc.one(id, 'EMPLOYER');
  }

  async answerPayment(userId: string, entryId: string, received: boolean) {
    const e = await this.prisma.talentPaymentEntry.findUnique({
      where: { id: entryId },
      include: { payment: true },
    });
    if (!e) throw notFound('Payment not found.');
    const row = await this.bc.myBooking(userId, e.payment.bookingId);
    await this.bc.locked(row.id, async (tx, b) => {
      const { p, confirmed, marked } = await this.paymentRow(tx, row.id);
      const n = await tx.talentPaymentEntry.updateMany({
        where: { id: entryId, status: 'MARKED' },
        data: {
          status: received ? 'CONFIRMED' : 'REJECTED',
          decidedAt: new Date(),
        },
      });
      if (!n.count) throw invalidState('This was already answered.');
      const total = confirmed + (received ? e.amountPaise : 0);
      const waiting = marked - e.amountPaise;
      const done = total >= p.payablePaise;
      await tx.talentPayment.update({
        where: { id: p.id },
        data: {
          status: done
            ? 'CONFIRMED'
            : waiting > 0
              ? 'EMPLOYER_MARKED_PAID'
              : total > 0
                ? 'PARTIAL'
                : 'PENDING',
        },
      });
      await this.core.audit(tx, {
        entityType: 'BOOKING',
        entityId: b.id,
        action: received ? 'PAYMENT_CONFIRMED' : 'PAYMENT_REJECTED',
        actorUserId: userId,
      });
      if (done && b.status === 'PAYMENT_PENDING')
        await this.bc.to(tx, b, 'CLOSED', 'CLOSED', userId);
    });
    await this.bc.tellEmployer(
      row,
      'talent.payment',
      `${entryId}:${received}`,
      received ? 'Payment confirmed' : 'Payment not received',
      `${row.professional.fullName}: ${row.shift.title}.`,
    );
    return this.bc.one(row.id, 'PROFESSIONAL');
  }

  // ---------- Disputes ----------
  async dispute(
    userId: string,
    id: string,
    d: { reason: string; details: string },
  ) {
    const { b: row, side } = await this.bc.party(userId, id);
    try {
      await this.bc.locked(id, async (tx, b) => {
        this.bc.need(
          b,
          ...(TALENT_BOOKING_DISPUTABLE as TalentBookingStatus[]),
        );
        if (Date.now() > b.endsAt.getTime() + 30 * 86_400_000)
          throw invalidState(
            'Disputes can be opened up to 30 days after a shift.',
          );
        await tx.talentDispute.create({
          data: {
            bookingId: id,
            openedBy: side,
            openedById: userId,
            fromStatus: b.status,
            reason: d.reason,
            details: d.details,
          },
        });
        await tx.talentPayment.updateMany({
          where: { bookingId: id },
          data: { status: 'DISPUTED' },
        });
        await this.bc.to(tx, b, 'DISPUTED', 'DISPUTE_OPENED', userId);
      });
    } catch (e) {
      if (isUnique(e)) throw invalidState('A dispute is already open.');
      throw e;
    }
    const text = `A dispute was opened for ${row.shift.title}. FastQue will look at both sides.`;
    if (side === 'EMPLOYER')
      await this.bc.tellPro(
        row,
        'talent.dispute',
        'opened',
        'Dispute opened',
        text,
      );
    else
      await this.bc.tellEmployer(
        row,
        'talent.dispute',
        'opened',
        'Dispute opened',
        text,
      );
    return this.bc.one(id, side);
  }

  /** A human decision with a written reason. Records what is owed; FastQue does not pay it. */
  async resolve(
    adminId: string,
    disputeId: string,
    payablePaise: number,
    note: string,
  ) {
    const d = await this.prisma.talentDispute.findUnique({
      where: { id: disputeId },
    });
    if (!d) throw notFound('Dispute not found.');
    const row = await this.bc.locked(d.bookingId, async (tx, b) => {
      const n = await tx.talentDispute.updateMany({
        where: { id: disputeId, status: 'OPEN' },
        data: {
          status: 'RESOLVED',
          resolution: note,
          resolvedById: adminId,
          resolvedAt: new Date(),
        },
      });
      if (!n.count) throw invalidState('This dispute is already resolved.');
      const confirmed = (b.payment?.entries ?? [])
        .filter((e) => e.status === 'CONFIRMED')
        .reduce((x, e) => x + e.amountPaise, 0);
      if (payablePaise < confirmed)
        throw invalid('Money already confirmed as received cannot be reduced.');
      const settled = payablePaise <= confirmed;
      const money = {
        payablePaise,
        status: settled
          ? ('RESOLVED' as const)
          : confirmed
            ? ('PARTIAL' as const)
            : ('PENDING' as const),
      };
      await tx.talentPayment.upsert({
        where: { bookingId: b.id },
        update: money,
        create: { ...money, bookingId: b.id, basePaise: payablePaise },
      });
      // Claims that were still unanswered are void; the employer records them again if they were real.
      await tx.talentPaymentEntry.updateMany({
        where: { payment: { bookingId: b.id }, status: 'MARKED' },
        data: { status: 'REJECTED', decidedAt: new Date() },
      });
      await this.bc.to(
        tx,
        b,
        settled ? 'DISPUTE_RESOLVED' : 'PAYMENT_PENDING',
        'DISPUTE_RESOLVED',
        adminId,
      );
      return b;
    });
    const text = `The dispute for ${row.shift.title} was decided.`;
    await this.bc.tellPro(
      row,
      'talent.dispute',
      disputeId,
      'Dispute decided',
      text,
    );
    await this.bc.tellEmployer(
      row,
      'talent.dispute',
      disputeId,
      'Dispute decided',
      text,
    );
    return this.bc.one(d.bookingId, 'ADMIN');
  }

  // ---------- Admin lists ----------
  async adminBookings(q: { status?: string; page: number }) {
    const where: Prisma.TalentShiftBookingWhereInput = q.status
      ? { status: q.status as TalentBookingStatus }
      : {};
    const [total, rows] = await Promise.all([
      this.prisma.talentShiftBooking.count({ where }),
      this.prisma.talentShiftBooking.findMany({
        where,
        include: BOOKING_INCLUDE,
        orderBy: { startsAt: 'desc' },
        skip: (q.page - 1) * 25,
        take: 25,
      }),
    ]);
    return {
      total,
      page: q.page,
      pageSize: 25,
      items: rows.map((r) => this.bc.dto(r, 'ADMIN', [])),
    };
  }
  async adminUrgent() {
    const rows = await this.prisma.talentShift.findMany({
      where: {
        status: 'PUBLISHED',
        startsAt: { lte: new Date(Date.now() + 24 * 3_600_000) },
      },
      include: {
        employer: { select: { displayName: true } },
        bookings: { select: { status: true } },
      },
      orderBy: { startsAt: 'asc' },
      take: 100,
    });
    return rows.map((s) => ({
      id: s.id,
      title: s.title,
      employerName: s.employer.displayName,
      city: s.city,
      startsAt: s.startsAt,
      positions: s.positions,
      urgent: s.urgent,
      notified: !!s.notifiedAt,
      waiting: s.bookings.filter((b) => b.status === 'APPLIED').length,
    }));
  }
}
