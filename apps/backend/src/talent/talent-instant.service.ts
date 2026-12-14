import { randomUUID } from 'crypto';
import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  distanceKm,
  inQuietHours,
  istDay,
  istMinutes,
  screenTalentAd,
  TalentErrorCode,
  TALENT_BOOKING_CANCELLABLE,
  TALENT_LIMITS,
  type TalentEarnings,
  type TalentInstantProfileDto,
  type TalentInstantProfileInput,
  type TalentShiftInput,
} from '@barbercue/shared';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  BOOKING_INCLUDE,
  overlapError,
  SHIFT_INCLUDE,
  shiftCard,
  TalentBookingCore,
  termsOf,
  type ShiftRow,
  type Terms,
  type Tx,
} from './talent-booking-core';
import { TalentProfessionalsService } from './talent-professionals.service';
import {
  fail,
  invalid,
  invalidState,
  isUnique,
  LIVE_EMPLOYER,
  notFound,
  PRO_INCLUDE,
  publicProfile,
  TalentCoreService,
} from './talent-core';

const RECONFIRM_DAYS = 14;
const ARRIVAL_MS = 60 * 60_000;
const LOCKING = [
  'ACCEPTED',
  'ARRIVAL_PENDING',
  'CHECKED_IN',
  'STARTED',
] as const;

const PRO_FOR_MATCH = {
  instant: true,
  timeOff: true,
  skills: true,
} as const satisfies Prisma.TalentProfessionalInclude;
type MatchPro = Prisma.TalentProfessionalGetPayload<{
  include: typeof PRO_FOR_MATCH;
}>;

/** Why a professional fits a shift, or null when they do not. Rules only: no hidden score. */
export function fits(
  p: MatchPro,
  s: {
    kind: string;
    profession: string;
    skills: string[];
    city: string;
    lat: number | null;
    lng: number | null;
    startsAt: Date;
    endsAt: Date;
  },
  now = new Date(),
): string[] | null {
  const i = p.instant;
  if (!i?.enabled || i.expiresAt <= now) return null;
  if (p.availability.includes('NOT_LOOKING')) return null;
  if (s.kind === 'EMERGENCY' && !i.emergency) return null;
  const skill = s.skills.filter((k) =>
    p.skills.some((x) => x.nameKey === k.toLowerCase()),
  );
  if (p.category !== s.profession && !skill.length) return null;
  const km =
    i.lat !== null && i.lng !== null && s.lat !== null && s.lng !== null
      ? distanceKm({ lat: i.lat, lng: i.lng }, { lat: s.lat, lng: s.lng })
      : null;
  const city = [p.city, ...i.cities].some(
    (c) => c.trim().toLowerCase() === s.city.trim().toLowerCase(),
  );
  if (km !== null ? km > i.travelKm : !city) return null;
  const nowOk =
    !!i.availableNowUntil &&
    i.availableNowUntil > now &&
    s.startsAt <= i.availableNowUntil;
  const start = istMinutes(s.startsAt);
  const end = start + (s.endsAt.getTime() - s.startsAt.getTime()) / 60_000;
  const weekly =
    i.days.includes(istDay(s.startsAt)) &&
    start >= i.fromMinute &&
    end <= i.toMinute;
  if (!nowOk && !weekly) return null;
  if (p.timeOff.some((t) => t.startsAt < s.endsAt && s.startsAt < t.endsAt))
    return null;
  return [
    p.category === s.profession
      ? 'Same profession'
      : `Skills: ${skill.join(', ')}`,
    km !== null ? `${Math.round(km)} km away` : `Works in ${s.city}`,
    nowOk ? 'Available now' : 'Within usual hours',
  ];
}

@Injectable()
export class TalentInstantService implements OnModuleInit {
  private readonly logger = new Logger(TalentInstantService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
    private readonly bc: TalentBookingCore,
    private readonly pros: TalentProfessionalsService,
    private readonly scheduler: DbDeadlineSchedulerService,
  ) {}

  onModuleInit(): void {
    this.scheduler.register({
      name: 'talent-shift-deadlines',
      domain: 'talent',
      nextDueAt: () => this.nextDueAt(),
      runDue: () => this.runDue(),
    });
  }

