import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Prisma,
  TalentEmployerStatus,
  TalentProfileStatus,
  TalentReportStatus,
  TalentVacancyStatus,
} from '@prisma/client';
import {
  TalentErrorCode,
  TALENT_VACANCY_NEXT,
  type TalentAdFlag,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  fail,
  invalidState,
  isUnique,
  notFound,
  TalentCoreService,
  talentFlags,
  todayIst,
} from './talent-core';

interface ListQuery {
  status?: string;
  q?: string;
  page: number;
}
const PAGE = 25;
const pick = <T extends Record<string, string>>(
  e: T,
  v?: string,
): T[keyof T] | undefined =>
  v && Object.values(e).includes(v) ? (v as T[keyof T]) : undefined;
const like = (s: string) => ({ contains: s, mode: 'insensitive' as const });
const paged = (page: number) => ({ skip: (page - 1) * PAGE, take: PAGE });

@Injectable()
export class TalentAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
  ) {}

  requireMember(userId: string, employerId: string) {
    return this.core.requireEmployer(userId, employerId);
  }

  /** The same decision for up to 50 items, each checked and audited on its own. */
  async bulk(
    adminId: string,
    entity: string,
    ids: string[],
    status: string,
    note: string,
  ) {
    const results: { id: string; ok: boolean; error?: string }[] = [];
    for (const id of ids) {
      try {
        if (entity === 'employers')
          await this.reviewEmployer(
            adminId,
            id,
            status as TalentEmployerStatus,
            note,
          );
        else if (entity === 'vacancies')
          await this.reviewVacancy(
            adminId,
            id,
            status as TalentVacancyStatus,
            note,
          );
        else
          throw invalidState('Bulk decisions are for employers and vacancies.');
        results.push({ id, ok: true });
      } catch (e) {
        results.push({
          id,
          ok: false,
          error: e instanceof Error ? e.message : 'failed',
        });
      }
    }
    return { done: results.filter((r) => r.ok).length, results };
  }

  async overview() {
    const [
      professionals,
      employers,
      pendingEmployers,
      live,
      waiting,
      apps,
      reports,
    ] = await Promise.all([
      this.prisma.talentProfessional.count({ where: { status: 'ACTIVE' } }),
      this.prisma.talentEmployer.count({ where: { status: 'APPROVED' } }),
      this.prisma.talentEmployer.count({ where: { status: 'PENDING' } }),
      this.prisma.talentVacancy.count({
        where: { status: 'ACTIVE', applyBy: { gte: todayIst() } },
      }),
      this.prisma.talentVacancy.count({
        where: { status: 'PENDING_REVIEW' },
      }),
      this.prisma.talentApplication.count(),
      this.prisma.talentReport.count({ where: { status: 'OPEN' } }),
    ]);
    return {
      flags: talentFlags(),
      professionals,
      employers,
      pendingEmployers,
      liveVacancies: live,
      vacanciesWaiting: waiting,
      applications: apps,
      openReports: reports,
    };
  }

  async employers(q: ListQuery) {
    const where: Prisma.TalentEmployerWhereInput = {
      status: pick(TalentEmployerStatus, q.status),
      ...(q.q ? { displayName: like(q.q) } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.talentEmployer.count({ where }),
      this.prisma.talentEmployer.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...paged(q.page),
      }),
    ]);
    return { total, page: q.page, pageSize: PAGE, items };
  }

  async reviewEmployer(
    adminId: string,
    id: string,
    to: TalentEmployerStatus,
    note: string,
  ) {
    const e = await this.prisma.talentEmployer.findUnique({ where: { id } });
    if (!e) throw notFound('Employer not found.');
    if (to === 'PENDING' || to === e.status)
      throw invalidState('Choose a different decision.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentEmployer.updateMany({
        where: { id, status: e.status },
        data: {
          status: to,
          reviewNote: note,
          reviewedByUserId: adminId,
          reviewedAt: new Date(),
        },
      });
      if (!n.count) throw invalidState('This employer changed. Refresh first.');
      await this.core.audit(tx, {
        entityType: 'EMPLOYER',
        entityId: id,
        action: 'REVIEWED',
        fromStatus: e.status,
        toStatus: to,
        actorUserId: adminId,
        note,
      });
    });
    await this.core.notify(
      await this.core.memberIds(id),
      'talent.employer.reviewed',
      `${id}:${to}:${Date.now()}`,
      'Employer review',
      `${e.displayName}: ${to.toLowerCase()}.`,
      `/talent/employers/${id}`,
      { employerId: id },
    );
    return { ok: true };
  }

  async vacancies(q: ListQuery) {
    const where: Prisma.TalentVacancyWhereInput = {
      status: pick(TalentVacancyStatus, q.status),
      ...(q.q
        ? {
            OR: [
              { title: like(q.q) },
              { employer: { displayName: like(q.q) } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.talentVacancy.count({ where }),
      this.prisma.talentVacancy.findMany({
        where,
        include: { employer: { select: { displayName: true, status: true } } },
        orderBy: { createdAt: 'desc' },
        ...paged(q.page),
      }),
    ]);
    return {
      total,
      page: q.page,
      pageSize: PAGE,
      items: rows.map((v) => ({
        id: v.id,
        title: v.title,
        status: v.status,
        city: v.city,
        profession: v.profession,
        description: v.description,
        salaryMinPaise: v.salaryMinPaise,
        salaryMaxPaise: v.salaryMaxPaise,
        employer: v.employer,
        flags: v.flags as unknown as TalentAdFlag[],
        reviewNote: v.reviewNote,
        createdAt: v.createdAt,
      })),
    };
  }

  async reviewVacancy(
    adminId: string,
    id: string,
    to: TalentVacancyStatus,
    note: string,
  ) {
    const v = await this.prisma.talentVacancy.findUnique({
      where: { id },
      include: { employer: true },
    });
    if (!v) throw notFound('Vacancy not found.');
    // Admins approve what is waiting or take down what is live; they never reopen an employer's job.
    const ok =
      to === 'ACTIVE'
        ? v.status === 'PENDING_REVIEW'
        : TALENT_VACANCY_NEXT[v.status].includes(to);
    if (!ok)
      throw invalidState('That decision does not apply to this job now.');
    if (to === 'ACTIVE' && v.employer.status !== 'APPROVED')
      throw invalidState('Approve the employer first.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentVacancy.updateMany({
        where: { id, status: v.status },
        data: {
          status: to,
          reviewNote: note,
          ...(to === 'ACTIVE' ? { postedAt: v.postedAt ?? new Date() } : {}),
        },
      });
      if (!n.count) throw invalidState('This job changed. Refresh first.');
      await this.core.audit(tx, {
        entityType: 'VACANCY',
        entityId: id,
        action: 'REVIEWED',
        fromStatus: v.status,
        toStatus: to,
        actorUserId: adminId,
        note,
      });
    });
    await this.core.notify(
      await this.core.memberIds(v.employerId),
      'talent.vacancy.reviewed',
      `${id}:${to}:${Date.now()}`,
      'Job review',
      `${v.title}: ${to === 'ACTIVE' ? 'approved and live' : to.toLowerCase()}.`,
      v.employer.salonId
        ? `/dashboard/salons/${v.employer.salonId}/hire-staff?tab=vacancies`
        : `/talent/employers/${v.employerId}?tab=vacancies`,
      { vacancyId: id },
    );
    return { ok: true };
  }

  async professionals(q: ListQuery) {
    const where: Prisma.TalentProfessionalWhereInput = {
      status: pick(TalentProfileStatus, q.status) ?? { not: 'DELETED' },
      ...(q.q ? { OR: [{ fullName: like(q.q) }, { city: like(q.q) }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.talentProfessional.count({ where }),
      this.prisma.talentProfessional.findMany({
        where,
        // No date of birth, email, phone or documents in the list.
        select: {
          id: true,
          fullName: true,
          city: true,
          category: true,
          visibility: true,
          status: true,
          statusReason: true,
          createdAt: true,
          _count: { select: { applications: true } },
        },
        orderBy: { createdAt: 'desc' },
        ...paged(q.page),
      }),
    ]);
    return { total, page: q.page, pageSize: PAGE, items };
  }

  async reviewProfessional(
    adminId: string,
    id: string,
    to: 'ACTIVE' | 'SUSPENDED',
    note: string,
  ) {
    const p = await this.prisma.talentProfessional.findUnique({
      where: { id },
    });
    if (!p || p.status === 'DELETED') throw notFound('Professional not found.');
    if (p.status === to) throw invalidState('Nothing to change.');
    await this.prisma.$transaction(async (tx) => {
      await tx.talentProfessional.update({
        where: { id },
        data: { status: to, statusReason: to === 'SUSPENDED' ? note : null },
      });
      await this.core.audit(tx, {
        entityType: 'PROFESSIONAL',
        entityId: id,
        action: 'REVIEWED',
        fromStatus: p.status,
        toStatus: to,
        actorUserId: adminId,
        note,
      });
    });
    return { ok: true };
  }

  async report(
    userId: string,
    input: {
      targetType: 'VACANCY' | 'EMPLOYER' | 'PROFESSIONAL' | 'REVIEW';
      targetId: string;
      reason: string;
      details?: string | null;
    },
  ) {
    const where = { id: input.targetId };
    const exists =
      input.targetType === 'VACANCY'
        ? await this.prisma.talentVacancy.count({ where })
        : input.targetType === 'EMPLOYER'
          ? await this.prisma.talentEmployer.count({ where })
          : input.targetType === 'REVIEW'
            ? await this.prisma.talentReview.count({
                where: { ...where, status: 'PUBLISHED' },
              })
            : await this.prisma.talentProfessional.count({ where });
    if (!exists) throw notFound();
    // A reported review goes to the moderation queue; it stays visible until a person decides.
    if (input.targetType === 'REVIEW')
      await this.prisma.talentReview.update({
        where: { id: input.targetId },
        data: { flaggedAt: new Date() },
      });
    try {
      await this.prisma.talentReport.create({
        data: { ...input, reporterUserId: userId },
      });
    } catch (e) {
      if (isUnique(e))
        throw fail(
          TalentErrorCode.DUPLICATE,
          'You already reported this.',
          HttpStatus.CONFLICT,
        );
      throw e;
    }
    return { ok: true };
  }

  async reports(q: ListQuery) {
    const where: Prisma.TalentReportWhereInput = {
      status: pick(TalentReportStatus, q.status),
    };
    const [total, items] = await Promise.all([
      this.prisma.talentReport.count({ where }),
      this.prisma.talentReport.findMany({
        where,
        select: {
          id: true,
          targetType: true,
          targetId: true,
          reason: true,
          details: true,
          status: true,
          resolutionNote: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        ...paged(q.page),
      }),
    ]);
    return { total, page: q.page, pageSize: PAGE, items };
  }

  async resolveReport(
    adminId: string,
    id: string,
    status: 'ACTIONED' | 'DISMISSED',
    note: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentReport.updateMany({
        where: { id, status: 'OPEN' },
        data: {
          status,
          resolutionNote: note,
          resolvedById: adminId,
          resolvedAt: new Date(),
        },
      });
      if (!n.count) throw invalidState('This report is already resolved.');
      await this.core.audit(tx, {
        entityType: 'REPORT',
        entityId: id,
        action: 'RESOLVED',
        fromStatus: 'OPEN',
        toStatus: status,
        actorUserId: adminId,
        note,
      });
    });
    return { ok: true };
  }
}
