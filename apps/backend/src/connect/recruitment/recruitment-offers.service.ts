import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Prisma,
  type ConnectAgreement,
  type ConnectOffer,
} from '@prisma/client';
import {
  applyOfferAction,
  intervalsOverlap,
  payableHours,
  recruitEmploymentTermsSchema,
  recruitShiftTermsSchema,
  rupees,
  termsDiff,
  termsLine,
  type RecruitEmploymentTerms,
  type RecruitOfferDto,
  type RecruitOfferState,
  type RecruitOfferStatus,
  type RecruitShiftCreateInput,
  type RecruitShiftTerms,
  type RecruitSide,
  type RecruitTerms,
} from '@barbercue/shared';
import { zonedWallTimeToUtc } from '../../common/timezone/timezone';
import { PrismaService } from '../../prisma/prisma.service';
import type { ConnectViewer } from '../connect-access.service';
import {
  ConnectConfigService,
  connectError,
  connectNotFound,
} from '../connect-config';
import { ConnectNotifyService } from '../connect-notify.service';
import { ConnectRecruitGuard, proOf } from './recruit-guard.service';
import { ConnectRecruitmentService } from './recruitment.service';

type Tx = Prisma.TransactionClient;
const LIVE = ['OPEN', 'AGREED'];

/**
 * Shifts, offers and agreements. All state changes on an offer happen inside one transaction
 * that first takes the offer row lock (SELECT … FOR UPDATE), so two clicks, two devices or two
 * people can never both win. Booking also locks the shift row (vacancies) and takes a
 * per-professional advisory lock (no overlapping shifts across salons).
 */