  // ---------- Professional availability ----------
  async profile(userId: string): Promise<TalentInstantProfileDto> {
    const p = await this.pros.requireMine(userId);
    const [i, timeOff] = await Promise.all([
      this.prisma.talentInstantProfile.findUnique({
        where: { professionalId: p.id },
      }),
      this.prisma.talentTimeOff.findMany({
        where: { professionalId: p.id, endsAt: { gt: new Date() } },
        orderBy: { startsAt: 'asc' },
        take: 100,
      }),
    ]);
    const now = new Date();
    return {
      enabled: !!i?.enabled && i.expiresAt > now,
      days: i?.days ?? [1, 2, 3, 4, 5, 6],
      fromMinute: i?.fromMinute ?? 600,
      toMinute: i?.toMinute ?? 1200,
      travelKm: i?.travelKm ?? 10,
      cities: i?.cities ?? [],
      hasLocation: i?.lat != null,
      emergency: i?.emergency ?? true,
      alertsPerDay: i?.alertsPerDay ?? 5,
      quietFrom: i?.quietFrom ?? 1320,
      quietTo: i?.quietTo ?? 480,
      availableNowUntil:
        i?.availableNowUntil && i.availableNowUntil > now
          ? i.availableNowUntil.toISOString()
          : null,
      expiresAt: i?.expiresAt.toISOString() ?? null,
      timeOff: timeOff.map((t) => ({
        id: t.id,
        startsAt: t.startsAt.toISOString(),
        endsAt: t.endsAt.toISOString(),
      })),
    };
  }

  async saveProfile(userId: string, input: TalentInstantProfileInput) {
    const p = await this.pros.requireActive(userId);
    const round = (n: number | null | undefined) =>
      n == null ? null : Math.round(n * 100) / 100;
    const { lat, lng, ...rest } = input;
    const data = {
      ...rest,
      // Undefined keeps what was stored; null forgets it.
      ...(lat === undefined ? {} : { lat: round(lat), lng: round(lng) }),
      expiresAt: new Date(Date.now() + RECONFIRM_DAYS * 86_400_000),
      ...(input.enabled ? {} : { availableNowUntil: null }),
    };
    await this.prisma.talentInstantProfile.upsert({
      where: { professionalId: p.id },
      update: data,
      create: { ...data, professionalId: p.id },
    });
    return this.profile(userId);
  }

  async availableNow(userId: string, hours: number) {
    const p = await this.pros.requireActive(userId);
    const n = await this.prisma.talentInstantProfile.updateMany({
      where: { professionalId: p.id, enabled: true },
      data: {
        availableNowUntil: hours
          ? new Date(Date.now() + hours * 3_600_000)
          : null,
        expiresAt: new Date(Date.now() + RECONFIRM_DAYS * 86_400_000),
      },
    });
    if (!n.count) throw invalidState('Switch on instant work first.');
    return this.profile(userId);
  }

  async addTimeOff(userId: string, startsAt: string, endsAt: string) {
    const p = await this.pros.requireActive(userId);
    const count = await this.prisma.talentTimeOff.count({
      where: { professionalId: p.id, endsAt: { gt: new Date() } },
    });
    if (count >= 100) throw invalid('Too many entries.');
    await this.prisma.talentTimeOff.create({
      data: {
        professionalId: p.id,
        startsAt: new Date(startsAt),
        endsAt: new Date(endsAt),
      },
    });
    return this.profile(userId);
  }
  async removeTimeOff(userId: string, id: string) {
    const p = await this.pros.requireMine(userId);
    await this.prisma.talentTimeOff.deleteMany({
      where: { id, professionalId: p.id },
    });
    return this.profile(userId);
  }

  // ---------- Professional: finding and taking shifts ----------
  /** Shifts this person may see: live, approved employer, not blocked, not their own business. */
  private openFor(
    userId: string,
    professionalId: string,
  ): Prisma.TalentShiftWhereInput {
    return {
      status: 'PUBLISHED',
      endsAt: { gt: new Date(Date.now() + 30 * 60_000) },
      employer: {
        AND: [
          LIVE_EMPLOYER,
          {
            blockedBy: { none: { professionalId } },
            members: { none: { userId } },
          },
        ],
      },
      OR: [{ startsAt: { gt: new Date() } }, { urgent: true }],
    };
  }

