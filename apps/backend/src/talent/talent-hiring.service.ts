import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma, TalentStage, type TalentOfferStatus } from '@prisma/client';
import {
  TalentErrorCode,
  TALENT_OPEN_STAGES,
  type NotificationType,
  type TalentApplicationDetail,
  type TalentBoardCard,
  type TalentInterviewDto,
  type TalentInterviewInput,
  type TalentMyHiring,
  type TalentOfferDto,
  type TalentOfferInput,
  type TalentPlacementDto,
} from '@barbercue/shared';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  fail,
  invalid,
  invalidState,
  isUnique,
  notFound,
  PRO_INCLUDE,
  publicProfile,
  TalentCoreService,
  todayIst,
  VACANCY_INCLUDE,
  vacancyCard,
} from './talent-core';

type Tx = Prisma.TransactionClient;
const OPEN = TALENT_OPEN_STAGES as TalentStage[];
const REMIND_BEFORE_MS = 3 * 3_600_000;
const day = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);
const MY_LINK = '/talent/profile?tab=hiring';

const APP_REFS = {
  vacancy: { include: { employer: true } },
  professional: { select: { userId: true, fullName: true } },
} as const satisfies Prisma.TalentApplicationInclude;
type AppRow = Prisma.TalentApplicationGetPayload<{ include: typeof APP_REFS }>;
const WITH_APP = {
  application: { include: APP_REFS },
} as const;
const CARD_INCLUDE = {
  vacancy: { select: { title: true } },
  professional: { include: PRO_INCLUDE },
  interviews: {
    where: { status: 'SCHEDULED' as const },
    orderBy: { startsAt: 'asc' as const },
    take: 1,
  },
} as const satisfies Prisma.TalentApplicationInclude;
type CardRow = Prisma.TalentApplicationGetPayload<{
  include: typeof CARD_INCLUDE;
}>;

/**
 * Interviews, assessments, offers and joining. Every change locks the application row first, so two
 * people acting at once are applied one after the other against the true current stage.
 */
@Injectable()
export class TalentHiringService implements OnModuleInit {
  private readonly logger = new Logger(TalentHiringService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
    private readonly scheduler: DbDeadlineSchedulerService,
  ) {}

  onModuleInit(): void {
    this.scheduler.register({
      name: 'talent-hiring-deadlines',
      domain: 'talent',
      nextDueAt: () => this.nextDueAt(),
      runDue: () => this.runDue(),
    });
  }

  // ---------- Access, locking, transitions ----------
  private async employerApp(userId: string, employerId: string, id: string) {
    await this.core.requireEmployer(userId, employerId);
    const a = await this.prisma.talentApplication.findFirst({
      where: {
        id,
        vacancy: { employerId },
        stage: { not: 'WITHDRAWN' },
        professional: { status: 'ACTIVE', blocks: { none: { employerId } } },
      },
      include: APP_REFS,
    });
    if (!a) throw notFound('Application not found.');
    return a;
  }