@Injectable()
export class ConnectRecruitmentOffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: ConnectRecruitmentService,
    private readonly notify: ConnectNotifyService,
    private readonly config: ConnectConfigService,
    private readonly guard: ConnectRecruitGuard,
  ) {}

  private async tz(salonId: string): Promise<string> {
    const s = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: { timezone: true },
    });
    return s?.timezone || 'Asia/Kolkata';
  }

  /** UTC start/end of a shift's terms in the salon's time zone. */
  async window(
    salonId: string,
    t: RecruitShiftTerms,
  ): Promise<{ startsAt: Date; endsAt: Date }> {
    const tz = await this.tz(salonId);
    const startsAt = zonedWallTimeToUtc(t.date, t.startTime, tz);
    const endsAt = zonedWallTimeToUtc(t.date, t.endTime, tz);
    if (!startsAt || !endsAt)
      throw connectError(
        'RECRUIT_BAD_TIME',
        'That date or time does not exist in the salon’s time zone.',
      );
    return { startsAt, endsAt };
  }

  private parseTerms(kind: string, raw: unknown): RecruitTerms {
    return kind === 'SHIFT'
      ? recruitShiftTermsSchema.parse(raw)
      : recruitEmploymentTermsSchema.parse(raw);
  }

  // ---------- Shifts ----------

  async createShift(
    salonId: string,
    userId: string,
    input: RecruitShiftCreateInput,
  ) {
    await this.core.salonRole(userId, salonId);
    if (input.jobPostId) {
      const j = await this.prisma.connectJobPost.findFirst({
        where: { id: input.jobPostId, salonId },
      });
      if (!j) throw connectNotFound();
    }
    const { startsAt, endsAt } = await this.window(salonId, input.terms);
    if (startsAt <= new Date())
      throw connectError(
        'RECRUIT_SHIFT_PAST',
        'The shift must start in the future.',
      );
    const expiresAt = new Date(
      Math.min(
        startsAt.getTime(),
        Date.now() + input.expiresInHours * 3_600_000,
      ),
    );
    const shift = await this.prisma.connectShift.create({
      data: {
        salonId,
        jobPostId: input.jobPostId ?? null,
        title: input.title,
        startsAt,
        endsAt,
        terms: input.terms,
        vacancies: input.vacancies,
        emergencyReplacement: input.emergencyReplacement,
        expiresAt,
        createdById: userId,
      },
    });
    await this.core.audit(salonId, null, userId, 'REC_SHIFT_CREATED', {
      shiftId: shift.id,
    });
    return this.shiftDto(shift);
  }

  shiftDto(s: {
    id: string;
    title: string;
    startsAt: Date;
    endsAt: Date;
    terms: unknown;
    vacancies: number;
    filledCount: number;
    status: string;
    emergencyReplacement: boolean;
    expiresAt: Date;
  }) {
    const t = recruitShiftTermsSchema.parse(s.terms);
    return {
      id: s.id,
      title: s.title,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      terms: t,
      line: termsLine(t),
      payableHours: payableHours(t),
      vacancies: s.vacancies,
      filled: s.filledCount,
      remaining: s.vacancies - s.filledCount,
      status: s.status,
      emergencyReplacement: s.emergencyReplacement,
      expiresAt: s.expiresAt.toISOString(),
    };
  }

  async salonShifts(salonId: string, userId: string) {
    await this.core.salonRole(userId, salonId);
    const rows = await this.prisma.connectShift.findMany({
      where: {
        salonId,
        endsAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
      },
      orderBy: { startsAt: 'asc' },
      take: 200,
    });
    return rows.map((s) => this.shiftDto(s));
  }

  // ---------- Offers ----------

  async create(
    v: ConnectViewer,
    input:
      | {
          kind: 'SHIFT';
          shiftId: string;
          terms?: RecruitShiftTerms;
          expiresInHours?: number;
        }
      | {
          kind: 'EMPLOYMENT';
          jobPostId?: string;
          terms: RecruitEmploymentTerms;
          expiresInHours?: number;
        },
  ) {
    if (v.side !== 'SALON')
      throw connectError(
        'RECRUIT_SALON_ONLY',
        'Only the salon can send an offer.',
        HttpStatus.FORBIDDEN,
      );
    const salonId = v.conv.salonId!;
    const proId = proOf(v.conv);
    const b = await this.guard.isBlocked(salonId, proId);
    if (b.byPro || b.bySalon)
      throw connectError(
        'RECRUIT_BLOCKED',
        'This conversation is blocked.',
        HttpStatus.FORBIDDEN,
      );
    const cfg = await this.config.get();
    let terms: RecruitTerms;
    let shiftId: string | null = null;
    let expiresAt: Date;
    let emergency = false;
    if (input.kind === 'SHIFT') {
      const shift = await this.prisma.connectShift.findFirst({
        where: { id: input.shiftId, salonId },
      });
      if (!shift) throw connectNotFound();
      if (shift.status !== 'OPEN' || shift.filledCount >= shift.vacancies)
        throw connectError(
          'RECRUIT_NO_VACANCY',
          'This shift has no vacancies left.',
          HttpStatus.CONFLICT,
        );
      if (shift.startsAt <= new Date())
        throw connectError(
          'RECRUIT_SHIFT_PAST',
          'This shift has already started.',
          HttpStatus.CONFLICT,
        );
      const live = await this.prisma.connectOffer.findFirst({
        where: {
          shiftId: shift.id,
          professionalId: proId,
          status: { in: LIVE },
        },
      });
      if (live)
        throw connectError(
          'RECRUIT_OFFER_EXISTS',
          'You already have an open offer for this shift with this professional.',
          HttpStatus.CONFLICT,
        );
      terms = input.terms ?? recruitShiftTermsSchema.parse(shift.terms);
      shiftId = shift.id;
      emergency = shift.emergencyReplacement;
      expiresAt = new Date(
        Math.min(
          shift.expiresAt.getTime(),
          Date.now() +
            (input.expiresInHours ?? cfg.recruitment.defaultOfferExpiryHours) *
              3_600_000,
        ),
      );
      if (expiresAt <= new Date()) expiresAt = shift.startsAt;
    } else {
      if (input.jobPostId) {
        const j = await this.prisma.connectJobPost.findFirst({
          where: { id: input.jobPostId, salonId },
        });
        if (!j) throw connectNotFound();
      }
      terms = input.terms;
      expiresAt = new Date(
        Date.now() +
          (input.expiresInHours ??
            cfg.recruitment.defaultOfferExpiryHours * 7) *
            3_600_000,
      );
    }
    const offer = await this.prisma.$transaction(async (tx) => {
      const o = await tx.connectOffer.create({
        data: {
          conversationId: v.conv.id,
          salonId,
          professionalId: proId,
          shiftId,
          jobPostId:
            input.kind === 'EMPLOYMENT'
              ? (input.jobPostId ?? v.conv.jobPostId)
              : v.conv.jobPostId,
          kind: input.kind,
          currentVersion: 1,
          salonAcceptedVersion: 1,
          expiresAt,
          createdById: v.userId,
        },
      });
      await tx.connectOfferRevision.create({
        data: {
          offerId: o.id,
          version: 1,
          proposedBySide: 'SALON',
          proposedById: v.userId,
          terms: terms,
        },
      });
      return o;
    });
    if (input.kind === 'SHIFT') {
      await this.core.ensureConversation(salonId, proId, {
        category: 'INSTANT_HIRING',
        opening: '',
      });
      await this.prisma.connectJobApplication.updateMany({
        where: {
          salonId,
          professionalId: proId,
          status: {
            in: ['APPLIED', 'ACKNOWLEDGED', 'SHORTLISTED', 'INTERVIEW'],
          },
        },
        data: { status: 'OFFERED' },
      });
    } else {
      await this.prisma.connectJobApplication.updateMany({
        where: {
          salonId,
          professionalId: proId,
          status: {
            in: ['APPLIED', 'ACKNOWLEDGED', 'SHORTLISTED', 'INTERVIEW'],
          },
        },
        data: { status: 'OFFERED' },
      });
    }
    await this.core.system(
      v.conv,
      `${emergency ? 'Emergency replacement — ' : ''}${input.kind === 'SHIFT' ? 'Shift offer' : 'Job offer'}: ${termsLine(terms)}`,
      {
        type: 'SHIFT_OFFER',
        id: offer.id,
        systemType: emergency ? 'EMERGENCY_REPLACEMENT' : 'SHIFT_OFFER',
      },
      'CUSTOMER',
    );
    await this.core.event(salonId, 'REC_OFFER_SENT', {
      conversationId: v.conv.id,
      actorUserId: v.userId,
      valuePaise: this.amount(terms),
      meta: { offerId: offer.id, kind: input.kind },
    });
    await this.core.audit(salonId, v.conv.id, v.userId, 'REC_OFFER_SENT', {
      offerId: offer.id,
      version: 1,
    });
    this.core.signal();
    return this.dto(v, offer.id);
  }

  private amount(t: RecruitTerms): number {
    return t.kind === 'SHIFT' ? t.totalPaise : t.payPaise;
  }

  async list(v: ConnectViewer) {
    const rows = await this.prisma.connectOffer.findMany({
      where: { conversationId: v.conv.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    return Promise.all(rows.map((r) => this.dto(v, r.id)));
  }

  private async load(v: ConnectViewer, offerId: string) {
    const o = await this.prisma.connectOffer.findFirst({
      where: { id: offerId, conversationId: v.conv.id },
    });
    if (!o) throw connectNotFound();
    return o;
  }

  /** The professional's other confirmed shifts that overlap these terms. */
  private async conflicts(
    proId: string,
    salonId: string,
    t: RecruitTerms,
    excludeAgreementId?: string,
  ) {
    if (t.kind !== 'SHIFT') return [];
    const { startsAt, endsAt } = await this.window(salonId, t);
    const rows = await this.prisma.connectAgreement.findMany({
      where: {
        professionalId: proId,
        status: 'CONFIRMED',
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        ...(excludeAgreementId ? { id: { not: excludeAgreementId } } : {}),
      },
      select: { id: true, startsAt: true, endsAt: true, salonId: true },
    });
    return rows;
  }

  async dto(
    v: ConnectViewer,
    offerId: string,
  ): Promise<
    RecruitOfferDto & {
      conflicts:
        { startsAt: string; endsAt: string; sameSalon: boolean }[] | boolean;
    }
  > {
    const o = await this.prisma.connectOffer.findFirst({
      where: { id: offerId, conversationId: v.conv.id },
      include: {
        revisions: { orderBy: { version: 'asc' } },
        shift: true,
        agreement: { select: { id: true } },
        salon: {
          select: {
            id: true,
            name: true,
            addressLine: true,
            city: { select: { name: true } },
          },
        },
      },
    });
    if (!o) throw connectNotFound();
    const side: RecruitSide = this.core.side(v);
    const status = this.effectiveStatus(o);
    const state = this.state(o, status);
    const revisions = o.revisions.map((r, i) => {
      const terms = this.parseTerms(o.kind, r.terms);
      const prev = i ? this.parseTerms(o.kind, o.revisions[i - 1].terms) : null;
      return {
        version: r.version,
        proposedBy: r.proposedBySide as RecruitSide,
        terms,
        line: termsLine(terms),
        changed: prev ? termsDiff(prev, terms) : [],
        createdAt: r.createdAt.toISOString(),
      };
    });
    const current = revisions[revisions.length - 1]?.terms;
    const can = (a: Parameters<typeof applyOfferAction>[1]) =>
      applyOfferAction(state, a).ok;
    const cv = o.currentVersion;
    const conflicts =
      current && LIVE.includes(status)
        ? await this.conflicts(o.professionalId, o.salonId, current)
        : [];
    return {
      id: o.id,
      conversationId: o.conversationId,
      kind: o.kind as 'SHIFT' | 'EMPLOYMENT',
      status,
      currentVersion: cv,
      salonAcceptedVersion: o.salonAcceptedVersion,
      proAcceptedVersion: o.proAcceptedVersion,
      expiresAt: o.expiresAt?.toISOString() ?? null,
      shift: o.shift
        ? {
            id: o.shift.id,
            title: o.shift.title,
            vacancies: o.shift.vacancies,
            filled: o.shift.filledCount,
            emergencyReplacement: o.shift.emergencyReplacement,
          }
        : null,
      salon: {
        id: o.salon.id,
        name: o.salon.name,
        city: o.salon.city?.name ?? null,
        address: o.salon.addressLine,
      },
      revisions,
      agreementId: o.agreement?.id ?? null,
      can: {
        accept:
          can({ type: 'ACCEPT', side, version: cv }) &&
          !(side === 'PROFESSIONAL' && status === 'AGREED'),
        confirm:
          side === 'PROFESSIONAL' &&
          can({ type: 'CONFIRM', side, version: cv }),
        counter: can({ type: 'COUNTER', side }),
        decline: side === 'PROFESSIONAL' && can({ type: 'DECLINE', side }),
        withdraw: side === 'SALON' && can({ type: 'WITHDRAW', side }),
      },
      // The professional sees their own clashes; the salon only learns that one exists.
      conflicts:
        side === 'PROFESSIONAL'
          ? conflicts.map((c) => ({
              startsAt: c.startsAt!.toISOString(),
              endsAt: c.endsAt!.toISOString(),
              sameSalon: c.salonId === o.salonId,
            }))
          : conflicts.length > 0,
    };
  }

  private effectiveStatus(
    o: Pick<ConnectOffer, 'status' | 'expiresAt'>,
  ): RecruitOfferStatus {
    if (LIVE.includes(o.status) && o.expiresAt && o.expiresAt <= new Date())
      return 'EXPIRED';
    return o.status as RecruitOfferStatus;
  }

  private state(
    o: Pick<
      ConnectOffer,
      | 'currentVersion'
      | 'salonAcceptedVersion'
      | 'proAcceptedVersion'
      | 'expiresAt'
    >,
    status: RecruitOfferStatus,
  ): RecruitOfferState {
    return {
      status,
      currentVersion: o.currentVersion,
      salonAcceptedVersion: o.salonAcceptedVersion,
      proAcceptedVersion: o.proAcceptedVersion,
      expiresAt: o.expiresAt,
    };
  }

  private async lockOffer(tx: Tx, offerId: string) {
    await tx.$queryRaw`SELECT id FROM connect_offers WHERE id = ${offerId}::uuid FOR UPDATE`;
    return tx.connectOffer.findUniqueOrThrow({ where: { id: offerId } });
  }

  private refuse(code: string, message: string) {
    const status =
      code === 'STALE_VERSION' ||
      code === 'OFFER_CLOSED' ||
      code === 'OFFER_EXPIRED' ||
      code === 'NOT_YOUR_MOVE'
        ? HttpStatus.CONFLICT
        : HttpStatus.FORBIDDEN;
    return connectError(`RECRUIT_${code}`, message, status);
  }

  async counter(
    v: ConnectViewer,
    offerId: string,
    baseVersion: number,
    terms: RecruitTerms,
  ) {
    const o0 = await this.load(v, offerId);
    if (terms.kind !== o0.kind)
      throw connectError(
        'RECRUIT_BAD_TERMS',
        'A counter must keep the same kind of offer.',
      );
    const side = this.core.side(v);
    const b = await this.guard.isBlocked(o0.salonId, o0.professionalId);
    if (b.byPro || b.bySalon)
      throw connectError(
        'RECRUIT_BLOCKED',
        'This conversation is blocked.',
        HttpStatus.FORBIDDEN,
      );
    if (terms.kind === 'SHIFT') {
      const { startsAt } = await this.window(o0.salonId, terms);
      if (startsAt <= new Date())
        throw connectError(
          'RECRUIT_SHIFT_PAST',
          'The shift must start in the future.',
        );
    }
    const { version, prev } = await this.prisma.$transaction(async (tx) => {
      const o = await this.lockOffer(tx, offerId);
      if (o.currentVersion !== baseVersion)
        throw this.refuse(
          'STALE_VERSION',
          'The terms changed. Review the latest version first.',
        );
      const r = applyOfferAction(
        this.state(o, o.status as RecruitOfferStatus),
        { type: 'COUNTER', side },
      );
      if (!r.ok) throw this.refuse(r.code, r.message);
      const prevRev = await tx.connectOfferRevision.findUniqueOrThrow({
        where: { offerId_version: { offerId, version: o.currentVersion } },
      });
      await tx.connectOffer.update({
        where: { id: offerId },
        data: {
          status: r.next.status,
          currentVersion: r.next.currentVersion,
          salonAcceptedVersion: r.next.salonAcceptedVersion,
          proAcceptedVersion: r.next.proAcceptedVersion,
        },
      });
      await tx.connectOfferRevision.create({
        data: {
          offerId,
          version: r.next.currentVersion,
          proposedBySide: side,
          proposedById: v.userId,
          terms: terms,
        },
      });
      return {
        version: r.next.currentVersion,
        prev: this.parseTerms(o.kind, prevRev.terms),
      };
    });
    const changed = termsDiff(prev, terms);
    const what = changed.some((c) =>
      [
        'startTime',
        'endTime',
        'date',
        'breakMinutes',
        'days',
        'joiningDate',
      ].includes(c),
    )
      ? changed.some((c) =>
          ['totalPaise', 'hourlyRatePaise', 'payPaise'].includes(c),
        )
        ? 'different timing and pay'
        : 'different timing'
      : changed.some((c) =>
            [
              'totalPaise',
              'hourlyRatePaise',
              'payPaise',
              'incentives',
              'benefits',
              'accommodation',
            ].includes(c),
          )
        ? 'different compensation'
        : 'changes';
    await this.core.system(
      v.conv,
      `${side === 'SALON' ? 'The salon' : 'The professional'} proposed ${what} (version ${version}): ${termsLine(terms)}`,
      { type: 'SHIFT_OFFER', id: offerId },
      side === 'SALON' ? 'CUSTOMER' : 'SALON',
    );
    await this.core.audit(
      o0.salonId,
      v.conv.id,
      v.userId,
      'REC_OFFER_COUNTERED',
      { offerId, version, changed },
    );
    return this.dto(v, offerId);
  }

  async decide(
    v: ConnectViewer,
    offerId: string,
    input: {
      action: 'ACCEPT' | 'CONFIRM' | 'DECLINE' | 'WITHDRAW';
      version?: number;
      reason?: string;
    },
  ) {
    await this.load(v, offerId);
    const side = this.core.side(v);
    if (
      (input.action === 'ACCEPT' || input.action === 'CONFIRM') &&
      !input.version
    )
      throw connectError(
        'RECRUIT_VERSION_REQUIRED',
        'Say which version you are accepting.',
      );
    const out = await this.prisma.$transaction(async (tx) => {
      const o = await this.lockOffer(tx, offerId);
      const action =
        input.action === 'ACCEPT' || input.action === 'CONFIRM'
          ? { type: input.action, side, version: input.version! }
          : { type: input.action, side };
      const r = applyOfferAction(
        this.state(o, o.status as RecruitOfferStatus),
        action,
      );
      if (!r.ok) {
        // An expired offer is recorded as expired the first time anyone touches it.
        if (r.code === 'OFFER_EXPIRED' && LIVE.includes(o.status))
          await tx.connectOffer.update({
            where: { id: o.id },
            data: { status: 'EXPIRED', decidedAt: new Date() },
          });
        return { error: r };
      }
      let agreement: ConnectAgreement | null = null;
      if (r.book) agreement = await this.book(tx, o, v.userId);
      await tx.connectOffer.update({
        where: { id: offerId },
        data: {
          status: r.next.status,
          salonAcceptedVersion: r.next.salonAcceptedVersion,
          proAcceptedVersion: r.next.proAcceptedVersion,
          ...(['CONFIRMED', 'DECLINED', 'WITHDRAWN'].includes(r.next.status)
            ? { decidedAt: new Date() }
            : {}),
        },
      });
      return { next: r.next, agreement, offer: o };
    });
    if ('error' in out && out.error)
      throw this.refuse(out.error.code, out.error.message);
    const { next, agreement, offer } = out as {
      next: RecruitOfferState;
      agreement: ConnectAgreement | null;
      offer: ConnectOffer;
    };
    const conv = v.conv;
    if (agreement) {
      const terms = this.parseTerms(offer.kind, agreement.terms);
      await this.core.system(
        conv,
        `Confirmed: ${termsLine(terms)}. This is the agreed version ${agreement.version}; the public job posting is unchanged.`,
        { type: 'AGREEMENT', id: agreement.id, systemType: 'OFFER_ACCEPTED' },
        'BOTH',
      );
      await this.core.ensureConversation(offer.salonId, offer.professionalId, {
        category: offer.kind === 'EMPLOYMENT' ? 'EMPLOYEES' : 'INSTANT_HIRING',
        opening: '',
      });
      await this.core.event(
        offer.salonId,
        offer.kind === 'SHIFT' ? 'REC_SHIFT_CONFIRMED' : 'REC_HIRE',
        {
          conversationId: conv.id,
          actorUserId: v.userId,
          valuePaise: agreement.totalPaise,
          meta: { offerId, agreementId: agreement.id },
        },
      );
      await this.core.event(offer.salonId, 'REC_OFFER_ACCEPTED', {
        conversationId: conv.id,
        actorUserId: v.userId,
        meta: { offerId },
      });
      if (offer.kind === 'EMPLOYMENT')
        await this.prisma.connectJobApplication.updateMany({
          where: {
            salonId: offer.salonId,
            professionalId: offer.professionalId,
            status: 'OFFERED',
          },
          data: { status: 'HIRED', decidedAt: new Date() },
        });
      this.notify.pulse(
        [
          offer.professionalId,
          ...(await this.core.salonUserIds(offer.salonId)),
        ],
        'connect.recruitment',
        { type: 'agreement', agreementId: agreement.id },
      );
      this.core.signal();
    } else if (next.status === 'AGREED') {
      await this.core.system(
        conv,
        `The salon accepted version ${next.currentVersion}. Confirm to book it.`,
        { type: 'SHIFT_OFFER', id: offerId },
        'CUSTOMER',
      );
    } else if (next.status === 'DECLINED') {
      await this.core.system(
        conv,
        `The professional declined the offer.${input.reason ? ` Reason: ${input.reason}` : ''}`,
        { type: 'SYSTEM', id: offerId, systemType: 'OFFER_DECLINED' },
        'SALON',
      );
    } else if (next.status === 'WITHDRAWN') {
      await this.core.system(
        conv,
        'The salon withdrew the offer.',
        { type: 'SYSTEM', id: offerId, systemType: 'CANCELLATION' },
        'CUSTOMER',
      );
    } else {
      await this.core.system(
        conv,
        `${side === 'SALON' ? 'The salon' : 'The professional'} accepted version ${next.currentVersion}.`,
        { type: 'SHIFT_OFFER', id: offerId },
        side === 'SALON' ? 'CUSTOMER' : 'SALON',
      );
    }
    await this.core.audit(
      offer.salonId,
      conv.id,
      v.userId,
      `REC_OFFER_${input.action}`,
      { offerId, version: input.version ?? null, result: next.status },
    );
    return this.dto(v, offerId);
  }

  /**
   * Book the agreed version. Runs inside the offer-locked transaction: locks the shift row, checks
   * vacancies and start time, takes the professional's advisory lock and refuses an overlap.
   */
  private async book(
    tx: Tx,
    o: ConnectOffer,
    actorId: string,
  ): Promise<ConnectAgreement> {
    const rev = await tx.connectOfferRevision.findUniqueOrThrow({
      where: { offerId_version: { offerId: o.id, version: o.currentVersion } },
    });
    const terms = this.parseTerms(o.kind, rev.terms);
    let startsAt: Date | null = null;
    let endsAt: Date | null = null;
    if (terms.kind === 'SHIFT') {
      ({ startsAt, endsAt } = await this.window(o.salonId, terms));
      if (startsAt <= new Date())
        throw connectError(
          'RECRUIT_SHIFT_PAST',
          'This shift has already started.',
          HttpStatus.CONFLICT,
        );
      await tx.$queryRaw`SELECT id FROM connect_shifts WHERE id = ${o.shiftId}::uuid FOR UPDATE`;
      const shift = await tx.connectShift.findUniqueOrThrow({
        where: { id: o.shiftId! },
      });
      if (shift.status !== 'OPEN' || shift.filledCount >= shift.vacancies)
        throw connectError(
          'RECRUIT_NO_VACANCY',
          'Sorry, this shift was just filled. No vacancies are left.',
          HttpStatus.CONFLICT,
        );
      // One professional, one place at a time: serialise their bookings across all salons.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`connect-pro:${o.professionalId}`}))`;
      const clashes = await tx.connectAgreement.findMany({
        where: {
          professionalId: o.professionalId,
          status: 'CONFIRMED',
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
        select: { startsAt: true, endsAt: true },
      });
      if (
        clashes.some(
          (c) =>
            c.startsAt &&
            c.endsAt &&
            intervalsOverlap(c.startsAt, c.endsAt, startsAt!, endsAt!),
        )
      )
        throw connectError(
          'RECRUIT_OVERLAP',
          'You already have a confirmed shift at that time.',
          HttpStatus.CONFLICT,
        );
      const filled = shift.filledCount + 1;
      await tx.connectShift.update({
        where: { id: shift.id },
        data: {
          filledCount: filled,
          status: filled >= shift.vacancies ? 'FILLED' : 'OPEN',
        },
      });
    } else if (terms.joiningDate) {
      startsAt = zonedWallTimeToUtc(
        terms.joiningDate,
        terms.startTime ?? '09:00',
        await this.tz(o.salonId),
      );
    }
    return tx.connectAgreement
      .create({
        data: {
          offerId: o.id,
          salonId: o.salonId,
          professionalId: o.professionalId,
          shiftId: o.shiftId,
          conversationId: o.conversationId,
          kind: o.kind,
          version: o.currentVersion,
          terms: terms,
          startsAt,
          endsAt,
          totalPaise:
            terms.kind === 'SHIFT' ? terms.totalPaise : terms.payPaise,
        },
      })
      .then(async (a) => {
        await tx.connectAuditEvent.create({
          data: {
            salonId: o.salonId,
            conversationId: o.conversationId,
            actorUserId: actorId,
            action: 'REC_AGREEMENT_CONFIRMED',
            meta: {
              agreementId: a.id,
              offerId: o.id,
              version: o.currentVersion,
            },
          },
        });
        return a;
      });
  }

  // ---------- Agreements ----------

  agreementDto(
    a: ConnectAgreement & {
      feedback?: { fromSide: string; rating: number; comment: string | null }[];
    },
    side: RecruitSide,
    extra: { salonName?: string; proName?: string } = {},
  ) {
    const terms = this.parseTerms(a.kind, a.terms);
    const fb = a.feedback ?? [];
    const now = new Date();
    const started = a.startsAt ? a.startsAt <= now : true;
    return {
      id: a.id,
      conversationId: a.conversationId,
      kind: a.kind,
      version: a.version,
      terms,
      line: termsLine(terms),
      startsAt: a.startsAt?.toISOString() ?? null,
      endsAt: a.endsAt?.toISOString() ?? null,
      totalPaise: a.totalPaise,
      status: a.status,
      completedAt: a.completedAt?.toISOString() ?? null,
      paymentMarkedAt: a.paymentMarkedAt?.toISOString() ?? null,
      paymentConfirmedAt: a.paymentConfirmedAt?.toISOString() ?? null,
      cancelledAt: a.cancelledAt?.toISOString() ?? null,
      cancelReason: a.cancelReason,
      salonName: extra.salonName ?? null,
      professionalName: extra.proName ?? null,
      myFeedback: fb.find((f) => f.fromSide === side) ?? null,
      theirFeedback: fb.find((f) => f.fromSide !== side)
        ? { rating: fb.find((f) => f.fromSide !== side)!.rating }
        : null,
      can: {
        complete: side === 'SALON' && a.status === 'CONFIRMED' && started,
        noShow: side === 'SALON' && a.status === 'CONFIRMED' && started,
        markPaid:
          side === 'SALON' && a.status === 'COMPLETED' && !a.paymentMarkedAt,
        confirmPayment:
          side === 'PROFESSIONAL' &&
          a.status === 'COMPLETED' &&
          !!a.paymentMarkedAt &&
          !a.paymentConfirmedAt,
        cancel: a.status === 'CONFIRMED' && !started,
        feedback:
          a.status === 'COMPLETED' && !fb.some((f) => f.fromSide === side),
      },
    };
  }

  async agreement(v: ConnectViewer, id: string) {
    const a = await this.prisma.connectAgreement.findFirst({
      where: { id, conversationId: v.conv.id },
      include: { feedback: true },
    });
    if (!a) throw connectNotFound();
    return this.agreementDto(a, this.core.side(v));
  }

  async agreementAction(
    v: ConnectViewer,
    id: string,
    input: {
      action:
        'COMPLETE' | 'MARK_PAID' | 'CONFIRM_PAYMENT' | 'CANCEL' | 'NO_SHOW';
      reason?: string;
    },
  ) {
    const side = this.core.side(v);
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM connect_agreements WHERE id = ${id}::uuid AND "conversationId" = ${v.conv.id}::uuid FOR UPDATE`;
      const a = await tx.connectAgreement.findFirst({
        where: { id, conversationId: v.conv.id },
        include: { feedback: true },
      });
      if (!a) throw connectNotFound();
      const can = this.agreementDto(a, side).can;
      const now = new Date();
      const deny = (m: string) =>
        connectError('RECRUIT_AGREEMENT_STATE', m, HttpStatus.CONFLICT);
      switch (input.action) {
        case 'COMPLETE':
          if (!can.complete)
            throw deny(
              side === 'SALON'
                ? 'This can be marked complete once it has started.'
                : 'Only the salon marks a shift complete.',
            );
          return tx.connectAgreement.update({
            where: { id },
            data: { status: 'COMPLETED', completedAt: now },
          });
        case 'NO_SHOW':
          if (!can.noShow)
            throw deny(
              'A no-show can be recorded by the salon after the start time.',
            );
          return tx.connectAgreement.update({
            where: { id },
            data: { status: 'NO_SHOW', completedAt: now },
          });
        case 'MARK_PAID':
          if (!can.markPaid)
            throw deny(
              'Payment can be marked after the shift is completed, once.',
            );
          return tx.connectAgreement.update({
            where: { id },
            data: { paymentMarkedAt: now },
          });
        case 'CONFIRM_PAYMENT':
          if (!can.confirmPayment)
            throw deny(
              'Payment can be confirmed after the salon marks it as paid.',
            );
          return tx.connectAgreement.update({
            where: { id },
            data: { paymentConfirmedAt: now },
          });
        case 'CANCEL': {
          if (!can.cancel)
            throw deny(
              'Only a confirmed booking that has not started can be cancelled.',
            );
          if (!input.reason)
            throw connectError(
              'RECRUIT_REASON_REQUIRED',
              'Give a reason for cancelling.',
            );
          if (a.shiftId) {
            await tx.$queryRaw`SELECT id FROM connect_shifts WHERE id = ${a.shiftId}::uuid FOR UPDATE`;
            const s = await tx.connectShift.findUniqueOrThrow({
              where: { id: a.shiftId },
            });
            await tx.connectShift.update({
              where: { id: s.id },
              data: {
                filledCount: Math.max(0, s.filledCount - 1),
                status: s.status === 'FILLED' ? 'OPEN' : s.status,
              },
            });
          }
          return tx.connectAgreement.update({
            where: { id },
            data: {
              status: 'CANCELLED',
              cancelledAt: now,
              cancelledBySide: side,
              cancelReason: input.reason,
            },
          });
        }
      }
    });
    const line = termsLine(this.parseTerms(result.kind, result.terms));
    const other = side === 'SALON' ? 'CUSTOMER' : 'SALON';
    const msgs: Record<
      typeof input.action,
      [string, Parameters<ConnectRecruitmentService['system']>[2]['systemType']]
    > = {
      COMPLETE: [`Shift completed: ${line}.`, 'SHIFT_COMPLETED'],
      NO_SHOW: [
        'The salon recorded a no-show for this shift.',
        'ATTENDANCE_REMINDER',
      ],
      MARK_PAID: [
        `The salon marked ${result.totalPaise != null ? rupees(result.totalPaise) : 'the payment'} as paid. Please confirm when you receive it.`,
        'PAYMENT_CONFIRMED',
      ],
      CONFIRM_PAYMENT: [
        'The professional confirmed the payment was received.',
        'PAYMENT_CONFIRMED',
      ],
      CANCEL: [
        `${side === 'SALON' ? 'The salon' : 'The professional'} cancelled: ${line}. Reason: ${input.reason}`,
        'CANCELLATION',
      ],
    };
    const [text, systemType] = msgs[input.action];
    await this.core.system(
      v.conv,
      text,
      { type: 'AGREEMENT', id, systemType },
      other,
    );
    await this.core.event(result.salonId, `REC_AGREEMENT_${input.action}`, {
      conversationId: v.conv.id,
      actorUserId: v.userId,
      valuePaise: result.totalPaise,
    });
    await this.core.audit(
      result.salonId,
      v.conv.id,
      v.userId,
      `REC_AGREEMENT_${input.action}`,
      { agreementId: id, reason: input.reason ?? null },
    );
    this.core.signal();
    return this.agreement(v, id);
  }

  async feedback(
    v: ConnectViewer,
    id: string,
    input: { rating: number; comment?: string },
  ) {
    const side = this.core.side(v);
    const a = await this.prisma.connectAgreement.findFirst({
      where: { id, conversationId: v.conv.id },
      include: { feedback: true },
    });
    if (!a) throw connectNotFound();
    if (!this.agreementDto(a, side).can.feedback)
      throw connectError(
        'RECRUIT_FEEDBACK_STATE',
        'Feedback can be given once, after the work is completed.',
        HttpStatus.CONFLICT,
      );
    try {
      await this.prisma.connectFeedback.create({
        data: {
          agreementId: id,
          fromSide: side,
          fromUserId: v.userId,
          rating: input.rating,
          comment: input.comment ?? null,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      )
        throw connectError(
          'RECRUIT_FEEDBACK_STATE',
          'You already left feedback.',
          HttpStatus.CONFLICT,
        );
      throw err;
    }
    await this.core.event(a.salonId, 'REC_FEEDBACK', {
      conversationId: v.conv.id,
      actorUserId: v.userId,
      meta: { side, rating: input.rating },
    });
    return this.agreement(v, id);
  }

  // ---------- Calendars ----------

  async salonSchedule(salonId: string, userId: string, from: Date, to: Date) {
    await this.core.salonRole(userId, salonId);
    const [agreements, interviews] = await Promise.all([
      this.prisma.connectAgreement.findMany({
        where: {
          salonId,
          status: { in: ['CONFIRMED', 'COMPLETED'] },
          startsAt: { gte: from, lt: to },
        },
        orderBy: { startsAt: 'asc' },
        include: {
          feedback: true,
          professional: {
            select: { connectProProfile: { select: { displayName: true } } },
          },
        },
      }),
      this.prisma.connectInterview.findMany({
        where: {
          salonId,
          status: { in: ['PROPOSED', 'CONFIRMED'] },
          startsAt: { gte: from, lt: to },
        },
        orderBy: { startsAt: 'asc' },
        include: {
          professional: {
            select: { connectProProfile: { select: { displayName: true } } },
          },
        },
      }),
    ]);
    return {
      agreements: agreements.map((a) =>
        this.agreementDto(a, 'SALON', {
          proName: a.professional.connectProProfile?.displayName,
        }),
      ),
      interviews: interviews.map((i) => ({
        id: i.id,
        conversationId: i.conversationId,
        status: i.status,
        mode: i.mode,
        startsAt: i.startsAt.toISOString(),
        durationMinutes: i.durationMinutes,
        location: i.location,
        professionalName: i.professional.connectProProfile?.displayName ?? null,
      })),
    };
  }

  async mySchedule(userId: string) {
    const from = new Date(Date.now() - 30 * 86_400_000);
    const [agreements, offers, interviews] = await Promise.all([
      this.prisma.connectAgreement.findMany({
        where: {
          professionalId: userId,
          OR: [
            { startsAt: { gte: from } },
            { startsAt: null },
            { status: 'COMPLETED', paymentConfirmedAt: null },
          ],
        },
        orderBy: { startsAt: 'asc' },
        include: { feedback: true, salon: { select: { name: true } } },
        take: 100,
      }),
      this.prisma.connectOffer.findMany({
        where: {
          professionalId: userId,
          status: { in: LIVE },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        orderBy: { createdAt: 'desc' },
        include: {
          salon: { select: { name: true } },
          revisions: { orderBy: { version: 'desc' }, take: 1 },
        },
      }),
      this.prisma.connectInterview.findMany({
        where: {
          professionalId: userId,
          status: { in: ['PROPOSED', 'CONFIRMED'] },
          startsAt: { gte: new Date() },
        },
        orderBy: { startsAt: 'asc' },
        include: { salon: { select: { name: true } } },
      }),
    ]);
    return {
      agreements: agreements.map((a) =>
        this.agreementDto(a, 'PROFESSIONAL', { salonName: a.salon.name }),
      ),
      pendingOffers: offers.map((o) => ({
        id: o.id,
        conversationId: o.conversationId,
        kind: o.kind,
        status: o.status,
        salonName: o.salon.name,
        line: o.revisions[0]
          ? termsLine(this.parseTerms(o.kind, o.revisions[0].terms))
          : '',
        expiresAt: o.expiresAt?.toISOString() ?? null,
        yourMove:
          o.status === 'AGREED' || o.proAcceptedVersion !== o.currentVersion,
      })),
      interviews: interviews.map((i) => ({
        id: i.id,
        conversationId: i.conversationId,
        status: i.status,
        mode: i.mode,
        startsAt: i.startsAt.toISOString(),
        durationMinutes: i.durationMinutes,
        location: i.location,
        salonName: i.salon.name,
      })),
    };
  }

  /** Professionals who completed work for this salon, for re-inviting. */
  async pastHires(salonId: string, userId: string) {
    await this.core.salonRole(userId, salonId);
    const rows = await this.prisma.connectAgreement.groupBy({
      by: ['professionalId'],
      where: { salonId, status: 'COMPLETED' },
      _count: { _all: true },
      _max: { completedAt: true },
    });
    const profiles = await this.prisma.connectProProfile.findMany({
      where: { userId: { in: rows.map((r) => r.professionalId) } },
    });
    const blocks = await this.prisma.connectRecruitBlock.findMany({
      where: { salonId },
      select: { professionalId: true },
    });
    const out: (Awaited<ReturnType<ConnectRecruitmentService['profileDto']>> & {
      completedHere: number;
      lastCompletedAt: string | null;
      conversationId: string | null;
    })[] = [];
    for (const r of rows) {
      if (blocks.some((b) => b.professionalId === r.professionalId)) continue;
      const p = profiles.find((x) => x.userId === r.professionalId);
      if (!p) continue;
      const conv = await this.prisma.connectConversation.findUnique({
        where: { recruitmentKey: `${salonId}:${r.professionalId}` },
        select: { id: true },
      });
      out.push({
        ...(await this.core.profileDto(p, 'SALON', { connected: true })),
        completedHere: r._count._all,
        lastCompletedAt: r._max.completedAt?.toISOString() ?? null,
        conversationId: conv?.id ?? null,
      });
    }
    return out.sort((a, b) => b.completedHere - a.completedHere);
  }
}