  async search(
    userId: string,
    q: {
      city?: string;
      profession?: string;
      emergency?: string;
      page: number;
    },
  ) {
    const p = await this.pros.requireActive(userId);
    const i = await this.prisma.talentInstantProfile.findUnique({
      where: { professionalId: p.id },
    });
    const here =
      i?.lat != null && i.lng != null ? { lat: i.lat, lng: i.lng } : null;
    const where: Prisma.TalentShiftWhereInput = {
      AND: [
        this.openFor(userId, p.id),
        q.city ? { city: { contains: q.city, mode: 'insensitive' } } : {},
        q.profession ? { profession: q.profession } : {},
        q.emergency === 'true'
          ? { OR: [{ urgent: true }, { kind: 'EMERGENCY' }] }
          : {},
      ],
    };
    const [total, rows] = await Promise.all([
      this.prisma.talentShift.count({ where }),
      this.prisma.talentShift.findMany({
        where,
        include: SHIFT_INCLUDE,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        skip: (q.page - 1) * TALENT_LIMITS.pageSize,
        take: TALENT_LIMITS.pageSize,
      }),
    ]);
    return {
      items: rows.map((s) => shiftCard(s, here)),
      total,
      page: q.page,
      pageSize: TALENT_LIMITS.pageSize,
    };
  }

  /** INSTANT shifts are binding at once, because this call IS the professional's explicit acceptance. */
  async take(
    userId: string,
    shiftId: string,
    input: { sharePhone: boolean; confirmCurrentEmployer: boolean },
  ) {
    const p = await this.pros.requireActive(userId);
    const s = await this.prisma.talentShift.findFirst({
      where: { AND: [{ id: shiftId }, this.openFor(userId, p.id)] },
    });
    if (!s) throw notFound('This shift is no longer open.');
    const works = await this.prisma.salonStaff.count({
      where: {
        userId,
        salonId: { in: await this.core.ownSalonIds(s.employerId) },
        accessRevokedAt: null,
      },
    });
    if (works && !input.confirmCurrentEmployer)
      throw fail(
        TalentErrorCode.CURRENT_EMPLOYER,
        'This shift is at your current workplace. Confirm that they may see you.',
        HttpStatus.CONFLICT,
      );
    let id = '';
    try {
      await this.prisma.$transaction(async (tx) => {
        const { shift, taken } = await this.bc.refreshShift(tx, shiftId);
        if (shift.status !== 'PUBLISHED' || taken >= shift.positions)
          throw invalidState('All places on this shift are taken.');
        const status =
          shift.mode === 'INSTANT'
            ? ('ACCEPTED' as const)
            : ('APPLIED' as const);
        if (status === 'ACCEPTED') await this.freeOf(tx, p.id, shift);
        const old = await tx.talentShiftBooking.findUnique({
          where: {
            shiftId_professionalId: { shiftId, professionalId: p.id },
          },
        });
        // Only someone who stepped back earlier may come back to the same shift.
        if (old && !['WITHDRAWN', 'DECLINED', 'EXPIRED'].includes(old.status))
          throw fail(
            TalentErrorCode.DUPLICATE,
            'You already answered this shift.',
            HttpStatus.CONFLICT,
          );
        const data = {
          status,
          startsAt: shift.startsAt,
          endsAt: shift.endsAt,
          terms: termsOf(shift) as unknown as Prisma.InputJsonValue,
          sharePhone: input.sharePhone,
          acceptBy: null,
        };
        const b = old
          ? await tx.talentShiftBooking.update({ where: { id: old.id }, data })
          : await tx.talentShiftBooking.create({
              data: { ...data, shiftId, professionalId: p.id },
            });
        id = b.id;
        await this.core.audit(tx, {
          entityType: 'BOOKING',
          entityId: id,
          action: status === 'ACCEPTED' ? 'ACCEPTED_INSTANTLY' : 'APPLIED',
          fromStatus: old?.status,
          toStatus: status,
          actorUserId: userId,
        });
        await this.bc.refreshShift(tx, shiftId);
      });
    } catch (e) {
      if (isUnique(e))
        throw fail(
          TalentErrorCode.DUPLICATE,
          'You already answered this shift.',
          HttpStatus.CONFLICT,
        );
      throw overlapError(e);
    }
    this.scheduler.signal('talent');
    const b = await this.bc.myBooking(userId, id);
    await this.bc.tellEmployer(
      b,
      'talent.shift',
      `${b.status}:${b.updatedAt.getTime()}`,
      b.status === 'ACCEPTED' ? 'Shift accepted' : 'Someone wants this shift',
      `${b.professional.fullName}: ${s.title}.`,
    );
    return this.bc.one(id, 'PROFESSIONAL');
  }

