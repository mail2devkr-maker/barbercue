import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, TalentRequestStatus } from '@prisma/client';
import {
  Role,
  TalentErrorCode,
  TALENT_REQUEST_NEXT,
  type AuthenticatedUser,
  type TalentManagedDto,
  type TalentManagedRequestInput,
  type TalentManagedUpdate,
  type TalentProSearch,
  type TalentStaffRole,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { TalentJobsService } from './talent-jobs.service';
import { TalentProfessionalsService } from './talent-professionals.service';
import { PLACEMENT_REFS, placementDto } from './talent-hiring.service';
import {
  fail,
  forbidden,
  invalid,
  invalidState,
  isUnique,
  liveVacancy,
  notFound,
  TalentCoreService,
  talentFlags,
  todayIst,
} from './talent-core';

const INCLUDE = {
  employer: { select: { displayName: true, salonId: true } },
  vacancy: { select: { title: true } },
  placements: { select: { status: true } },
} as const satisfies Prisma.TalentManagedRequestInclude;
type Row = Prisma.TalentManagedRequestGetPayload<{ include: typeof INCLUDE }>;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Invitations, assisted ("managed") recruitment and the internal recruiter roles. */
@Injectable()
export class TalentManagedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
    private readonly jobs: TalentJobsService,
    private readonly pros: TalentProfessionalsService,
  ) {}

  // ---------- Invitations ----------
  private async invite(
    actorId: string,
    employerId: string,
    b: { professionalId: string; vacancyId: string; message?: string | null },
    requestId: string | null,
  ) {
    const vacancy = await this.prisma.talentVacancy.findFirst({
      where: { AND: [{ id: b.vacancyId, employerId }, liveVacancy()] },
    });
    if (!vacancy) throw notFound('Choose one of the live jobs.');
    const p = await this.prisma.talentProfessional.findFirst({
      where: {
        AND: [
          { id: b.professionalId },
          await this.pros.discoverable(employerId),
        ],
      },
    });
    if (!p) throw notFound('This professional cannot be invited.');
    const applied = await this.prisma.talentApplication.count({
      where: { vacancyId: vacancy.id, professionalId: p.id },
    });
    if (applied) throw invalidState('They already applied to this job.');
    const today = await this.prisma.talentInvitation.count({
      where: {
        vacancy: { employerId },
        createdAt: { gte: new Date(Date.now() - 86_400_000) },
      },
    });
    if (today >= 50)
      throw invalidState('You reached the daily limit of 50 invitations.');
    try {
      const i = await this.prisma.talentInvitation.create({
        data: {
          vacancyId: vacancy.id,
          professionalId: p.id,
          message: b.message || null,
          invitedById: actorId,
          requestId,
        },
      });
      await this.core.notify(
        [p.userId],
        'talent.invitation',
        i.id,
        'Invitation to apply',
        `You were invited to apply for ${vacancy.title}.`,
        '/talent/profile?tab=hiring',
        { invitationId: i.id },
      );
    } catch (e) {
      // Declining is final for that job: nobody is asked twice.
      if (isUnique(e))
        throw fail(
          TalentErrorCode.DUPLICATE,
          'They were already invited to this job.',
          HttpStatus.CONFLICT,
        );
      throw e;
    }
    return { ok: true };
  }

  async employerInvite(
    userId: string,
    employerId: string,
    b: { professionalId: string; vacancyId: string; message?: string | null },
  ) {
    await this.core.requireApproved(userId, employerId);
    return this.invite(userId, employerId, b, null);
  }

  async replyInvitation(
    userId: string,
    id: string,
    b: {
      accept: boolean;
      sharePhone: boolean;
      confirmCurrentEmployer: boolean;
    },
  ) {
    const i = await this.prisma.talentInvitation.findFirst({
      where: { id, professional: { userId, status: 'ACTIVE' } },
    });
    if (!i) throw notFound('Invitation not found.');
    if (i.status !== 'SENT')
      throw invalidState('You already answered this invitation.');
    if (b.accept) {
      // The normal application path, with every privacy check it makes.
      try {
        await this.jobs.apply(userId, i.vacancyId, {
          note: null,
          sharePhone: b.sharePhone,
          confirmCurrentEmployer: b.confirmCurrentEmployer,
        });
      } catch (e) {
        // Already applied on their own: the invitation simply counts as accepted.
        if ((e as { code?: string }).code !== TalentErrorCode.DUPLICATE)
          throw e;
      }
    }
    await this.prisma.talentInvitation.updateMany({
      where: { id, status: 'SENT' },
      data: { status: b.accept ? 'ACCEPTED' : 'DECLINED' },
    });
    return { ok: true };
  }

  // ---------- Assisted requests: employer ----------
  private async dto(row: Row, staff: boolean): Promise<TalentManagedDto> {
    const [history, recruiter] = await Promise.all([
      this.prisma.talentAuditEvent.findMany({
        where: { entityType: 'REQUEST', entityId: row.id },
        orderBy: { createdAt: 'asc' },
        take: 200,
      }),
      row.recruiterUserId
        ? this.prisma.user.findUnique({
            where: { id: row.recruiterUserId },
            select: { email: true, employeeProfile: true },
          })
        : null,
    ]);
    return {
      id: row.id,
      employerId: row.employerId,
      employerName: row.employer.displayName,
      profession: row.profession,
      requirement: row.requirement,
      count: row.count,
      city: row.city,
      salaryMinPaise: row.salaryMinPaise,
      salaryMaxPaise: row.salaryMaxPaise,
      joiningDate: day(row.joiningDate),
      vacancyId: row.vacancyId,
      vacancyTitle: row.vacancy?.title ?? null,
      status: row.status,
      recruiterUserId: staff ? row.recruiterUserId : null,
      recruiterName: recruiter
        ? (recruiter.employeeProfile?.fullName ??
          (staff ? recruiter.email : 'FastQue recruiter'))
        : null,
      feePaise: row.feePaise,
      replacementDays: row.replacementDays,
      replacementCost: row.replacementCost,
      followUpAt: staff ? (row.followUpAt?.toISOString() ?? null) : null,
      createdAt: row.createdAt.toISOString(),
      filled: row.placements.filter((p) => p.status === 'CONFIRMED').length,
      history: history.map((h) => ({
        action: h.action,
        from: h.fromStatus,
        to: h.toStatus,
        at: h.createdAt.toISOString(),
        // Working notes stay internal.
        note: staff ? h.note : null,
      })),
    };
  }

  async createRequest(
    userId: string,
    employerId: string,
    input: TalentManagedRequestInput,
  ) {
    await this.core.requireApproved(userId, employerId);
    if (input.vacancyId) {
      const v = await this.prisma.talentVacancy.count({
        where: { id: input.vacancyId, employerId },
      });
      if (!v) throw notFound('Vacancy not found.');
    }
    const open = await this.prisma.talentManagedRequest.count({
      where: { employerId, status: { notIn: ['FULFILLED', 'CANCELLED'] } },
    });
    if (open >= 10)
      throw invalidState('You already have 10 open assisted requests.');
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.talentManagedRequest.create({
        data: {
          ...input,
          joiningDate: input.joiningDate ? new Date(input.joiningDate) : null,
          employerId,
          createdByUserId: userId,
        },
        include: INCLUDE,
      });
      await this.core.audit(tx, {
        entityType: 'REQUEST',
        entityId: r.id,
        action: 'SUBMITTED',
        toStatus: 'SUBMITTED',
        actorUserId: userId,
      });
      return r;
    });
    return this.dto(row, false);
  }

  async employerRequests(userId: string, employerId: string) {
    await this.core.requireEmployer(userId, employerId);
    const rows = await this.prisma.talentManagedRequest.findMany({
      where: { employerId },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return Promise.all(rows.map((r) => this.dto(r, false)));
  }

  async employerCancel(
    userId: string,
    employerId: string,
    id: string,
    reason: string,
  ) {
    await this.core.requireEmployer(userId, employerId);
    const r = await this.prisma.talentManagedRequest.findFirst({
      where: { id, employerId },
    });
    if (!r) throw notFound('Request not found.');
    await this.move(id, r.status, 'CANCELLED', userId, reason, {});
    return this.employerRequests(userId, employerId);
  }

  /** Only for a confirmed placement made through assisted hiring, inside its agreed period. */
  async requestReplacement(
    userId: string,
    employerId: string,
    placementId: string,
    reason: string,
  ) {
    await this.core.requireEmployer(userId, employerId);
    const p = await this.prisma.talentPlacement.findFirst({
      where: { id: placementId, application: { vacancy: { employerId } } },
    });
    if (!p) throw notFound('Placement not found.');
    if (!p.requestId || !p.replacementUntil || p.replacementUntil < todayIst())
      throw invalidState('This placement has no open replacement period.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentPlacement.updateMany({
        where: { id: placementId, status: 'CONFIRMED' },
        data: { status: 'REPLACEMENT_REQUESTED', reason },
      });
      if (!n.count) throw invalidState('A replacement was already requested.');
      const r = await tx.talentManagedRequest.findUniqueOrThrow({
        where: { id: p.requestId! },
      });
      if (r.status === 'FULFILLED')
        await tx.talentManagedRequest.update({
          where: { id: r.id },
          data: { status: 'REPLACEMENT' },
        });
      await this.core.audit(tx, {
        entityType: 'REQUEST',
        entityId: r.id,
        action: 'REPLACEMENT_REQUESTED',
        fromStatus: r.status,
        toStatus: r.status === 'FULFILLED' ? 'REPLACEMENT' : r.status,
        actorUserId: userId,
        note: reason,
      });
    });
    return { ok: true };
  }

  private async move(
    id: string,
    from: TalentRequestStatus,
    to: TalentRequestStatus,
    actorUserId: string,
    note: string,
    data: Prisma.TalentManagedRequestUncheckedUpdateManyInput,
  ) {
    if (from !== to && !TALENT_REQUEST_NEXT[from].includes(to))
      throw invalidState('That step does not follow from the current status.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentManagedRequest.updateMany({
        where: { id, status: from },
        data: { ...data, status: to },
      });
      if (!n.count)
        throw invalidState('This request changed. Refresh and try again.');
      await this.core.audit(tx, {
        entityType: 'REQUEST',
        entityId: id,
        action: from === to ? 'UPDATED' : 'STATUS_CHANGED',
        fromStatus: from,
        toStatus: to,
        actorUserId,
        note,
      });
    });
  }

  // ---------- Assisted requests: FastQue staff ----------
  /** PLATFORM_ADMIN, or an internal admin who was given a Talent staff role (checked in the database). */
  async staff(user: AuthenticatedUser): Promise<{
    all: boolean;
    role: 'RECRUITMENT_ADMIN' | 'RECRUITER' | 'ADMIN';
  }> {
    if (user.roles.includes(Role.PLATFORM_ADMIN))
      return { all: true, role: 'ADMIN' };
    const row = await this.prisma.talentStaff.findUnique({
      where: { userId: user.id },
    });
    // Verification, support and finance roles are separate jobs: they do not open assisted hiring.
    if (!row || (row.role !== 'RECRUITMENT_ADMIN' && row.role !== 'RECRUITER'))
      throw forbidden('You need a Talent recruiter role.');
    return { all: row.role === 'RECRUITMENT_ADMIN', role: row.role };
  }

  private async staffRequest(user: AuthenticatedUser, id: string) {
    const s = await this.staff(user);
    const r = await this.prisma.talentManagedRequest.findFirst({
      where: { id, ...(s.all ? {} : { recruiterUserId: user.id }) },
      include: INCLUDE,
    });
    if (!r) throw notFound('Request not found.');
    return { s, r };
  }

  async staffList(
    user: AuthenticatedUser,
    q: { status?: string; page: number },
  ) {
    const s = await this.staff(user);
    const where: Prisma.TalentManagedRequestWhereInput = {
      ...(s.all ? {} : { recruiterUserId: user.id }),
      ...(q.status && q.status in TalentRequestStatus
        ? { status: q.status as TalentRequestStatus }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.talentManagedRequest.count({ where }),
      this.prisma.talentManagedRequest.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ createdAt: 'desc' }],
        skip: (q.page - 1) * 25,
        take: 25,
      }),
    ]);
    return {
      total,
      page: q.page,
      pageSize: 25,
      items: await Promise.all(rows.map((r) => this.dto(r, true))),
    };
  }

  async staffUpdate(
    user: AuthenticatedUser,
    id: string,
    b: TalentManagedUpdate,
  ) {
    const { s, r } = await this.staffRequest(user, id);
    const commercial =
      b.recruiterUserId !== undefined ||
      b.feePaise !== undefined ||
      b.replacementDays !== undefined ||
      b.replacementCost !== undefined;
    if (commercial && !s.all)
      throw forbidden(
        'Only a recruitment admin sets recruiter, fee and terms.',
      );
    if (b.feePaise && !talentFlags().monetization)
      throw invalidState('Fees are switched off, so assisted hiring is free.');
    if (b.recruiterUserId) {
      const ok = await this.prisma.talentStaff.count({
        where: { userId: b.recruiterUserId },
      });
      if (!ok) throw invalid('Give this person a recruiter role first.');
    }
    const filled = r.placements.filter((p) => p.status === 'CONFIRMED').length;
    if (
      (b.replacementDays !== undefined || b.replacementCost !== undefined) &&
      r.placements.length
    )
      throw invalidState('Terms are fixed once someone has been placed.');
    if (b.status === 'FULFILLED' && filled < r.count)
      throw invalidState(
        `Only ${filled} of ${r.count} placements are confirmed by both sides.`,
      );
    const to = b.status ?? r.status;
    await this.move(id, r.status, to, user.id, b.note, {
      ...(b.recruiterUserId !== undefined
        ? { recruiterUserId: b.recruiterUserId }
        : {}),
      ...(b.feePaise !== undefined ? { feePaise: b.feePaise } : {}),
      ...(b.replacementDays !== undefined
        ? { replacementDays: b.replacementDays }
        : {}),
      ...(b.replacementCost !== undefined
        ? { replacementCost: b.replacementCost }
        : {}),
      ...(b.followUpAt !== undefined
        ? { followUpAt: b.followUpAt ? new Date(b.followUpAt) : null }
        : {}),
    });
    if (to !== r.status || commercial)
      await this.core.notify(
        await this.core.memberIds(r.employerId),
        'talent.managed',
        `${id}:${Date.now()}`,
        'Assisted hiring update',
        `Your request is now: ${to.toLowerCase().replace('_', ' ')}.`,
        r.employer.salonId
          ? `/dashboard/salons/${r.employer.salonId}/hire-staff?tab=assisted`
          : `/talent/employers/${r.employerId}?tab=assisted`,
        { requestId: id },
      );
    return this.dto((await this.staffRequest(user, id)).r, true);
  }

  /** Same discovery rules as the employer: nobody becomes visible because a recruiter is looking. */
  async staffSearch(user: AuthenticatedUser, id: string, q: TalentProSearch) {
    const { r } = await this.staffRequest(user, id);
    return this.pros.search(await this.pros.discoverable(r.employerId), {
      ...q,
      profession: q.profession ?? r.profession,
    });
  }

  async staffInvite(
    user: AuthenticatedUser,
    id: string,
    b: { professionalId: string; vacancyId: string; message?: string | null },
  ) {
    const { r } = await this.staffRequest(user, id);
    if (r.vacancyId && r.vacancyId !== b.vacancyId)
      throw invalid('Use the job linked to this request.');
    if (['CANCELLED', 'FULFILLED', 'ON_HOLD', 'SUBMITTED'].includes(r.status))
      throw invalidState('Accept the request before inviting people.');
    return this.invite(user.id, r.employerId, b, r.id);
  }

  async staffPipeline(user: AuthenticatedUser, id: string) {
    const { r } = await this.staffRequest(user, id);
    const [invitations, vacancies, placements] = await Promise.all([
      this.prisma.talentInvitation.groupBy({
        by: ['status'],
        where: { requestId: id },
        _count: { _all: true },
      }),
      this.prisma.talentVacancy.findMany({
        where: { AND: [{ employerId: r.employerId }, liveVacancy()] },
        select: { id: true, title: true },
      }),
      this.prisma.talentPlacement.findMany({
        where: { requestId: id },
        include: PLACEMENT_REFS,
      }),
    ]);
    const stages = await this.prisma.talentApplication.groupBy({
      by: ['stage'],
      where: {
        vacancyId: r.vacancyId ?? { in: vacancies.map((v) => v.id) },
        professional: { invitations: { some: { requestId: id } } },
      },
      _count: { _all: true },
    });
    return {
      vacancies,
      invitations: Object.fromEntries(
        invitations.map((x) => [x.status, x._count._all]),
      ),
      stages: Object.fromEntries(stages.map((x) => [x.stage, x._count._all])),
      placements: placements.map(placementDto),
    };
  }

  async resolveReplacement(
    user: AuthenticatedUser,
    placementId: string,
    approve: boolean,
    note: string,
  ) {
    const s = await this.staff(user);
    if (!s.all) throw forbidden('Only a recruitment admin decides this.');
    const p = await this.prisma.talentPlacement.findUnique({
      where: { id: placementId },
    });
    if (!p?.requestId) throw notFound('Placement not found.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentPlacement.updateMany({
        where: { id: placementId, status: 'REPLACEMENT_REQUESTED' },
        data: { status: approve ? 'REPLACED' : 'CONFIRMED' },
      });
      if (!n.count) throw invalidState('No replacement is waiting.');
      await this.core.audit(tx, {
        entityType: 'REQUEST',
        entityId: p.requestId!,
        action: approve ? 'REPLACEMENT_APPROVED' : 'REPLACEMENT_DECLINED',
        actorUserId: user.id,
        note,
      });
    });
    return { ok: true };
  }

  // ---------- Recruiter roles (PLATFORM_ADMIN only, enforced on the route) ----------
  async staffMembers() {
    const rows = await this.prisma.talentStaff.findMany({
      include: { user: { select: { email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({
      userId: r.userId,
      email: r.user.email,
      role: r.role,
      createdAt: r.createdAt,
    }));
  }
  async grant(adminId: string, email: string, role: TalentStaffRole) {
    const u = await this.prisma.user.findFirst({
      where: {
        email: { equals: email, mode: 'insensitive' },
        status: 'ACTIVE',
        deletedAt: null,
        roles: {
          some: {
            role: {
              in: [
                'PLATFORM_ADMIN',
                'CO_FOUNDER',
                'HR_ADMIN',
                'SALES_ADMIN',
                'PLATFORM_VIEWER',
              ],
            },
          },
        },
      },
    });
    if (!u) throw notFound('No internal admin has this email.');
    await this.prisma.$transaction(async (tx) => {
      await tx.talentStaff.upsert({
        where: { userId: u.id },
        update: { role, grantedBy: adminId },
        create: { userId: u.id, role, grantedBy: adminId },
      });
      await this.core.audit(tx, {
        entityType: 'STAFF',
        entityId: u.id,
        action: 'GRANTED',
        toStatus: role,
        actorUserId: adminId,
      });
    });
    return this.staffMembers();
  }
  async revoke(adminId: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.talentStaff.deleteMany({ where: { userId } });
      await this.core.audit(tx, {
        entityType: 'STAFF',
        entityId: userId,
        action: 'REVOKED',
        actorUserId: adminId,
      });
    });
    return this.staffMembers();
  }

  // ---------- Admin lists ----------
  async adminPlacements(q: { status?: string; page: number }) {
    const where: Prisma.TalentPlacementWhereInput = q.status
      ? { status: q.status as never }
      : {};
    const [total, rows] = await Promise.all([
      this.prisma.talentPlacement.count({ where }),
      this.prisma.talentPlacement.findMany({
        where,
        include: PLACEMENT_REFS,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * 25,
        take: 25,
      }),
    ]);
    return {
      total,
      page: q.page,
      pageSize: 25,
      items: rows.map(placementDto),
    };
  }
  async adminInterviews(q: { status?: string; page: number }) {
    const where: Prisma.TalentInterviewWhereInput = q.status
      ? { status: q.status as never }
      : {};
    const [total, rows] = await Promise.all([
      this.prisma.talentInterview.count({ where }),
      this.prisma.talentInterview.findMany({
        where,
        // No employer notes, results or locations in the admin list.
        select: {
          id: true,
          startsAt: true,
          status: true,
          reply: true,
          reason: true,
          replyNote: true,
          attendedConfirmedAt: true,
          application: {
            select: {
              vacancy: {
                select: {
                  title: true,
                  employer: { select: { displayName: true } },
                },
              },
              professional: { select: { fullName: true } },
            },
          },
        },
        orderBy: { startsAt: 'desc' },
        skip: (q.page - 1) * 25,
        take: 25,
      }),
    ]);
    return { total, page: q.page, pageSize: 25, items: rows };
  }
}