  private async locked<T>(
    id: string,
    fn: (tx: Tx, stage: TalentStage) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "talent_applications" WHERE "id" = ${id} FOR UPDATE`;
      const { stage } = await tx.talentApplication.findUniqueOrThrow({
        where: { id },
        select: { stage: true },
      });
      return fn(tx, stage);
    });
  }

  private async to(
    tx: Tx,
    id: string,
    from: TalentStage,
    stage: TalentStage,
    action: string,
    actorUserId: string | null,
    note?: string | null,
  ) {
    if (from !== stage)
      await tx.talentApplication.update({ where: { id }, data: { stage } });
    await this.core.audit(tx, {
      entityType: 'APPLICATION',
      entityId: id,
      action,
      fromStatus: from,
      toStatus: stage,
      actorUserId,
      note: note ?? null,
    });
  }

  private need(stage: TalentStage, allowed: TalentStage[]) {
    if (!allowed.includes(stage))
      throw invalidState('This application is not at the right stage for that.');
  }

  private link(a: AppRow) {
    const e = a.vacancy.employer;
    return e.salonId
      ? `/dashboard/salons/${e.salonId}/hire-staff?tab=board`
      : `/talent/employers/${e.id}?tab=board`;
  }
  private tellCandidate(
    a: AppRow,
    type: NotificationType,
    key: string,
    title: string,
    body: string,
  ) {
    return this.core.notify(
      [a.professional.userId],
      type,
      key,
      title,
      body,
      MY_LINK,
      { applicationId: a.id },
    );
  }
  private async tellEmployer(
    a: AppRow,
    type: NotificationType,
    key: string,
    title: string,
    body: string,
  ) {
    return this.core.notify(
      await this.core.memberIds(a.vacancy.employerId),
      type,
      key,
      title,
      body,
      this.link(a),
      { applicationId: a.id },
    );
  }

  // ---------- Board ----------
  private card(a: CardRow): TalentBoardCard {
    return {
      id: a.id,
      stage: a.stage,
      vacancyId: a.vacancyId,
      vacancyTitle: a.vacancy.title,
      updatedAt: a.updatedAt.toISOString(),
      interviewRequestedAt: a.interviewRequestedAt?.toISOString() ?? null,
      nextInterviewAt: a.interviews[0]?.startsAt.toISOString() ?? null,
      phone: a.sharePhone ? a.professional.user.phone : null,
      note: a.note,
      professional: publicProfile(a.professional, 'talent/files'),
    };
  }

  async board(userId: string, employerId: string, vacancyId?: string) {
    await this.core.requireEmployer(userId, employerId);
    const rows = await this.prisma.talentApplication.findMany({
      where: {
        vacancy: { employerId },
        ...(vacancyId ? { vacancyId } : {}),
        stage: { not: 'WITHDRAWN' },
        professional: { status: 'ACTIVE', blocks: { none: { employerId } } },
      },
      include: CARD_INCLUDE,
      orderBy: { updatedAt: 'desc' },
      take: 301,
    });
    return {
      items: rows.slice(0, 300).map((r) => this.card(r)),
      truncated: rows.length > 300,
    };
  }

  async detail(
    userId: string,
    employerId: string,
    id: string,
  ): Promise<TalentApplicationDetail> {
    const a = await this.employerApp(userId, employerId, id);
    const [row, notes, interviews, assessments, offers, placement, history] =
      await Promise.all([
        this.prisma.talentApplication.findUniqueOrThrow({
          where: { id },
          include: CARD_INCLUDE,
        }),
        this.prisma.talentApplicationNote.findMany({
          where: { applicationId: id },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        this.prisma.talentInterview.findMany({
          where: { applicationId: id },
          include: WITH_APP,
          orderBy: { startsAt: 'desc' },
        }),
        this.prisma.talentAssessment.findMany({
          where: { applicationId: id },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.talentOffer.findMany({
          where: { applicationId: id },
          include: WITH_APP,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.talentPlacement.findUnique({
          where: { applicationId: id },
          include: WITH_APP,
        }),
        this.prisma.talentAuditEvent.findMany({
          where: {
            entityType: 'APPLICATION',
            entityId: id,
            toStatus: { not: null },
          },
          orderBy: { createdAt: 'asc' },
          take: 200,
        }),
      ]);
    void a;
    return {
      card: this.card(row),
      notes: notes.map((n) => ({
        id: n.id,
        body: n.body,
        createdAt: n.createdAt.toISOString(),
        mine: n.authorUserId === userId,
      })),
      interviews: interviews.map((i) => interviewDto(i, true)),
      assessments: assessments.map((x) => assessmentDto(x, true)),
      offers: offers.map(offerDto),
      placement: placement ? placementDto(placement) : null,
      history: history.map((h) => ({
        stage: h.toStatus!,
        at: h.createdAt.toISOString(),
      })),
    };
  }

  async addNote(userId: string, employerId: string, id: string, body: string) {
    await this.employerApp(userId, employerId, id);
    await this.prisma.talentApplicationNote.create({
      data: { applicationId: id, authorUserId: userId, body },
    });
    return this.detail(userId, employerId, id);
  }

  // ---------- Interviews ----------
  private checkStart(startsAt: string) {
    const at = new Date(startsAt);
    const ahead = at.getTime() - Date.now();
    if (ahead < 15 * 60_000 || ahead > 90 * 86_400_000)
      throw invalid('Choose a time from 15 minutes to 90 days ahead.');
    return at;
  }

  async scheduleInterview(
    userId: string,
    employerId: string,
    id: string,
    input: TalentInterviewInput,
  ) {
    const a = await this.employerApp(userId, employerId, id);
    const startsAt = this.checkStart(input.startsAt);
    let iid = '';
    try {
      await this.locked(id, async (tx, stage) => {
        this.need(stage, OPEN);
        const row = await tx.talentInterview.create({
          data: {
            ...input,
            message: input.message || null,
            startsAt,
            applicationId: id,
          },
        });
        iid = row.id;
        await this.to(
          tx,
          id,
          stage,
          'INTERVIEW_SCHEDULED',
          'INTERVIEW_SCHEDULED',
          userId,
        );
      });
    } catch (e) {
      if (isUnique(e))
        throw fail(
          TalentErrorCode.DUPLICATE,
          'An interview is already scheduled. Reschedule it instead.',
          HttpStatus.CONFLICT,
        );
      throw e;
    }
    this.scheduler.signal('talent');
    await this.tellCandidate(
      a,
      'talent.interview',
      `${iid}:scheduled`,
      'Interview scheduled',
      `${a.vacancy.employer.displayName} invited you to an interview for ${a.vacancy.title}. Please confirm.`,
    );
    return this.detail(userId, employerId, id);
  }

  private async employerInterview(
    userId: string,
    employerId: string,
    iid: string,
  ) {
    const i = await this.prisma.talentInterview.findUnique({
      where: { id: iid },
    });
    if (!i) throw notFound('Interview not found.');
    const a = await this.employerApp(userId, employerId, i.applicationId);
    return { i, a };
  }

  async reschedule(
    userId: string,
    employerId: string,
    iid: string,
    input: TalentInterviewInput,
  ) {
    const { i, a } = await this.employerInterview(userId, employerId, iid);
    const startsAt = this.checkStart(input.startsAt);
    await this.locked(a.id, async (tx, stage) => {
      const n = await tx.talentInterview.updateMany({
        where: { id: i.id, status: 'SCHEDULED' },
        data: {
          ...input,
          message: input.message || null,
          startsAt,
          reply: 'PENDING',
          replyNote: null,
          reminderSentAt: null,
        },
      });
      if (!n.count) throw invalidState('This interview can no longer move.');
      await this.to(tx, a.id, stage, stage, 'INTERVIEW_RESCHEDULED', userId);
    });
    this.scheduler.signal('talent');
    await this.tellCandidate(
      a,
      'talent.interview',
      `${iid}:${startsAt.getTime()}`,
      'Interview moved',
      `Your interview for ${a.vacancy.title} has a new time. Please confirm.`,
    );
    return this.detail(userId, employerId, a.id);
  }

  async closeInterview(
    userId: string,
    employerId: string,
    iid: string,
    b: {
      outcome: 'COMPLETED' | 'NO_SHOW' | 'CANCELLED';
      result?: string | null;
      note?: string | null;
      reason?: string | null;
    },
  ) {
    const { a } = await this.employerInterview(userId, employerId, iid);
    await this.locked(a.id, async (tx, stage) => {
      const i = await tx.talentInterview.findUniqueOrThrow({
        where: { id: iid },
      });
      if (i.status !== 'SCHEDULED')
        throw invalidState('This interview is already closed.');
      const now = Date.now();
      if (b.outcome === 'COMPLETED' && now < i.startsAt.getTime())
        throw invalidState('The interview has not started yet.');
      if (b.outcome === 'NO_SHOW') {
        if (now < i.startsAt.getTime() + 15 * 60_000)
          throw invalidState(
            'Wait at least 15 minutes after the start before recording a no-show.',
          );
        if (i.attendedConfirmedAt)
          throw invalidState(
            'The candidate confirmed that they attended, so this cannot be recorded as a no-show.',
          );
      }
      await tx.talentInterview.update({
        where: { id: iid },
        data: {
          status: b.outcome,
          result: b.outcome === 'COMPLETED' ? b.result : null,
          note: b.note || null,
          reason: b.outcome === 'COMPLETED' ? null : b.reason,
        },
      });
      const next: TalentStage =
        b.outcome === 'COMPLETED'
          ? 'INTERVIEW_COMPLETED'
          : b.outcome === 'NO_SHOW'
            ? 'NO_SHOW'
            : 'SHORTLISTED';
      if (stage === 'INTERVIEW_SCHEDULED')
        await this.to(
          tx,
          a.id,
          stage,
          next,
          `INTERVIEW_${b.outcome}`,
          userId,
        );
    });
    const said = {
      COMPLETED: 'was recorded as completed',
      NO_SHOW: 'was recorded as a no-show. You can contest this',
      CANCELLED: 'was cancelled',
    }[b.outcome];
    await this.tellCandidate(
      a,
      'talent.interview',
      `${iid}:${b.outcome}`,
      'Interview update',
      `Your interview for ${a.vacancy.title} ${said}.`,
    );
    return this.detail(userId, employerId, a.id);
  }

  private async myInterview(userId: string, iid: string) {
    const i = await this.prisma.talentInterview.findFirst({
      where: {
        id: iid,
        application: { professional: { userId, status: { not: 'DELETED' } } },
      },
      include: WITH_APP,
    });
    if (!i) throw notFound('Interview not found.');
    return i;
  }

  async replyInterview(
    userId: string,
    iid: string,
    reply: 'CONFIRMED' | 'RESCHEDULE_REQUESTED' | 'DECLINED',
    note: string | null,
  ) {
    const i = await this.myInterview(userId, iid);
    const a = i.application;
    await this.locked(a.id, async (tx, stage) => {
      const n = await tx.talentInterview.updateMany({
        where: { id: iid, status: 'SCHEDULED', startsAt: { gt: new Date() } },
        data: {
          reply,
          replyNote: note,
          ...(reply === 'DECLINED'
            ? { status: 'CANCELLED' as const, reason: 'Declined by candidate' }
            : {}),
        },
      });
      if (!n.count)
        throw invalidState('You can reply only before the interview starts.');
      await this.to(
        tx,
        a.id,
        stage,
        reply === 'DECLINED' && stage === 'INTERVIEW_SCHEDULED'
          ? 'SHORTLISTED'
          : stage,
        `INTERVIEW_${reply}`,
        userId,
      );
    });
    await this.tellEmployer(
      a,
      'talent.interview',
      `${iid}:${reply}:${i.startsAt.getTime()}`,
      'Interview reply',
      `${a.professional.fullName}: ${reply.toLowerCase().replace('_', ' ')}.`,
    );
    return this.mine(userId);
  }

  async confirmAttended(userId: string, iid: string) {
    const i = await this.myInterview(userId, iid);
    if (i.startsAt > new Date())
      throw invalidState('The interview has not started yet.');
    const n = await this.prisma.talentInterview.updateMany({
      where: {
        id: iid,
        status: { in: ['SCHEDULED', 'COMPLETED'] },
        attendedConfirmedAt: null,
      },
      data: { attendedConfirmedAt: new Date() },
    });
    if (!n.count && !i.attendedConfirmedAt)
      throw invalidState(
        'This interview is closed. If it was marked a no-show, contest it.',
      );
    return this.mine(userId);
  }

  async contestNoShow(userId: string, iid: string, reason: string) {
    const i = await this.myInterview(userId, iid);
    const a = i.application;
    await this.locked(a.id, async (tx, stage) => {
      const n = await tx.talentInterview.updateMany({
        where: { id: iid, status: 'NO_SHOW' },
        data: { status: 'DISPUTED', replyNote: reason.slice(0, 400) },
      });
      if (!n.count) throw invalidState('There is no no-show to contest.');
      // The label is lifted until people sort it out; it never stands on one side's word.
      await this.to(
        tx,
        a.id,
        stage,
        stage === 'NO_SHOW' ? 'UNDER_REVIEW' : stage,
        'NO_SHOW_CONTESTED',
        userId,
      );
    });
    await this.tellEmployer(
      a,
      'talent.interview',
      `${iid}:contested`,
      'No-show contested',
      `${a.professional.fullName} says they attended or were not at fault.`,
    );
    return this.mine(userId);
  }

  // ---------- Practical assessments ----------
  async addAssessment(
    userId: string,
    employerId: string,
    id: string,
    b: {
      title: string;
      scheduledAt?: string | null;
      instructions?: string | null;
    },
  ) {
    const a = await this.employerApp(userId, employerId, id);
    let aid = '';
    await this.locked(id, async (tx, stage) => {
      this.need(
        stage,
        OPEN.filter((s) => s !== 'INTERVIEW_SCHEDULED'),
      );
      aid = (
        await tx.talentAssessment.create({
          data: {
            applicationId: id,
            title: b.title,
            scheduledAt: b.scheduledAt ? this.checkStart(b.scheduledAt) : null,
            instructions: b.instructions || null,
          },
        })
      ).id;
      await this.to(
        tx,
        id,
        stage,
        'SKILL_ASSESSMENT',
        'ASSESSMENT_ADDED',
        userId,
      );
    });
    await this.tellCandidate(
      a,
      'talent.interview',
      `${aid}:assessment`,
      'Practical assessment',
      `${a.vacancy.employer.displayName} asked for a practical assessment: ${b.title}.`,
    );
    return this.detail(userId, employerId, id);
  }

  async assess(
    userId: string,
    employerId: string,
    aid: string,
    b: {
      scores: { skill: string; score: number }[];
      result: string;
      note?: string | null;
    },
  ) {
    const x = await this.prisma.talentAssessment.findUnique({
      where: { id: aid },
    });
    if (!x) throw notFound('Assessment not found.');
    const a = await this.employerApp(userId, employerId, x.applicationId);
    const n = await this.prisma.talentAssessment.updateMany({
      where: { id: aid, status: 'OPEN' },
      data: {
        status: 'DONE',
        scores: b.scores as unknown as Prisma.InputJsonValue,
        result: b.result,
        note: b.note || null,
      },
    });
    if (!n.count) throw invalidState('This assessment is already closed.');
    await this.core.audit(this.prisma, {
      entityType: 'APPLICATION',
      entityId: a.id,
      action: 'ASSESSMENT_RECORDED',
      actorUserId: userId,
    });
    return this.detail(userId, employerId, a.id);
  }

  // ---------- Offers ----------
  async makeOffer(
    userId: string,
    employerId: string,
    id: string,
    input: TalentOfferInput,
  ) {
    const a = await this.employerApp(userId, employerId, id);
    await this.core.requireApproved(userId, employerId);
    if (utc(input.replyBy) < todayIst())
      throw invalid('Choose a reply date from today onwards.');
    if (
      input.payPeriod === a.vacancy.payPeriod &&
      input.salaryPaise < a.vacancy.salaryMinPaise
    )
      throw invalid(
        'The guaranteed pay cannot be lower than the minimum you advertised.',
      );
    let oid = '';
    try {
      await this.locked(id, async (tx, stage) => {
        this.need(
          stage,
          OPEN.filter((s) => s !== 'APPLIED' && s !== 'INTERVIEW_SCHEDULED'),
        );
        oid = (
          await tx.talentOffer.create({
            data: {
              ...input,
              commissionText: input.commissionText || null,
              weeklyLeave: input.weeklyLeave || null,
              joiningDate: utc(input.joiningDate),
              replyBy: utc(input.replyBy),
              applicationId: id,
            },
          })
        ).id;
        await this.to(tx, id, stage, 'OFFER_MADE', 'OFFER_MADE', userId);
      });
    } catch (e) {
      if (isUnique(e)) throw invalidState('There is already a live offer.');
      throw e;
    }
    this.scheduler.signal('talent');
    await this.tellCandidate(
      a,
      'talent.offer',
      `${oid}:made`,
      'You have a job offer',
      `${a.vacancy.employer.displayName} made you an offer for ${a.vacancy.title}.`,
    );
    return this.detail(userId, employerId, id);
  }

  async withdrawOffer(
    userId: string,
    employerId: string,
    oid: string,
    reason: string,
  ) {
    const o = await this.prisma.talentOffer.findUnique({ where: { id: oid } });
    if (!o) throw notFound('Offer not found.');
    const a = await this.employerApp(userId, employerId, o.applicationId);
    await this.locked(a.id, async (tx, stage) => {
      const n = await tx.talentOffer.updateMany({
        where: { id: oid, status: 'SENT' },
        data: { status: 'WITHDRAWN', reason, respondedAt: new Date() },
      });
      if (!n.count) throw invalidState('This offer can no longer be withdrawn.');
      await this.to(tx, a.id, stage, 'SHORTLISTED', 'OFFER_WITHDRAWN', userId);
    });
    await this.tellCandidate(
      a,
      'talent.offer',
      `${oid}:withdrawn`,
      'Offer withdrawn',
      `The offer for ${a.vacancy.title} was withdrawn.`,
    );
    return this.detail(userId, employerId, a.id);
  }

  async replyOffer(
    userId: string,
    oid: string,
    accept: boolean,
    reason: string | null,
  ) {
    const o = await this.prisma.talentOffer.findFirst({
      where: {
        id: oid,
        application: { professional: { userId, status: 'ACTIVE' } },
      },
      include: WITH_APP,
    });
    if (!o) throw notFound('Offer not found.');
    const a = o.application;
    await this.locked(a.id, async (tx, stage) => {
      if (accept && o.replyBy < todayIst())
        throw invalidState('This offer has expired.');
      if (accept) {
        // Serialises acceptances of one job, so it can never be filled beyond its openings.
        await tx.$queryRaw`SELECT "id" FROM "talent_vacancies" WHERE "id" = ${a.vacancyId} FOR UPDATE`;
        const v = await tx.talentVacancy.findUniqueOrThrow({
          where: { id: a.vacancyId },
        });
        const taken = await tx.talentPlacement.count({
          where: {
            application: { vacancyId: a.vacancyId },
            status: { notIn: ['CANCELLED', 'REPLACED'] },
          },
        });
        if (taken >= v.openings)
          throw invalidState('All places for this job are already filled.');
      }
      const n = await tx.talentOffer.updateMany({
        where: { id: oid, status: 'SENT' },
        data: {
          status: accept ? 'ACCEPTED' : 'DECLINED',
          reason,
          respondedAt: new Date(),
        },
      });
      if (!n.count) throw invalidState('This offer is no longer open.');
      if (accept) {
        const invite = await tx.talentInvitation.findUnique({
          where: {
            vacancyId_professionalId: {
              vacancyId: a.vacancyId,
              professionalId: a.professionalId,
            },
          },
        });
        await tx.talentPlacement.create({
          data: {
            applicationId: a.id,
            offerId: oid,
            plannedDate: o.joiningDate,
            requestId: invite?.status === 'ACCEPTED' ? invite.requestId : null,
          },
        });
      }
      await this.to(
        tx,
        a.id,
        stage,
        accept ? 'OFFER_ACCEPTED' : 'OFFER_DECLINED',
        accept ? 'OFFER_ACCEPTED' : 'OFFER_DECLINED',
        userId,
      );
    });
    await this.tellEmployer(
      a,
      'talent.offer',
      `${oid}:${accept}`,
      accept ? 'Offer accepted' : 'Offer declined',
      `${a.professional.fullName} ${accept ? 'accepted' : 'declined'} the offer for ${a.vacancy.title}.`,
    );
    return this.mine(userId);
  }

  // ---------- Joining ----------
  private checkDate(s: string, planned: Date) {
    const d = utc(s);
    if (d > todayIst()) throw invalid('The start date cannot be in the future.');
    if (Math.abs(d.getTime() - planned.getTime()) > 60 * 86_400_000)
      throw invalid('That date is too far from the agreed joining date.');
    return d;
  }

  /** Sets one side's own statement. The placement is confirmed only when both dates agree. */
  private async state(
    applicationId: string,
    side: 'employer' | 'professional',
    startDate: string,
    userId: string,
  ): Promise<boolean> {
    return this.locked(applicationId, async (tx, stage) => {
      const p = await tx.talentPlacement.findUnique({
        where: { applicationId },
        include: { request: true },
      });
      if (!p || !['AWAITING_JOINING', 'JOINED'].includes(p.status))
        throw invalidState('This joining cannot be changed any more.');
      const d = this.checkDate(startDate, p.plannedDate);
      const employer = side === 'employer' ? d : p.employerStartDate;
      const professional =
        side === 'professional' ? d : p.professionalStartDate;
      const both =
        !!employer &&
        !!professional &&
        employer.getTime() === professional.getTime();
      const status = both
        ? ('CONFIRMED' as const)
        : professional
          ? ('JOINED' as const)
          : p.status;
      const days = p.request?.replacementDays ?? 0;
      await tx.talentPlacement.update({
        where: { id: p.id },
        data: {
          employerStartDate: employer,
          professionalStartDate: professional,
          status,
          ...(both
            ? {
                confirmedAt: new Date(),
                replacementUntil: days
                  ? new Date(d.getTime() + days * 86_400_000)
                  : null,
              }
            : {}),
        },
      });
      await this.to(
        tx,
        applicationId,
        stage,
        both ? 'PLACEMENT_CONFIRMED' : professional ? 'JOINED' : stage,
        `START_STATED_BY_${side.toUpperCase()}`,
        userId,
      );
      return both;
    });
  }

  async employerStart(
    userId: string,
    employerId: string,
    id: string,
    startDate: string,
  ) {
    const a = await this.employerApp(userId, employerId, id);
    const both = await this.state(id, 'employer', startDate, userId);
    await this.tellCandidate(
      a,
      'talent.joining',
      `${id}:employer:${startDate}`,
      both ? 'Hiring confirmed' : 'Please confirm your start date',
      both
        ? `You and ${a.vacancy.employer.displayName} confirmed the start date.`
        : `${a.vacancy.employer.displayName} says you started on ${startDate}.`,
    );
    return this.detail(userId, employerId, id);
  }

  private async myPlacement(userId: string, pid: string) {
    const p = await this.prisma.talentPlacement.findFirst({
      where: {
        id: pid,
        application: { professional: { userId, status: { not: 'DELETED' } } },
      },
      include: WITH_APP,
    });
    if (!p) throw notFound('Joining record not found.');
    return p;
  }

  async professionalStart(userId: string, pid: string, startDate: string) {
    const p = await this.myPlacement(userId, pid);
    const both = await this.state(
      p.applicationId,
      'professional',
      startDate,
      userId,
    );
    await this.tellEmployer(
      p.application,
      'talent.joining',
      `${p.applicationId}:professional:${startDate}`,
      both ? 'Hiring confirmed' : 'Please confirm the start date',
      `${p.application.professional.fullName} says they started on ${startDate}.`,
    );
    return this.mine(userId);
  }

  private async cancelJoining(
    applicationId: string,
    offer: TalentOfferStatus,
    reason: string,
    userId: string,
    allowJoined = false,
  ) {
    await this.locked(applicationId, async (tx, stage) => {
      const n = await tx.talentPlacement.updateMany({
        where: {
          applicationId,
          status: allowJoined
            ? { in: ['AWAITING_JOINING', 'JOINED'] }
            : 'AWAITING_JOINING',
        },
        data: { status: 'CANCELLED', reason },
      });
      if (!n.count)
        throw invalidState('A joining that has started cannot be cancelled.');
      await tx.talentOffer.updateMany({
        where: { applicationId, status: 'ACCEPTED' },
        data: { status: offer, reason },
      });
      await this.to(
        tx,
        applicationId,
        stage,
        'JOINING_CANCELLED',
        'JOINING_CANCELLED',
        userId,
        null,
      );
    });
  }

  async employerCancelJoining(
    userId: string,
    employerId: string,
    id: string,
    reason: string,
  ) {
    const a = await this.employerApp(userId, employerId, id);
    await this.cancelJoining(id, 'WITHDRAWN', reason, userId);
    await this.tellCandidate(
      a,
      'talent.joining',
      `${id}:cancelled`,
      'Joining cancelled',
      `${a.vacancy.employer.displayName} cancelled the joining for ${a.vacancy.title}.`,
    );
    return this.detail(userId, employerId, id);
  }
  async professionalCancelJoining(userId: string, pid: string, reason: string) {
    const p = await this.myPlacement(userId, pid);
    await this.cancelJoining(p.applicationId, 'DECLINED', reason, userId);
    await this.tellEmployer(
      p.application,
      'talent.joining',
      `${p.applicationId}:cancelled`,
      'Joining cancelled',
      `${p.application.professional.fullName} cancelled joining.`,
    );
    return this.mine(userId);
  }
  /** Works with every flag off, so a stuck hire can always be resolved. */
  async adminCancelJoining(adminId: string, pid: string, note: string) {
    const p = await this.prisma.talentPlacement.findUnique({
      where: { id: pid },
    });
    if (!p) throw notFound('Placement not found.');
    await this.cancelJoining(p.applicationId, 'WITHDRAWN', note, adminId, true);
    return { ok: true };
  }

  // ---------- Candidate and employer lists ----------
  async mine(userId: string): Promise<TalentMyHiring> {
    const application = { professional: { userId } };
    const [interviews, assessments, offers, placements, invitations] =
      await Promise.all([
        this.prisma.talentInterview.findMany({
          where: { application },
          include: WITH_APP,
          orderBy: { startsAt: 'desc' },
          take: 100,
        }),
        this.prisma.talentAssessment.findMany({
          where: { application },
          include: {
            application: { include: { vacancy: { select: { title: true } } } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        this.prisma.talentOffer.findMany({
          where: { application },
          include: WITH_APP,
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        this.prisma.talentPlacement.findMany({
          where: { application },
          include: WITH_APP,
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        this.prisma.talentInvitation.findMany({
          where: { professional: { userId }, status: 'SENT' },
          include: { vacancy: { include: VACANCY_INCLUDE } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      ]);
    return {
      interviews: interviews.map((i) => interviewDto(i, false)),
      assessments: assessments.map((x) => ({
        ...assessmentDto(x, false),
        jobTitle: x.application.vacancy.title,
      })),
      offers: offers.map(offerDto),
      placements: placements.map(placementDto),
      invitations: invitations.map((i) => ({
        id: i.id,
        message: i.message,
        createdAt: i.createdAt.toISOString(),
        status: i.status,
        vacancy: vacancyCard(i.vacancy),
      })),
    };
  }

  async employerLists(userId: string, employerId: string) {
    await this.core.requireEmployer(userId, employerId);
    const application: Prisma.TalentApplicationWhereInput = {
      vacancy: { employerId },
      professional: { status: 'ACTIVE', blocks: { none: { employerId } } },
    };
    const [interviews, offers, placements] = await Promise.all([
      this.prisma.talentInterview.findMany({
        where: { application },
        include: WITH_APP,
        orderBy: { startsAt: 'desc' },
        take: 100,
      }),
      this.prisma.talentOffer.findMany({
        where: { application },
        include: WITH_APP,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.talentPlacement.findMany({
        where: { application },
        include: WITH_APP,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    return {
      interviews: interviews.map((i) => interviewDto(i, true)),
      offers: offers.map(offerDto),
      placements: placements.map(placementDto),
    };
  }

  // ---------- Deadlines ----------
  async nextDueAt(): Promise<Date | null> {
    const [i, o] = await Promise.all([
      this.prisma.talentInterview.findFirst({
        where: { status: 'SCHEDULED', reminderSentAt: null },
        orderBy: { startsAt: 'asc' },
        select: { startsAt: true },
      }),
      this.prisma.talentOffer.findFirst({
        where: { status: 'SENT' },
        orderBy: { replyBy: 'asc' },
        select: { replyBy: true },
      }),
    ]);
    const times = [
      i && i.startsAt.getTime() - REMIND_BEFORE_MS,
      // The reply day ends at midnight in India.
      o && o.replyBy.getTime() + 18.5 * 3_600_000,
    ].filter((t): t is number => typeof t === 'number');
    return times.length ? new Date(Math.min(...times)) : null;
  }

  async runDue(now = new Date()): Promise<void> {
    const due = await this.prisma.talentInterview.findMany({
      where: {
        status: 'SCHEDULED',
        reminderSentAt: null,
        startsAt: { lte: new Date(now.getTime() + REMIND_BEFORE_MS) },
      },
      include: WITH_APP,
      take: 100,
    });
    for (const i of due) {
      // Claimed before sending: two instances never send the same reminder.
      const claim = await this.prisma.talentInterview.updateMany({
        where: { id: i.id, reminderSentAt: null, startsAt: i.startsAt },
        data: { reminderSentAt: now },
      });
      if (!claim.count || i.startsAt <= now) continue;
      const key = `${i.id}:remind:${i.startsAt.getTime()}`;
      const text = `Interview for ${i.application.vacancy.title} starts soon.`;
      await this.tellCandidate(
        i.application,
        'talent.interview',
        key,
        'Interview reminder',
        text,
      );
      await this.tellEmployer(
        i.application,
        'talent.interview',
        `${key}:e`,
        'Interview reminder',
        text,
      );
    }
    const expired = await this.prisma.talentOffer.findMany({
      where: { status: 'SENT', replyBy: { lt: todayIst(now) } },
      include: WITH_APP,
      take: 100,
    });
    for (const o of expired) {
      try {
        await this.locked(o.applicationId, async (tx, stage) => {
          const n = await tx.talentOffer.updateMany({
            where: { id: o.id, status: 'SENT' },
            data: { status: 'EXPIRED' },
          });
          if (n.count && stage === 'OFFER_MADE')
            await this.to(
              tx,
              o.applicationId,
              stage,
              'SHORTLISTED',
              'OFFER_EXPIRED',
              null,
            );
        });
        await this.tellCandidate(
          o.application,
          'talent.offer',
          `${o.id}:expired`,
          'Offer expired',
          `The offer for ${o.application.vacancy.title} expired.`,
        );
      } catch (e) {
        this.logger.warn(
          `Offer expiry failed: ${e instanceof Error ? e.message : 'unknown'}`,
        );
      }
    }
  }
}

// ---------- Mappers ----------
type WithApp = { application: AppRow };
const names = (a: AppRow) => ({
  title: a.vacancy.title,
  employerName: a.vacancy.employer.displayName,
  candidateName: a.professional.fullName,
});
function interviewDto(
  i: Prisma.TalentInterviewGetPayload<object> & WithApp,
  employer: boolean,
): TalentInterviewDto {
  return {
    id: i.id,
    applicationId: i.applicationId,
    startsAt: i.startsAt.toISOString(),
    durationMinutes: i.durationMinutes,
    mode: i.mode,
    location: i.location,
    message: i.message,
    status: i.status,
    reply: i.reply,
    replyNote: i.replyNote,
    reason: i.reason,
    attendedConfirmedAt: i.attendedConfirmedAt?.toISOString() ?? null,
    result: employer ? i.result : null,
    note: employer ? i.note : null,
    ...names(i.application),
  };
}
function assessmentDto(
  x: Prisma.TalentAssessmentGetPayload<object>,
  employer: boolean,
) {
  return {
    id: x.id,
    title: x.title,
    scheduledAt: x.scheduledAt?.toISOString() ?? null,
    instructions: x.instructions,
    status: x.status,
    scores: employer
      ? (x.scores as unknown as { skill: string; score: number }[])
      : [],
    result: employer ? x.result : null,
    note: employer ? x.note : null,
  };
}
function offerDto(
  o: Prisma.TalentOfferGetPayload<object> & WithApp,
): TalentOfferDto {
  return {
    id: o.id,
    applicationId: o.applicationId,
    salaryPaise: o.salaryPaise,
    payPeriod: o.payPeriod,
    commissionText: o.commissionText,
    terms: o.terms,
    workingHours: o.workingHours,
    weeklyLeave: o.weeklyLeave,
    joiningDate: day(o.joiningDate),
    replyBy: day(o.replyBy),
    // A lapsed offer reads as expired even before the sweep records it.
    status: o.status === 'SENT' && o.replyBy < todayIst() ? 'EXPIRED' : o.status,
    reason: o.reason,
    createdAt: o.createdAt.toISOString(),
    ...names(o.application),
  };
}
export function placementDto(
  p: Prisma.TalentPlacementGetPayload<object> & WithApp,
): TalentPlacementDto {
  return {
    id: p.id,
    applicationId: p.applicationId,
    status: p.status,
    plannedDate: day(p.plannedDate),
    employerStartDate: p.employerStartDate && day(p.employerStartDate),
    professionalStartDate:
      p.professionalStartDate && day(p.professionalStartDate),
    confirmedAt: p.confirmedAt?.toISOString() ?? null,
    replacementUntil: p.replacementUntil && day(p.replacementUntil),
    reason: p.reason,
    managed: !!p.requestId,
    ...names(p.application),
  };
}
export const PLACEMENT_REFS = WITH_APP;
