import { Injectable } from '@nestjs/common';
import { Prisma, TalentBookingStatus, TalentParty } from '@prisma/client';
import {
  distanceKm,
  type NotificationType,
  type TalentBookingDto,
  type TalentPaymentDto,
  type TalentShiftCard,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  EMPLOYER_INCLUDE,
  invalidState,
  notFound,
  PRO_INCLUDE,
  publicProfile,
  TalentCoreService,
} from './talent-core';

export type Tx = Prisma.TransactionClient;
export const ACTIVE: TalentBookingStatus[] = [
  'ACCEPTED',
  'ARRIVAL_PENDING',
  'CHECKED_IN',
  'STARTED',
  'COMPLETED',
  'PAYMENT_PENDING',
  'CLOSED',
  'DISPUTED',
  'DISPUTE_RESOLVED',
];
/** Bookings that use up a place on the shift. */
export const HOLDING: TalentBookingStatus[] = ['SELECTED', ...ACTIVE];

export const SHIFT_INCLUDE = {
  employer: { include: EMPLOYER_INCLUDE },
  bookings: { select: { status: true } },
} as const satisfies Prisma.TalentShiftInclude;
export type ShiftRow = Prisma.TalentShiftGetPayload<{
  include: typeof SHIFT_INCLUDE;
}>;
export const BOOKING_INCLUDE = {
  shift: { include: SHIFT_INCLUDE },
  professional: { include: PRO_INCLUDE },
  attendance: true,
  changes: { orderBy: { createdAt: 'desc' } },
  payment: { include: { entries: { orderBy: { createdAt: 'asc' } } } },
  disputes: { orderBy: { createdAt: 'desc' }, take: 1 },
} as const satisfies Prisma.TalentShiftBookingInclude;
export type BookingRow = Prisma.TalentShiftBookingGetPayload<{
  include: typeof BOOKING_INCLUDE;
}>;

/** Pay terms frozen when the booking is made. */
export interface Terms {
  payType: 'HOURLY' | 'FIXED';
  ratePaise: number;
  overtimeRatePaise: number;
  travelPaise: number;
  lateCancelPaise: number;
  freeCancelHours: number;
  breakMinutes: number;
  scheduledMinutes: number;
}
export function termsOf(s: {
  payType: string;
  ratePaise: number;
  overtimeRatePaise: number;
  travelPaise: number;
  lateCancelPaise: number;
  freeCancelHours: number;
  breakMinutes: number;
  startsAt: Date;
  endsAt: Date;
}): Terms {
  return {
    payType: s.payType as Terms['payType'],
    ratePaise: s.ratePaise,
    overtimeRatePaise: s.overtimeRatePaise,
    travelPaise: s.travelPaise,
    lateCancelPaise: s.lateCancelPaise,
    freeCancelHours: s.freeCancelHours,
    breakMinutes: s.breakMinutes,
    scheduledMinutes:
      (s.endsAt.getTime() - s.startsAt.getTime()) / 60_000 - s.breakMinutes,
  };
}

export function shiftCard(
  s: ShiftRow,
  here?: { lat: number; lng: number } | null,
): TalentShiftCard {
  const taken = s.bookings.filter((b) => HOLDING.includes(b.status)).length;
  return {
    id: s.id,
    kind: s.kind as TalentShiftCard['kind'],
    title: s.title,
    profession: s.profession,
    skills: s.skills,
    description: s.description,
    employerName: s.employer.displayName,
    employerId: s.employerId,
    verified: s.employer.salon?.verification?.status === 'APPROVED',
    city: s.city,
    locality: s.locality,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    breakMinutes: s.breakMinutes,
    positions: s.positions,
    placesLeft: Math.max(0, s.positions - taken),
    payType: s.payType as TalentShiftCard['payType'],
    ratePaise: s.ratePaise,
    overtimeRatePaise: s.overtimeRatePaise,
    travelPaise: s.travelPaise,
    lateCancelPaise: s.lateCancelPaise,
    freeCancelHours: s.freeCancelHours,
    meals: s.meals,
    mode: s.mode as TalentShiftCard['mode'],
    status: s.status,
    distanceKm:
      here && s.lat !== null && s.lng !== null
        ? Math.round(distanceKm(here, { lat: s.lat, lng: s.lng }) * 10) / 10
        : null,
    urgent: s.urgent,
  };
}