  /** Friendly check for calendar blocks and overlaps; the database trigger is the final word. */
  private async freeOf(
    tx: Tx,
    professionalId: string,
    s: { startsAt: Date; endsAt: Date },
  ) {
    const during = { startsAt: { lt: s.endsAt }, endsAt: { gt: s.startsAt } };
    if (
      await tx.talentShiftBooking.count({
        where: { professionalId, status: { in: [...LOCKING] }, ...during },
      })
    )
      throw invalidState(
        'This overlaps another shift that was already accepted.',
      );
    if (await tx.talentTimeOff.count({ where: { professionalId, ...during } }))
      throw invalidState('Your calendar says you are away then.');
  }

  async answer(userId: string, id: string, accept: boolean) {
    const mine = await this.bc.myBooking(userId, id);
    await this.bc.locked(id, async (tx, b) => {
      this.bc.need(b, 'SELECTED');
      if (b.acceptBy && b.acceptBy <= new Date())
        throw invalidState('The time to accept has passed.');
      if (b.professional.status !== 'ACTIVE')
        throw invalidState('Your profile is restricted.');
      if (accept) await this.freeOf(tx, b.professionalId, b);
      await this.bc.to(
        tx,
        b,
        accept ? 'ACCEPTED' : 'DECLINED',
        accept ? 'ACCEPTED' : 'DECLINED',
        userId,
        { acceptBy: null },
      );
      await this.bc.refreshShift(tx, b.shiftId);
    });
    this.scheduler.signal('talent');
    await this.bc.tellEmployer(
      mine,
      'talent.shift',
      accept ? 'accepted' : 'declined',
      accept ? 'Shift accepted' : 'Shift declined',
      `${mine.professional.fullName}: ${mine.shift.title}.`,
    );
    return this.bc.one(id, 'PROFESSIONAL');
  }

  async withdraw(userId: string, id: string) {
    await this.bc.myBooking(userId, id);
    await this.bc.locked(id, async (tx, b) => {
      this.bc.need(b, 'APPLIED', 'SELECTED');
      await this.bc.to(tx, b, 'WITHDRAWN', 'WITHDRAWN', userId, {
        acceptBy: null,
      });
      await this.bc.refreshShift(tx, b.shiftId);
    });
    return this.bc.one(id, 'PROFESSIONAL');
  }

  async myBookings(userId: string) {
    const p = await this.pros.requireMine(userId);
    return this.bc.list({ professionalId: p.id }, 'PROFESSIONAL');
  }

  /** Only money both sides confirmed counts as earned. */
  async earnings(userId: string): Promise<TalentEarnings> {
    const p = await this.pros.requireMine(userId);
    const payments = await this.prisma.talentPayment.findMany({
      where: { booking: { professionalId: p.id } },
      include: { entries: true, booking: { select: { status: true } } },
    });
    const confirmed = payments
      .flatMap((x) => x.entries)
      .filter((e) => e.status === 'CONFIRMED')
      .reduce((n, e) => n + e.amountPaise, 0);
    const payable = payments.reduce((n, x) => n + x.payablePaise, 0);
    return {
      confirmedPaise: confirmed,
      awaitingPaise: Math.max(0, payable - confirmed),
      completedShifts: payments.filter((x) =>
        ['COMPLETED', 'PAYMENT_PENDING', 'CLOSED'].includes(x.booking.status),
      ).length,
    };
  }

