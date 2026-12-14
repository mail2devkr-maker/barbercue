import { HttpStatus, Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma, TalentCheckStatus } from '@prisma/client';
import {
  Role,
  TalentErrorCode,
  TALENT_EMPLOYER_CHECKS,
  TALENT_EMPLOYER_CRITERIA,
  TALENT_MIN_RATINGS,
  TALENT_PRO_CHECKS,
  TALENT_PRO_CRITERIA,
  TALENT_REVIEW_BLIND_DAYS,
  TALENT_REVIEW_WINDOW_DAYS,
  type AuthenticatedUser,
  type TalentCheckDto,
  type TalentCheckType,
  type TalentRatingSummary,
  type TalentReviewable,
  type TalentReviewDto,
  type TalentStaffRoleAll,
} from '@barbercue/shared';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import {
  fail,
  forbidden,
  invalid,
  invalidState,
  isUnique,
  notFound,
  TalentCoreService,
} from './talent-core';

const DAY = 86_400_000;
const EXPIRY_DAYS: Record<string, number> = {
  IDENTITY: 1095,
  SKILL: 365,
  CERTIFICATE: 730,
  PAYMENT_RELIABILITY: 180,
};
type Party = 'EMPLOYER' | 'PROFESSIONAL';

/**
 * Verification records, two-way reviews and appeals. Every decision is a person's, with a written
 * reason, and can be appealed. No hidden score or blacklist exists anywhere in this file.
 */