export function paymentDto(
  p: NonNullable<BookingRow['payment']>,
): TalentPaymentDto {
  const sum = (st: string) =>
    p.entries
      .filter((e) => e.status === st)
      .reduce((n, e) => n + e.amountPaise, 0);
  const confirmedPaise = sum('CONFIRMED');
  return {
    id: p.id,
    basePaise: p.basePaise,
    overtimePaise: p.overtimePaise,
    travelPaise: p.travelPaise,
    incentivePaise: p.incentivePaise,
    serviceFeePaise: p.serviceFeePaise,
    payablePaise: p.payablePaise,
    confirmedPaise,
    markedPaise: sum('MARKED'),
    balancePaise: Math.max(0, p.payablePaise - confirmedPaise),
    status: p.status,
    entries: p.entries.map((e) => ({
      id: e.id,
      amountPaise: e.amountPaise,
      method: e.method,
      reference: e.reference,
      status: e.status,
      at: e.createdAt.toISOString(),
    })),
  };
}

export type Viewer = 'EMPLOYER' | 'PROFESSIONAL' | 'ADMIN';

@Injectable()
export class TalentBookingCore {
  constructor(
    readonly prisma: PrismaService,
    readonly core: TalentCoreService,
  ) {}

  dto(
    b: BookingRow,
    viewer: Viewer,
    timeline: { toStatus: string | null; createdAt: Date }[],
  ): TalentBookingDto {
    const agreed = ACTIVE.includes(b.status);
    const a = b.attendance;
    const d = b.disputes[0];
    return {
      id: b.id,
      status: b.status,
      shift: shiftCard(b.shift),
      // The exact address and a phone number are shared only with a person who accepted.
      addressLine: viewer === 'EMPLOYER' || agreed ? b.shift.addressLine : null,
      professional:
        viewer === 'PROFESSIONAL'
          ? null
          : publicProfile(b.professional, 'talent/files'),
      phone:
        viewer === 'EMPLOYER' && b.sharePhone && agreed
          ? b.professional.user.phone
          : null,
      acceptBy: b.acceptBy?.toISOString() ?? null,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      late: b.late,
      reason: b.reason,
      createdAt: b.createdAt.toISOString(),
      attendance: a
        ? {
            inAt: a.inAt?.toISOString() ?? null,
            outAt: a.outAt?.toISOString() ?? null,
            breakMinutes: a.breakMinutes,
            workedMinutes: a.workedMinutes,
            employerStartConfirmed: !!a.startConfirmedAt,
            employerHoursConfirmed: !!a.hoursConfirmedAt,
            distanceM: a.distanceM,
          }
        : null,
      changes: b.changes.map((c) => ({
        id: c.id,
        kind: c.kind,
        proposedBy: c.proposedBy,
        minutes: c.minutes,
        inAt: c.inAt?.toISOString() ?? null,
        outAt: c.outAt?.toISOString() ?? null,
        breakMinutes: c.breakMinutes,
        reason: c.reason,
        status: c.status,
      })),
      payment: b.payment ? paymentDto(b.payment) : null,
      dispute: d
        ? {
            id: d.id,
            openedBy: d.openedBy,
            reason: d.reason,
            details: d.details,
            status: d.status,
            resolution: d.resolution,
          }
        : null,
      timeline: timeline
        .filter((t) => t.toStatus)
        .map((t) => ({ status: t.toStatus!, at: t.createdAt.toISOString() })),
    };
  }

  async list(
    where: Prisma.TalentShiftBookingWhereInput,
    viewer: Viewer,
    take = 100,
  ): Promise<TalentBookingDto[]> {
    const rows = await this.prisma.talentShiftBooking.findMany({
      where,
      include: BOOKING_INCLUDE,
      orderBy: { startsAt: 'desc' },
      take,
    });
    const events = await this.prisma.talentAuditEvent.findMany({
      where: { entityType: 'BOOKING', entityId: { in: rows.map((r) => r.id) } },
      orderBy: { createdAt: 'asc' },
      // No notes: one side's remarks are never shown to the other through the timeline.
      select: { entityId: true, toStatus: true, createdAt: true },
    });
    return rows.map((r) =>
      this.dto(
        r,
        viewer,
        events.filter((e) => e.entityId === r.id),
      ),
    );
  }

  async one(id: string, viewer: Viewer): Promise<TalentBookingDto> {
    const [b] = await this.list({ id }, viewer);
    if (!b) throw notFound('Shift not found.');
    return b;
  }