  // ---------- Employer ----------
  async createShift(
    userId: string,
    employerId: string,
    input: TalentShiftInput,
  ) {
    const employer = await this.core.requireApproved(userId, employerId);
    const { repeatDays, startsAt, endsAt, ...rest } = input;
    const start = new Date(startsAt);
    const lead = start.getTime() - Date.now();
    if (lead < (input.kind === 'EMERGENCY' ? 0 : 60 * 60_000))
      throw invalid(
        'Choose a start at least one hour ahead, or use Emergency for a shift that starts sooner.',
      );
    if (lead > 60 * 86_400_000)
      throw invalid('Shifts can be posted up to 60 days ahead.');
    const open = await this.prisma.talentShift.count({
      where: { employerId, status: { in: ['DRAFT', 'PUBLISHED', 'FILLED'] } },
    });
    if (open + repeatDays > 60)
      throw invalidState('You already have 60 open shifts.');
    const blocked = screenTalentAd(
      [input.title, input.description, ...input.skills].join('\n'),
    ).filter((f) => f.severity === 'BLOCK' || f.code === 'CONTACT_IN_TEXT');
    if (blocked.length)
      throw fail(
        TalentErrorCode.AD_BLOCKED,
        `This shift cannot be posted. ${blocked.map((f) => f.label).join('. ')}.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { flags: blocked },
      );
    const first = await this.prisma.$transaction(async (tx) => {
      const series = repeatDays > 1 ? randomUUID() : null;
      let id = '';
      for (let d = 0; d < repeatDays; d++) {
        const row = await tx.talentShift.create({
          data: {
            ...rest,
            locality: rest.locality || null,
            skills: rest.skills.map((k) => k.toLowerCase()),
            startsAt: new Date(start.getTime() + d * 86_400_000),
            endsAt: new Date(Date.parse(endsAt) + d * 86_400_000),
            lat: employer.lat,
            lng: employer.lng,
            urgent: input.kind === 'EMERGENCY',
            seriesId: series,
            employerId,
            createdByUserId: userId,
            status: 'PUBLISHED',
          },
        });
        await this.core.audit(tx, {
          entityType: 'SHIFT',
          entityId: row.id,
          action: 'PUBLISHED',
          toStatus: 'PUBLISHED',
          actorUserId: userId,
        });
        if (d === 0) id = row.id;
      }
      return id;
    });
    this.scheduler.signal('talent');
    // Delivery is slow and may fail; the posted shift does not wait for it.
    void this.alert(first).catch((e: unknown) =>
      this.logger.warn(
        `Shift alerts failed: ${e instanceof Error ? e.message : 'unknown'}`,
      ),
    );
    return this.employerShift(userId, employerId, first);
  }

  private async ownShift(userId: string, employerId: string, id: string) {
    await this.core.requireEmployer(userId, employerId);
    const s = await this.prisma.talentShift.findFirst({
      where: { id, employerId },
      include: SHIFT_INCLUDE,
    });
    if (!s) throw notFound('Shift not found.');
    return s;
  }
  async employerShift(userId: string, employerId: string, id: string) {
    const s = await this.ownShift(userId, employerId, id);
    return {
      ...shiftCard(s),
      notified: !!s.notifiedAt,
      bookings: await this.bc.list(
        { shiftId: id, status: { not: 'WITHDRAWN' } },
        'EMPLOYER',
      ),
    };
  }
  async employerShifts(userId: string, employerId: string) {
    await this.core.requireEmployer(userId, employerId);
    const rows = await this.prisma.talentShift.findMany({
      where: { employerId },
      include: SHIFT_INCLUDE,
      orderBy: { startsAt: 'desc' },
      take: 100,
    });
    return {
      shifts: rows.map((s) => ({
        ...shiftCard(s),
        waiting: s.bookings.filter((b) => b.status === 'APPLIED').length,
      })),
      bookings: await this.bc.list(
        { shift: { employerId }, status: { not: 'WITHDRAWN' } },
        'EMPLOYER',
        200,
      ),
    };
  }

  async select(userId: string, id: string) {
    const mine = await this.bc.employerBooking(userId, id);
    await this.core.requireApproved(userId, mine.shift.employerId);
    await this.bc.locked(id, async (tx, b) => {
      this.bc.need(b, 'APPLIED');
      const { shift, taken } = await this.bc.refreshShift(tx, b.shiftId);
      if (shift.status !== 'PUBLISHED' || taken >= shift.positions)
        throw invalidState('All places on this shift are taken.');
      const by = Math.min(
        Date.now() + shift.acceptMinutes * 60_000,
        shift.startsAt > new Date()
          ? shift.startsAt.getTime()
          : shift.endsAt.getTime(),
      );
      await this.bc.to(tx, b, 'SELECTED', 'SELECTED', userId, {
        acceptBy: new Date(by),
      });
      await this.bc.refreshShift(tx, b.shiftId);
    });
    this.scheduler.signal('talent');
    await this.bc.tellPro(
      mine,
      'talent.shift',
      `selected:${Date.now()}`,
      'You were selected for a shift',
      `${mine.shift.employer.displayName} chose you for ${mine.shift.title}. Accept to confirm.`,
    );
    return this.bc.one(id, 'EMPLOYER');
  }

  async cancelShift(
    userId: string,
    employerId: string,
    id: string,
    reason: string,
  ) {
    const s = await this.ownShift(userId, employerId, id);
    if (!['PUBLISHED', 'FILLED', 'DRAFT'].includes(s.status))
      throw invalidState('This shift can no longer be cancelled.');
    const rows = await this.prisma.talentShiftBooking.findMany({
      where: { shiftId: id, status: { in: ['APPLIED', 'SELECTED'] } },
    });
    const booked = await this.prisma.talentShiftBooking.findMany({
      where: {
        shiftId: id,
        status: { in: TALENT_BOOKING_CANCELLABLE as never[] },
      },
    });
    if (
      await this.prisma.talentShiftBooking.count({
        where: { shiftId: id, status: { in: ['CHECKED_IN', 'STARTED'] } },
      })
    )
      throw invalidState('Someone has already checked in.');
    await this.prisma.$transaction(async (tx) => {
      await tx.talentShift.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      await this.core.audit(tx, {
        entityType: 'SHIFT',
        entityId: id,
        action: 'CANCELLED',
        fromStatus: s.status,
        toStatus: 'CANCELLED',
        actorUserId: userId,
        note: reason,
      });
      for (const b of rows)
        await this.bc.to(tx, b, 'CANCELLED_BY_EMPLOYER', 'CANCELLED', userId, {
          reason,
          acceptBy: null,
        });
    });
    for (const b of booked) await this.cancel(userId, b.id, reason);
    return this.employerShift(userId, employerId, id);
  }

  /** Either side, until check-in. A late employer cancellation creates the disclosed amount as payable. */
  async cancel(userId: string, id: string, reason: string) {
    const { b: row, side } = await this.bc.party(userId, id);
    await this.bc.locked(id, async (tx, b) => {
      this.bc.need(b, ...(TALENT_BOOKING_CANCELLABLE as never[]));
      const t = b.terms as unknown as Terms;
      const late =
        b.startsAt.getTime() - Date.now() < t.freeCancelHours * 3_600_000;
      await this.bc.to(
        tx,
        b,
        side === 'EMPLOYER'
          ? 'CANCELLED_BY_EMPLOYER'
          : 'CANCELLED_BY_PROFESSIONAL',
        'CANCELLED',
        userId,
        { reason, late },
      );
      if (side === 'EMPLOYER' && late && t.lateCancelPaise > 0)
        await tx.talentPayment.create({
          data: {
            bookingId: id,
            basePaise: t.lateCancelPaise,
            payablePaise: t.lateCancelPaise,
          },
        });
      await this.bc.refreshShift(tx, b.shiftId);
    });
    if (side === 'EMPLOYER')
      await this.bc.tellPro(
        row,
        'talent.shift',
        'cancelled',
        'Shift cancelled',
        `${row.shift.title} was cancelled by the employer.`,
      );
    else
      await this.bc.tellEmployer(
        row,
        'talent.shift',
        'cancelled',
        'Shift cancelled',
        `${row.professional.fullName} cancelled ${row.shift.title}. You can ask for a replacement.`,
      );
    return this.bc.one(id, side);
  }

  async noShow(userId: string, id: string) {
    const { b: row, side } = await this.bc.party(userId, id);
    await this.bc.locked(id, async (tx, b) => {
      this.bc.need(b, 'ACCEPTED', 'ARRIVAL_PENDING');
      if (Date.now() < b.startsAt.getTime() + 30 * 60_000)
        throw invalidState('Wait 30 minutes after the start time.');
      const t = b.terms as unknown as Terms;
      await this.bc.to(
        tx,
        b,
        side === 'EMPLOYER' ? 'NO_SHOW_PROFESSIONAL' : 'NO_SHOW_EMPLOYER',
        'NO_SHOW_REPORTED',
        userId,
      );
      if (side === 'PROFESSIONAL' && t.lateCancelPaise > 0)
        await tx.talentPayment.create({
          data: {
            bookingId: id,
            basePaise: t.lateCancelPaise,
            payablePaise: t.lateCancelPaise,
          },
        });
      await this.bc.refreshShift(tx, b.shiftId);
    });
    const text = 'A no-show was reported. You can dispute it.';
    if (side === 'EMPLOYER')
      await this.bc.tellPro(
        row,
        'talent.shift',
        'noshow',
        'No-show reported',
        text,
      );
    else
      await this.bc.tellEmployer(
        row,
        'talent.shift',
        'noshow',
        'No-show reported',
        text,
      );
    return this.bc.one(id, side);
  }

  /** Reopens the place as an urgent shift and alerts people again. Never promises that someone will come. */
  async replacement(userId: string, id: string) {
    const b = await this.bc.employerBooking(userId, id);
    if (
      ![
        'CANCELLED_BY_PROFESSIONAL',
        'NO_SHOW_PROFESSIONAL',
        'DECLINED',
        'EXPIRED',
      ].includes(b.status)
    )
      throw invalidState('A replacement is for a place that became free.');
    await this.core.requireApproved(userId, b.shift.employerId);
    await this.prisma.$transaction(async (tx) => {
      const { shift, taken } = await this.bc.refreshShift(tx, b.shiftId);
      if (shift.endsAt.getTime() < Date.now() + 60 * 60_000)
        throw invalidState('Less than an hour of this shift is left.');
      if (taken >= shift.positions)
        throw invalidState('This place is already filled.');
      if (shift.status === 'CANCELLED')
        throw invalidState('This shift was cancelled.');
      await tx.talentShift.update({
        where: { id: b.shiftId },
        data: { status: 'PUBLISHED', urgent: true, notifiedAt: null },
      });
      await this.core.audit(tx, {
        entityType: 'BOOKING',
        entityId: id,
        action: 'REPLACEMENT_REQUESTED',
        actorUserId: userId,
      });
    });
    void this.alert(b.shiftId).catch(() => undefined);
    return this.employerShift(userId, b.shift.employerId, b.shiftId);
  }

  async nearby(userId: string, employerId: string, profession?: string) {
    const e = await this.core.requireApproved(userId, employerId);
    const now = new Date();
    const rows = await this.prisma.talentProfessional.findMany({
      where: {
        AND: [
          await this.pros.discoverable(employerId),
          {
            instant: { enabled: true, expiresAt: { gt: now } },
            ...(profession ? { category: profession } : {}),
          },
        ],
      },
      include: { ...PRO_INCLUDE, instant: true },
      take: 200,
    });
    return rows
      .map((p) => {
        const i = p.instant!;
        const km =
          i.lat !== null && i.lng !== null && e.lat !== null && e.lng !== null
            ? distanceKm({ lat: i.lat, lng: i.lng }, { lat: e.lat, lng: e.lng })
            : null;
        const city = [p.city, ...i.cities].some(
          (c) => c.toLowerCase() === e.city.toLowerCase(),
        );
        return {
          professional: publicProfile(p, 'talent/files'),
          availableNow: !!i.availableNowUntil && i.availableNowUntil > now,
          // Whole kilometres only: no one's position can be pinned down from this.
          distanceKm: km === null ? null : Math.max(1, Math.round(km)),
          near: km === null ? city : km <= i.travelKm,
        };
      })
      .filter((x) => x.near)
      .sort(
        (a, b) =>
          Number(b.availableNow) - Number(a.availableNow) ||
          (a.distanceKm ?? 999) - (b.distanceKm ?? 999),
      )
      .slice(0, 40);
  }

  // ---------- Matching alerts ----------
  async alert(shiftId: string): Promise<number> {
    const claim = await this.prisma.talentShift.updateMany({
      where: { id: shiftId, status: 'PUBLISHED', notifiedAt: null },
      data: { notifiedAt: new Date() },
    });
    if (!claim.count) return 0;
    const s: ShiftRow = await this.prisma.talentShift.findUniqueOrThrow({
      where: { id: shiftId },
      include: SHIFT_INCLUDE,
    });
    const now = new Date();
    const discover = await this.pros.discoverable(s.employerId);
    const pros = await this.prisma.talentProfessional.findMany({
      where: {
        AND: [
          // Being alerted is opt-in through instant work, so a private profile may be alerted too:
          // the employer learns nothing until the person answers.
          { ...discover, visibility: undefined },
          {
            instant: {
              enabled: true,
              expiresAt: { gt: now },
              alertsPerDay: { gt: 0 },
            },
          },
          {
            OR: [
              { category: s.profession },
              { skills: { some: { nameKey: { in: s.skills } } } },
            ],
          },
          { bookings: { none: { shiftId } } },
          {
            bookings: {
              none: {
                status: { in: [...LOCKING] },
                startsAt: { lt: s.endsAt },
                endsAt: { gt: s.startsAt },
              },
            },
          },
        ],
      },
      include: PRO_FOR_MATCH,
      take: 300,
    });
    let sent = 0;
    for (const p of pros) {
      if (sent >= 50) break;
      const why = fits(p, s, now);
      if (!why || !p.instant) continue;
      if (
        s.kind !== 'EMERGENCY' &&
        inQuietHours(now, p.instant.quietFrom, p.instant.quietTo)
      )
        continue;
      const today = await this.prisma.notificationDelivery.count({
        where: {
          userId: p.userId,
          dedupeKey: { startsWith: 'talent.shift:match:' },
          channel: 'IN_APP',
          createdAt: { gte: new Date(now.getTime() - 86_400_000) },
        },
      });
      if (today >= p.instant.alertsPerDay) continue;
      await this.core.notify(
        [p.userId],
        'talent.shift',
        `match:${s.id}:${s.notifiedAt!.getTime()}`,
        s.urgent ? 'Urgent shift near you' : 'New shift for you',
        `${s.title}, ${s.city}. ${why.join(' · ')}.`,
        '/talent/profile?tab=instant',
        { shiftId: s.id },
      );
      sent++;
    }
    return sent;
  }

  // ---------- Deadlines ----------
  async nextDueAt(): Promise<Date | null> {
    const [a, b, c] = await Promise.all([
      this.prisma.talentShiftBooking.findFirst({
        where: { status: 'SELECTED', acceptBy: { not: null } },
        orderBy: { acceptBy: 'asc' },
      }),
      this.prisma.talentShiftBooking.findFirst({
        where: { status: 'ACCEPTED' },
        orderBy: { startsAt: 'asc' },
      }),
      this.prisma.talentShift.findFirst({
        where: { status: 'PUBLISHED' },
        orderBy: { endsAt: 'asc' },
      }),
    ]);
    const t = [
      a?.acceptBy?.getTime(),
      b && b.startsAt.getTime() - ARRIVAL_MS,
      c?.endsAt.getTime(),
    ].filter((x): x is number => typeof x === 'number');
    return t.length ? new Date(Math.min(...t)) : null;
  }

  async runDue(now = new Date()): Promise<void> {
    const lapsed = await this.prisma.talentShiftBooking.findMany({
      where: { status: 'SELECTED', acceptBy: { lte: now } },
      take: 100,
    });
    for (const x of lapsed)
      await this.safe(() =>
        this.bc.locked(x.id, async (tx, b) => {
          if (b.status !== 'SELECTED' || !b.acceptBy || b.acceptBy > now)
            return;
          await this.bc.to(tx, b, 'EXPIRED', 'ACCEPT_TIME_PASSED', null, {
            acceptBy: null,
          });
          await this.bc.refreshShift(tx, b.shiftId);
        }),
      );
    const soon = await this.prisma.talentShiftBooking.findMany({
      where: {
        status: 'ACCEPTED',
        startsAt: { lte: new Date(now.getTime() + ARRIVAL_MS) },
      },
      include: BOOKING_INCLUDE,
      take: 100,
    });
    for (const x of soon)
      await this.safe(async () => {
        const moved = await this.bc.locked(x.id, async (tx, b) => {
          if (b.status !== 'ACCEPTED') return false;
          await this.bc.to(tx, b, 'ARRIVAL_PENDING', 'ARRIVAL_PENDING', null);
          return true;
        });
        if (moved && x.startsAt > now)
          await this.bc.tellPro(
            x,
            'talent.shift',
            'reminder',
            'Your shift starts soon',
            `${x.shift.title} at ${x.shift.employer.displayName}.`,
          );
      });
    await this.prisma.talentShift.updateMany({
      where: { status: 'PUBLISHED', endsAt: { lte: now } },
      data: { status: 'EXPIRED' },
    });
    await this.prisma.talentShift.updateMany({
      where: { status: 'FILLED', endsAt: { lte: now } },
      data: { status: 'CLOSED' },
    });
    await this.prisma.talentShiftBooking.updateMany({
      where: { status: 'APPLIED', endsAt: { lte: now } },
      data: { status: 'EXPIRED' },
    });
  }
  private async safe(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      this.logger.warn(
        `Shift deadline failed: ${e instanceof Error ? e.message : 'unknown'}`,
      );
    }
  }
}