@Injectable()
export class TalentTrustService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
    private readonly storage: PrivateObjectStorageService,
    private readonly scheduler: DbDeadlineSchedulerService,
  ) {}

  onModuleInit(): void {
    this.scheduler.register({
      name: 'talent-trust-sweeps',
      domain: 'talent',
      nextDueAt: async () => {
        const [r, f] = await Promise.all([
          this.prisma.talentReview.findFirst({
            where: { status: 'SUBMITTED' },
            orderBy: { publishAt: 'asc' },
          }),
          this.prisma.talentFieldSubmission.findFirst({
            where: { status: 'PENDING_CONSENT' },
            orderBy: { expiresAt: 'asc' },
          }),
        ]);
        const t = [r?.publishAt.getTime(), f?.expiresAt.getTime()].filter(
          (x): x is number => typeof x === 'number',
        );
        return t.length ? new Date(Math.min(...t)) : null;
      },
      runDue: () => this.sweep(),
    });
  }

  async sweep(now = new Date()) {
    // The blind window ended: whatever was written is shown, even if the other side never wrote.
    await this.prisma.talentReview.updateMany({
      where: { status: 'SUBMITTED', publishAt: { lte: now } },
      data: { status: 'PUBLISHED' },
    });
    await this.prisma.talentFieldSubmission.updateMany({
      where: { status: 'PENDING_CONSENT', expiresAt: { lte: now } },
      data: { status: 'EXPIRED' },
    });
  }

  // ---------- Staff roles ----------
  /** PLATFORM_ADMIN always; otherwise the Talent staff role recorded for this internal admin. */
  async requireStaff(user: AuthenticatedUser, roles: TalentStaffRoleAll[]) {
    if (user.roles.includes(Role.PLATFORM_ADMIN)) return 'ADMIN';
    const row = await this.prisma.talentStaff.findUnique({
      where: { userId: user.id },
    });
    if (!row || !roles.includes(row.role))
      throw forbidden('Your Talent role does not allow this.');
    return row.role;
  }

  // ---------- Verification ----------
  private checkDto(
    v: Prisma.TalentVerificationGetPayload<{
      include: { professional: true; employer: true };
    }>,
  ): TalentCheckDto {
    const active =
      v.status === 'VERIFIED' && (!v.expiresAt || v.expiresAt > new Date());
    return {
      id: v.id,
      subject: v.professionalId ? 'PROFESSIONAL' : 'EMPLOYER',
      subjectId: (v.professionalId ?? v.employerId)!,
      subjectName:
        v.professional?.fullName ?? v.employer?.displayName ?? 'Unknown',
      type: v.type as TalentCheckType,
      skill: v.skill,
      status: v.status,
      note: v.note,
      hasFile: !!v.fileId,
      reason: v.reason,
      verifiedAt: v.verifiedAt?.toISOString() ?? null,
      expiresAt: v.expiresAt?.toISOString() ?? null,
      createdAt: v.createdAt.toISOString(),
      active,
    };
  }
  private readonly withSubject = {
    professional: true,
    employer: true,
  } as const;

  async requestForMe(
    userId: string,
    b: {
      type: string;
      skill?: string | null;
      fileId?: string | null;
      note: string;
    },
  ) {
    const p = await this.prisma.talentProfessional.findUnique({
      where: { userId },
      include: { skills: true, files: true },
    });
    if (!p || p.status !== 'ACTIVE')
      throw fail(
        TalentErrorCode.PROFILE_REQUIRED,
        'Create your professional profile first.',
        HttpStatus.NOT_FOUND,
      );
    if (!(TALENT_PRO_CHECKS as readonly string[]).includes(b.type))
      throw invalid('Choose a check for professionals.');
    if (b.type === 'SKILL') {
      const key = (b.skill ?? '').trim().toLowerCase();
      if (!p.skills.some((s) => s.nameKey === key))
        throw invalid('Add this skill to your profile first.');
    }
    // Evidence is only ever one of the person's own files, and it stays private.
    if (b.fileId && !p.files.some((f) => f.id === b.fileId))
      throw notFound('File not found.');
    return this.createCheck(
      {
        professionalId: p.id,
        type: b.type,
        skill: b.type === 'SKILL' ? b.skill!.trim().toLowerCase() : null,
        fileId: b.fileId ?? null,
        note: b.note,
      },
      userId,
    );
  }

  async requestForEmployer(
    userId: string,
    employerId: string,
    b: { type: string; note: string },
  ) {
    await this.core.requireEmployer(userId, employerId);
    if (!(TALENT_EMPLOYER_CHECKS as readonly string[]).includes(b.type))
      throw invalid('Choose a check for employers.');
    return this.createCheck({ employerId, type: b.type, note: b.note }, userId);
  }

  private async createCheck(
    data: Omit<Prisma.TalentVerificationUncheckedCreateInput, 'requestedById'>,
    userId: string,
  ) {
    try {
      const v = await this.prisma.$transaction(async (tx) => {
        const row = await tx.talentVerification.create({
          data: { ...data, requestedById: userId },
          include: this.withSubject,
        });
        await this.core.audit(tx, {
          entityType: 'CHECK',
          entityId: row.id,
          action: 'REQUESTED',
          toStatus: 'REQUESTED',
          actorUserId: userId,
        });
        return row;
      });
      return this.checkDto(v);
    } catch (e) {
      if (isUnique(e))
        throw fail(
          TalentErrorCode.DUPLICATE,
          'This check is already waiting or done.',
          HttpStatus.CONFLICT,
        );
      throw e;
    }
  }

  async myChecks(userId: string) {
    const rows = await this.prisma.talentVerification.findMany({
      where: { professional: { userId } },
      include: this.withSubject,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.checkDto(r));
  }
  async employerChecks(userId: string, employerId: string) {
    await this.core.requireEmployer(userId, employerId);
    const rows = await this.prisma.talentVerification.findMany({
      where: { employerId },
      include: this.withSubject,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.checkDto(r));
  }

  async checkQueue(
    user: AuthenticatedUser,
    q: { status?: string; page: number },
  ) {
    await this.requireStaff(user, [
      'VERIFICATION_OFFICER',
      'RECRUITMENT_ADMIN',
    ]);
    const where: Prisma.TalentVerificationWhereInput = {
      status:
        q.status && q.status in TalentCheckStatus
          ? (q.status as TalentCheckStatus)
          : 'REQUESTED',
    };
    const [total, rows] = await Promise.all([
      this.prisma.talentVerification.count({ where }),
      this.prisma.talentVerification.findMany({
        where,
        include: this.withSubject,
        orderBy: { createdAt: 'asc' },
        skip: (q.page - 1) * 25,
        take: 25,
      }),
    ]);
    return {
      total,
      page: q.page,
      pageSize: 25,
      items: rows.map((r) => this.checkDto(r)),
    };
  }

  /** Evidence bytes for a verifier only. */
  async evidence(user: AuthenticatedUser, id: string) {
    await this.requireStaff(user, [
      'VERIFICATION_OFFICER',
      'RECRUITMENT_ADMIN',
    ]);
    const v = await this.prisma.talentVerification.findUnique({
      where: { id },
    });
    const f = v?.fileId
      ? await this.prisma.talentFile.findFirst({
          where: { id: v.fileId, professionalId: v.professionalId ?? '' },
        })
      : null;
    const body = f ? await this.storage.get(f.storageKey) : null;
    if (!f || !body) throw notFound('No evidence file.');
    await this.core.audit(this.prisma, {
      entityType: 'CHECK',
      entityId: id,
      action: 'EVIDENCE_VIEWED',
      actorUserId: user.id,
    });
    return { body, mimeType: f.mimeType };
  }

  async decide(
    user: AuthenticatedUser,
    id: string,
    b: {
      status: 'VERIFIED' | 'REJECTED' | 'REVOKED';
      reason: string;
      expiresInDays?: number | null;
    },
  ) {
    await this.requireStaff(user, [
      'VERIFICATION_OFFICER',
      'RECRUITMENT_ADMIN',
    ]);
    const v = await this.prisma.talentVerification.findUnique({
      where: { id },
      include: { professional: true, employer: { include: { members: true } } },
    });
    if (!v) throw notFound('Check not found.');
    // Nobody verifies themself or a business they belong to.
    if (
      v.professional?.userId === user.id ||
      v.employer?.members.some((m) => m.userId === user.id)
    )
      throw forbidden('Someone else has to decide this check.');
    const from: TalentCheckStatus =
      b.status === 'REVOKED' ? 'VERIFIED' : 'REQUESTED';
    const days = b.expiresInDays ?? EXPIRY_DAYS[v.type] ?? 730;
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentVerification.updateMany({
        where: { id, status: from },
        data: {
          status: b.status,
          reason: b.reason,
          verifierId: user.id,
          ...(b.status === 'VERIFIED'
            ? {
                verifiedAt: new Date(),
                expiresAt: new Date(Date.now() + days * DAY),
              }
            : {}),
        },
      });
      if (!n.count)
        throw invalidState('This check is not waiting for that decision.');
      await this.core.audit(tx, {
        entityType: 'CHECK',
        entityId: id,
        action: 'DECIDED',
        fromStatus: from,
        toStatus: b.status,
        actorUserId: user.id,
        note: b.reason,
      });
    });
    const users = v.professional
      ? [v.professional.userId]
      : await this.core.memberIds(v.employerId!);
    await this.core.notify(
      users,
      'talent.verification',
      `${id}:${b.status}`,
      'Verification update',
      `${v.type.toLowerCase().replace('_', ' ')}: ${b.status.toLowerCase()}.`,
      v.professional
        ? '/talent/profile?tab=trust'
        : `/talent/employers/${v.employerId}?tab=trust`,
      { checkId: id },
    );
    return { ok: true };
  }

  // ---------- Reviews ----------
  private criteria(author: Party): readonly string[] {
    return author === 'EMPLOYER'
      ? TALENT_EMPLOYER_CRITERIA
      : TALENT_PRO_CRITERIA;
  }

  /** Engagements this side may still review: a confirmed hire or a finished shift, within 30 days. */
  async reviewable(side: {
    professionalId?: string;
    employerId?: string;
  }): Promise<TalentReviewable[]> {
    const since = new Date(Date.now() - TALENT_REVIEW_WINDOW_DAYS * DAY);
    const author: Party = side.employerId ? 'EMPLOYER' : 'PROFESSIONAL';
    const [hires, shifts] = await Promise.all([
      this.prisma.talentPlacement.findMany({
        where: {
          status: { in: ['CONFIRMED', 'REPLACEMENT_REQUESTED', 'REPLACED'] },
          confirmedAt: { gte: since },
          application: side.employerId
            ? { vacancy: { employerId: side.employerId } }
            : { professionalId: side.professionalId },
        },
        include: {
          application: {
            include: {
              professional: { select: { fullName: true } },
              vacancy: { include: { employer: true } },
            },
          },
        },
      }),
      this.prisma.talentShiftBooking.findMany({
        where: {
          status: {
            in: ['COMPLETED', 'PAYMENT_PENDING', 'CLOSED', 'DISPUTE_RESOLVED'],
          },
          endsAt: { gte: since },
          ...(side.employerId
            ? { shift: { employerId: side.employerId } }
            : { professionalId: side.professionalId }),
        },
        include: {
          professional: { select: { fullName: true } },
          shift: { include: { employer: true } },
        },
      }),
    ]);
    const done = await this.prisma.talentReview.findMany({
      where: {
        authorParty: author,
        engagementId: {
          in: [...hires.map((h) => h.id), ...shifts.map((s) => s.id)],
        },
      },
      select: { engagementId: true },
    });
    const reviewed = new Set(done.map((d) => d.engagementId));
    return [
      ...hires.map((h) => ({
        engagement: 'HIRE' as const,
        engagementId: h.id,
        title: h.application.vacancy.title,
        otherName:
          author === 'EMPLOYER'
            ? h.application.professional.fullName
            : h.application.vacancy.employer.displayName,
        endedAt: h.confirmedAt!.toISOString(),
        reviewed: reviewed.has(h.id),
      })),
      ...shifts.map((s) => ({
        engagement: 'SHIFT' as const,
        engagementId: s.id,
        title: s.shift.title,
        otherName:
          author === 'EMPLOYER'
            ? s.professional.fullName
            : s.shift.employer.displayName,
        endedAt: s.endsAt.toISOString(),
        reviewed: reviewed.has(s.id),
      })),
    ];
  }

  private async engagement(kind: 'HIRE' | 'SHIFT', id: string) {
    if (kind === 'HIRE') {
      const p = await this.prisma.talentPlacement.findUnique({
        where: { id },
        include: {
          application: { include: { vacancy: true, professional: true } },
        },
      });
      if (!p?.confirmedAt) return null;
      return {
        professionalId: p.application.professionalId,
        professionalUserId: p.application.professional.userId,
        employerId: p.application.vacancy.employerId,
        endedAt: p.confirmedAt,
        openDispute: false,
      };
    }
    const b = await this.prisma.talentShiftBooking.findUnique({
      where: { id },
      include: {
        shift: true,
        professional: true,
        disputes: { where: { status: 'OPEN' } },
      },
    });
    if (
      !b ||
      !['COMPLETED', 'PAYMENT_PENDING', 'CLOSED', 'DISPUTE_RESOLVED'].includes(
        b.status,
      )
    )
      return null;
    return {
      professionalId: b.professionalId,
      professionalUserId: b.professional.userId,
      employerId: b.shift.employerId,
      endedAt: b.endsAt,
      openDispute: b.disputes.length > 0,
    };
  }

  async submit(
    userId: string,
    asEmployerId: string | null,
    b: {
      engagement: 'HIRE' | 'SHIFT';
      engagementId: string;
      ratings: Record<string, number>;
      comment?: string | null;
    },
  ) {
    const e = await this.engagement(b.engagement, b.engagementId);
    if (!e) throw notFound('Only finished work can be reviewed.');
    const author: Party = asEmployerId ? 'EMPLOYER' : 'PROFESSIONAL';
    if (asEmployerId) {
      await this.core.requireEmployer(userId, asEmployerId);
      if (e.employerId !== asEmployerId)
        throw notFound('Only finished work can be reviewed.');
    } else if (e.professionalUserId !== userId)
      throw notFound('Only finished work can be reviewed.');
    if (Date.now() > e.endedAt.getTime() + TALENT_REVIEW_WINDOW_DAYS * DAY)
      throw invalidState(
        'Reviews can be written up to 30 days after the work.',
      );
    if (e.openDispute)
      throw invalidState('Wait until the dispute about this shift is decided.');
    const keys = this.criteria(author);
    const given = Object.keys(b.ratings);
    if (given.length !== keys.length || !keys.every((k) => given.includes(k)))
      throw invalid(`Rate each of: ${keys.join(', ')}.`);
    const overall = Math.round(
      Object.values(b.ratings).reduce((n, v) => n + v, 0) / keys.length,
    );
    const publishAt = new Date(
      Math.max(Date.now(), e.endedAt.getTime()) +
        TALENT_REVIEW_BLIND_DAYS * DAY,
    );
    try {
      await this.prisma.$transaction(async (tx) => {
        const r = await tx.talentReview.create({
          data: {
            engagement: b.engagement,
            engagementId: b.engagementId,
            authorParty: author,
            authorUserId: userId,
            professionalId: e.professionalId,
            employerId: e.employerId,
            ratings: b.ratings,
            overall,
            comment: b.comment || null,
            publishAt,
          },
        });
        // Double-blind: when both have written, both appear together, so neither can answer the other.
        const other = await tx.talentReview.updateMany({
          where: {
            engagement: b.engagement,
            engagementId: b.engagementId,
            authorParty: author === 'EMPLOYER' ? 'PROFESSIONAL' : 'EMPLOYER',
            status: 'SUBMITTED',
          },
          data: { status: 'PUBLISHED', publishAt: new Date() },
        });
        if (other.count)
          await tx.talentReview.update({
            where: { id: r.id },
            data: { status: 'PUBLISHED', publishAt: new Date() },
          });
        await this.core.audit(tx, {
          entityType: 'REVIEW',
          entityId: r.id,
          action: 'SUBMITTED',
          actorUserId: userId,
        });
      });
    } catch (err) {
      if (isUnique(err))
        throw fail(
          TalentErrorCode.DUPLICATE,
          'You already reviewed this.',
          HttpStatus.CONFLICT,
        );
      throw err;
    }
    return { ok: true };
  }

  private reviewDto(
    r: Prisma.TalentReviewGetPayload<object>,
    names: Map<string, string>,
    viewerUserId: string | null,
  ): TalentReviewDto {
    const about =
      r.authorParty === 'EMPLOYER' ? r.professionalId : r.employerId;
    return {
      id: r.id,
      engagement: r.engagement as 'HIRE' | 'SHIFT',
      engagementId: r.engagementId,
      authorParty: r.authorParty,
      aboutName: names.get(about) ?? '',
      ratings: r.ratings as Record<string, number>,
      overall: r.overall,
      comment: r.comment,
      status: r.status,
      publishAt: r.publishAt.toISOString(),
      response: r.response,
      createdAt: r.createdAt.toISOString(),
      mine: r.authorUserId === viewerUserId,
    };
  }
  private async names(rows: Prisma.TalentReviewGetPayload<object>[]) {
    const [pros, emps] = await Promise.all([
      this.prisma.talentProfessional.findMany({
        where: { id: { in: rows.map((r) => r.professionalId) } },
        select: { id: true, fullName: true },
      }),
      this.prisma.talentEmployer.findMany({
        where: { id: { in: rows.map((r) => r.employerId) } },
        select: { id: true, displayName: true },
      }),
    ]);
    return new Map([
      ...pros.map((p) => [p.id, p.fullName] as [string, string]),
      ...emps.map((e) => [e.id, e.displayName] as [string, string]),
    ]);
  }

  /** Reviews about one side that are published. Authors of reviews about employers are not named. */
  async publicReviews(about: {
    professionalId?: string;
    employerId?: string;
  }): Promise<{ summary: TalentRatingSummary; items: TalentReviewDto[] }> {
    const where: Prisma.TalentReviewWhereInput = {
      status: 'PUBLISHED',
      ...(about.professionalId
        ? { professionalId: about.professionalId, authorParty: 'EMPLOYER' }
        : { employerId: about.employerId, authorParty: 'PROFESSIONAL' }),
    };
    const rows = await this.prisma.talentReview.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const names = await this.names(rows);
    const summary: TalentRatingSummary = {
      average: null,
      count: rows.length,
      criteria: {},
    };
    if (rows.length >= TALENT_MIN_RATINGS) {
      summary.average =
        Math.round(
          (rows.reduce((n, r) => n + r.overall, 0) / rows.length) * 10,
        ) / 10;
      for (const k of Object.keys(rows[0].ratings as object)) {
        const v = rows.map(
          (r) => (r.ratings as Record<string, number>)[k] ?? 0,
        );
        summary.criteria[k] =
          Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
      }
    }
    return {
      summary,
      items: rows.map((r) => ({
        ...this.reviewDto(r, names, null),
        // Name the business a review is about, never the professional who wrote about it.
        aboutName: about.employerId
          ? 'A professional'
          : (names.get(r.employerId) ?? ''),
      })),
    };
  }

  async mine(userId: string, asEmployerId: string | null) {
    if (asEmployerId) await this.core.requireEmployer(userId, asEmployerId);
    const p = asEmployerId
      ? null
      : await this.prisma.talentProfessional.findUnique({ where: { userId } });
    if (!asEmployerId && !p) throw notFound('Create your profile first.');
    const side = asEmployerId
      ? { employerId: asEmployerId }
      : { professionalId: p!.id };
    const rows = await this.prisma.talentReview.findMany({
      where: side,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const names = await this.names(rows);
    const author: Party = asEmployerId ? 'EMPLOYER' : 'PROFESSIONAL';
    return {
      reviewable: await this.reviewable(side),
      written: rows
        .filter((r) => r.authorParty === author)
        .map((r) => this.reviewDto(r, names, userId)),
      // What others wrote is shown only once published: the blind window protects both sides.
      received: rows
        .filter((r) => r.authorParty !== author && r.status === 'PUBLISHED')
        .map((r) => this.reviewDto(r, names, userId)),
      summary: (await this.publicReviews(side)).summary,
    };
  }

  /** One reply, by the side the review is about, to a published review. */
  async respond(
    userId: string,
    asEmployerId: string | null,
    id: string,
    response: string,
  ) {
    const r = await this.prisma.talentReview.findUnique({ where: { id } });
    if (!r || r.status !== 'PUBLISHED') throw notFound('Review not found.');
    if (asEmployerId) {
      await this.core.requireEmployer(userId, asEmployerId);
      if (r.authorParty !== 'PROFESSIONAL' || r.employerId !== asEmployerId)
        throw notFound('Review not found.');
    } else {
      const p = await this.prisma.talentProfessional.findUnique({
        where: { userId },
      });
      if (r.authorParty !== 'EMPLOYER' || r.professionalId !== p?.id)
        throw notFound('Review not found.');
    }
    const n = await this.prisma.talentReview.updateMany({
      where: { id, response: null },
      data: { response, respondedAt: new Date() },
    });
    if (!n.count) throw invalidState('You already replied.');
    return { ok: true };
  }

  async moderationQueue(
    user: AuthenticatedUser,
    q: { status?: string; page: number },
  ) {
    await this.requireStaff(user, ['SUPPORT']);
    const where: Prisma.TalentReviewWhereInput =
      q.status === 'HIDDEN'
        ? { status: 'HIDDEN' }
        : q.status === 'ALL'
          ? {}
          : { flaggedAt: { not: null }, status: 'PUBLISHED' };
    const [total, rows] = await Promise.all([
      this.prisma.talentReview.count({ where }),
      this.prisma.talentReview.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * 25,
        take: 25,
      }),
    ]);
    const names = await this.names(rows);
    return {
      total,
      page: q.page,
      pageSize: 25,
      items: rows.map((r) => ({
        ...this.reviewDto(r, names, null),
        moderationNote: r.moderationNote,
        flagged: !!r.flaggedAt,
      })),
    };
  }

  async moderate(
    user: AuthenticatedUser,
    id: string,
    status: 'PUBLISHED' | 'HIDDEN',
    reason: string,
  ) {
    await this.requireStaff(user, ['SUPPORT']);
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.talentReview.findUnique({ where: { id } });
      if (!r || r.status === 'SUBMITTED') throw notFound('Review not found.');
      await tx.talentReview.update({
        where: { id },
        data: { status, moderationNote: reason, flaggedAt: null },
      });
      await this.core.audit(tx, {
        entityType: 'REVIEW',
        entityId: id,
        action: 'MODERATED',
        fromStatus: r.status,
        toStatus: status,
        actorUserId: user.id,
        note: reason,
      });
      await this.core.notify(
        [r.authorUserId],
        'talent.review',
        `${id}:${status}:${Date.now()}`,
        'Review update',
        status === 'HIDDEN'
          ? 'Your review was hidden. You can appeal this decision.'
          : 'Your review is visible again.',
        '/talent/profile?tab=trust',
        { reviewId: id },
      );
    });
    return { ok: true };
  }

  // ---------- Appeals ----------
  async appeal(
    userId: string,
    b: {
      subjectType: 'REVIEW' | 'RESTRICTION' | 'VERIFICATION';
      subjectId: string;
      reason: string;
    },
  ) {
    const p = await this.prisma.talentProfessional.findUnique({
      where: { userId },
    });
    const memberOf = (
      await this.prisma.talentEmployerMember.findMany({ where: { userId } })
    ).map((m) => m.employerId);
    let ok = false;
    if (b.subjectType === 'REVIEW') {
      const r = await this.prisma.talentReview.findUnique({
        where: { id: b.subjectId },
      });
      // The author of a hidden review, or the side a published review is about.
      ok =
        !!r &&
        ((r.status === 'HIDDEN' && r.authorUserId === userId) ||
          (r.status === 'PUBLISHED' &&
            ((r.authorParty === 'EMPLOYER' && r.professionalId === p?.id) ||
              (r.authorParty === 'PROFESSIONAL' &&
                memberOf.includes(r.employerId)))));
    } else if (b.subjectType === 'RESTRICTION') {
      ok =
        (p?.id === b.subjectId && p.status === 'SUSPENDED') ||
        (memberOf.includes(b.subjectId) &&
          (await this.prisma.talentEmployer.count({
            where: {
              id: b.subjectId,
              status: { in: ['SUSPENDED', 'REJECTED'] },
            },
          })) > 0);
    } else {
      const v = await this.prisma.talentVerification.findUnique({
        where: { id: b.subjectId },
      });
      ok =
        !!v &&
        ['REJECTED', 'REVOKED'].includes(v.status) &&
        (v.professionalId === p?.id || memberOf.includes(v.employerId ?? ''));
    }
    if (!ok) throw notFound('There is nothing of yours to appeal here.');
    try {
      const a = await this.prisma.talentAppeal.create({
        data: { ...b, userId },
      });
      await this.core.audit(this.prisma, {
        entityType: 'APPEAL',
        entityId: a.id,
        action: 'OPENED',
        toStatus: 'OPEN',
        actorUserId: userId,
      });
      return { id: a.id };
    } catch (e) {
      if (isUnique(e))
        throw invalidState('Your appeal is already being looked at.');
      throw e;
    }
  }

  async myAppeals(userId: string) {
    return this.prisma.talentAppeal.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async appealQueue(
    user: AuthenticatedUser,
    q: { status?: string; page: number },
  ) {
    await this.requireStaff(user, ['SUPPORT', 'VERIFICATION_OFFICER']);
    const where = { status: q.status ?? 'OPEN' };
    const [total, items] = await Promise.all([
      this.prisma.talentAppeal.count({ where }),
      this.prisma.talentAppeal.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip: (q.page - 1) * 25,
        take: 25,
      }),
    ]);
    return { total, page: q.page, pageSize: 25, items };
  }

  /** Upholding an appeal undoes the decision it was about; either way the person is told why. */
  async decideAppeal(
    user: AuthenticatedUser,
    id: string,
    upheld: boolean,
    note: string,
  ) {
    const a = await this.prisma.talentAppeal.findUnique({ where: { id } });
    if (!a) throw notFound('Appeal not found.');
    await this.requireStaff(
      user,
      a.subjectType === 'VERIFICATION'
        ? ['VERIFICATION_OFFICER']
        : a.subjectType === 'REVIEW'
          ? ['SUPPORT']
          : [],
    );
    if (a.userId === user.id)
      throw forbidden('Someone else has to decide your appeal.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentAppeal.updateMany({
        where: { id, status: 'OPEN' },
        data: {
          status: upheld ? 'UPHELD' : 'REJECTED',
          decisionNote: note,
          decidedById: user.id,
          decidedAt: new Date(),
        },
      });
      if (!n.count) throw invalidState('This appeal is already decided.');
      if (upheld) {
        if (a.subjectType === 'REVIEW') {
          const r = await tx.talentReview.findUniqueOrThrow({
            where: { id: a.subjectId },
          });
          await tx.talentReview.update({
            where: { id: r.id },
            data: {
              status: r.status === 'HIDDEN' ? 'PUBLISHED' : 'HIDDEN',
              moderationNote: `Appeal: ${note}`,
            },
          });
        } else if (a.subjectType === 'VERIFICATION') {
          await tx.talentVerification.update({
            where: { id: a.subjectId },
            data: { status: 'REQUESTED', reason: `Appeal: ${note}` },
          });
        } else {
          await tx.talentProfessional.updateMany({
            where: { id: a.subjectId, status: 'SUSPENDED' },
            data: { status: 'ACTIVE', statusReason: null },
          });
          await tx.talentEmployer.updateMany({
            where: {
              id: a.subjectId,
              status: { in: ['SUSPENDED', 'REJECTED'] },
            },
            data: { status: 'PENDING', reviewNote: `Appeal upheld: ${note}` },
          });
        }
      }
      await this.core.audit(tx, {
        entityType: 'APPEAL',
        entityId: id,
        action: 'DECIDED',
        fromStatus: 'OPEN',
        toStatus: upheld ? 'UPHELD' : 'REJECTED',
        actorUserId: user.id,
        note,
      });
    });
    await this.core.notify(
      [a.userId],
      'talent.review',
      `appeal:${id}`,
      'Appeal decided',
      upheld
        ? `Your appeal was upheld: ${note}`
        : `Your appeal was not upheld: ${note}`,
      '/talent/profile?tab=trust',
      { appealId: id },
    );
    return { ok: true };
  }
}