  /** Which side this user is on. Anyone else gets a 404. */
  async party(
    userId: string,
    id: string,
  ): Promise<{ b: BookingRow; side: TalentParty }> {
    const b = await this.prisma.talentShiftBooking.findUnique({
      where: { id },
      include: BOOKING_INCLUDE,
    });
    if (!b) throw notFound('Shift not found.');
    if (b.professional.userId === userId) {
      if (b.professional.status === 'DELETED') throw notFound();
      return { b, side: 'PROFESSIONAL' };
    }
    await this.core.requireEmployer(userId, b.shift.employerId).catch(() => {
      throw notFound('Shift not found.');
    });
    return { b, side: 'EMPLOYER' };
  }

  async employerBooking(userId: string, id: string): Promise<BookingRow> {
    const { b, side } = await this.party(userId, id);
    if (side !== 'EMPLOYER') throw notFound('Shift not found.');
    return b;
  }
  async myBooking(userId: string, id: string): Promise<BookingRow> {
    const { b, side } = await this.party(userId, id);
    if (side !== 'PROFESSIONAL') throw notFound('Shift not found.');
    return b;
  }

  async locked<T>(
    id: string,
    fn: (tx: Tx, b: BookingRow) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "talent_shift_bookings" WHERE "id" = ${id} FOR UPDATE`;
        return fn(
          tx,
          await tx.talentShiftBooking.findUniqueOrThrow({
            where: { id },
            include: BOOKING_INCLUDE,
          }),
        );
      });
    } catch (e) {
      throw overlapError(e);
    }
  }

  async to(
    tx: Tx,
    b: { id: string; status: TalentBookingStatus },
    status: TalentBookingStatus,
    action: string,
    actorUserId: string | null,
    data: Prisma.TalentShiftBookingUncheckedUpdateInput = {},
  ) {
    await tx.talentShiftBooking.update({
      where: { id: b.id },
      data: { ...data, status },
    });
    await this.core.audit(tx, {
      entityType: 'BOOKING',
      entityId: b.id,
      action,
      fromStatus: b.status,
      toStatus: status,
      actorUserId,
    });
  }

  need(b: { status: TalentBookingStatus }, ...allowed: TalentBookingStatus[]) {
    if (!allowed.includes(b.status))
      throw invalidState('This shift is not at the right stage for that.');
  }

  /** Re-counts places under a lock on the shift. */
  async refreshShift(tx: Tx, shiftId: string) {
    await tx.$queryRaw`SELECT "id" FROM "talent_shifts" WHERE "id" = ${shiftId} FOR UPDATE`;
    const s = await tx.talentShift.findUniqueOrThrow({
      where: { id: shiftId },
    });
    const taken = await tx.talentShiftBooking.count({
      where: { shiftId, status: { in: HOLDING } },
    });
    if (s.status === 'PUBLISHED' && taken >= s.positions)
      await tx.talentShift.update({
        where: { id: shiftId },
        data: { status: 'FILLED' },
      });
    if (s.status === 'FILLED' && taken < s.positions)
      await tx.talentShift.update({
        where: { id: shiftId },
        data: { status: s.startsAt > new Date() ? 'PUBLISHED' : 'CLOSED' },
      });
    return { shift: s, taken };
  }

  tellPro(
    b: BookingRow,
    type: NotificationType,
    key: string,
    title: string,
    body: string,
  ) {
    return this.core.notify(
      [b.professional.userId],
      type,
      `${b.id}:${key}`,
      title,
      body,
      '/talent/profile?tab=instant',
      { bookingId: b.id },
    );
  }
  async tellEmployer(
    b: BookingRow,
    type: NotificationType,
    key: string,
    title: string,
    body: string,
  ) {
    const e = b.shift.employer;
    return this.core.notify(
      await this.core.memberIds(b.shift.employerId),
      type,
      `${b.id}:${key}:e`,
      title,
      body,
      e.salonId
        ? `/dashboard/salons/${e.salonId}/hire-staff?tab=instant`
        : `/talent/employers/${e.id}?tab=instant`,
      { bookingId: b.id },
    );
  }
}

/** The database trigger's refusal, turned into an ordinary answer. */
export function overlapError(e: unknown): unknown {
  return e instanceof Error && e.message.includes('TALENT_SHIFT_OVERLAP')
    ? invalidState('This overlaps another shift that was already accepted.')
    : e;
}
