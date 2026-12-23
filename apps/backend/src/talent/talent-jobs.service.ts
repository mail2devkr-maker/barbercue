import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, TalentStage, type TalentVacancyStatus } from '@prisma/client';
import {
  distanceKm,
  screenTalentAd,
  TalentErrorCode,
  TALENT_EMPLOYER_STAGE_NEXT,
  TALENT_LIMITS,
  TALENT_OPEN_STAGES,
  TALENT_PROFESSIONS,
  TALENT_VACANCY_NEXT,
  TALENT_WITHDRAWABLE,
  type TalentAdFlag,
  type TalentApplicationDto,
  type TalentCandidateDto,
  type TalentEmployerVacancy,
  type TalentJobSearch,
  type TalentLandingDto,
  type TalentPage,
  type TalentVacancyCard,
  type TalentVacancyInput,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { TalentFeesService } from './talent-fees.service';
import { TalentProfessionalsService } from './talent-professionals.service';
import {
  fail,
  invalidState,
  isUnique,
  liveVacancy,
  notFound,
  PRO_INCLUDE,
  publicProfile,
  TalentCoreService,
  talentFlags,
  todayIst,
  VACANCY_INCLUDE,
  vacancyCard,
  vacancyDto,
  type VacancyRow,
} from './talent-core';

const PAGE = TALENT_LIMITS.pageSize;
const CANDIDATE_INCLUDE = {
  vacancy: { select: { title: true, employerId: true } },
  professional: { include: PRO_INCLUDE },
} as const satisfies Prisma.TalentApplicationInclude;

@Injectable()
export class TalentJobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
    private readonly pros: TalentProfessionalsService,
    private readonly fees: TalentFeesService,
  ) {}

  requireApproved(userId: string, employerId: string) {
    return this.core.requireApproved(userId, employerId);
  }

  // ---------- Public ----------
  async landing(): Promise<TalentLandingDto> {
    const flags = talentFlags();
    const live = liveVacancy();
    const none: never[] = [];
    if (!flags.jobSearch) {
      return {
        flags,
        recent: none,
        featured: none,
        urgent: none,
        professions: none,
        cities: none,
        openJobs: 0,
        featuredProfessionals: flags.publicProfiles
          ? await this.pros.featured()
          : none,
      };
    }
    const order = [{ postedAt: 'desc' as const }, { id: 'asc' as const }];
    const [recent, urgent, professions, cities, openJobs, featured, topJobs] =
      await Promise.all([
        this.prisma.talentVacancy.findMany({
          where: live,
          include: VACANCY_INCLUDE,
          orderBy: order,
          take: 6,
        }),
        this.prisma.talentVacancy.findMany({
          where: { ...live, urgent: true },
          include: VACANCY_INCLUDE,
          orderBy: order,
          take: 4,
        }),
        this.prisma.talentVacancy.groupBy({
          by: ['profession'],
          where: live,
          _count: { _all: true },
        }),
        this.prisma.talentVacancy.groupBy({
          by: ['city'],
          where: live,
          _count: { _all: true },
        }),
        this.prisma.talentVacancy.count({ where: live }),
        flags.publicProfiles ? this.pros.featured() : Promise.resolve(none),
        this.prisma.talentVacancy.findMany({
          where: { ...live, featuredUntil: { gt: new Date() } },
          include: VACANCY_INCLUDE,
          orderBy: order,
          take: 4,
        }),
      ]);
    const top = <T extends { count: number }>(rows: T[]) =>
      rows.sort((a, b) => b.count - a.count).slice(0, 8);
    return {
      flags,
      recent: recent.map((v) => vacancyCard(v)),
      featured: topJobs.map((v) => vacancyCard(v)),
      urgent: urgent.map((v) => vacancyCard(v)),
      featuredProfessionals: featured,
      professions: top(
        professions.map((p) => ({ slug: p.profession, count: p._count._all })),
      ),
      cities: top(cities.map((c) => ({ name: c.city, count: c._count._all }))),
      openJobs,
    };
  }

  async search(q: TalentJobSearch): Promise<TalentPage<TalentVacancyCard>> {
    const like = (s: string) => ({ contains: s, mode: 'insensitive' as const });
    const and: Prisma.TalentVacancyWhereInput[] = [liveVacancy()];
    if (q.q) {
      const words = q.q.toLowerCase();
      const slugs = TALENT_PROFESSIONS.filter(
        (p) => p[1].toLowerCase().includes(words) || p[2].includes(q.q!),
      ).map((p) => p[0] as string);
      and.push({
        OR: [
          { title: like(q.q) },
          { description: like(q.q) },
          { skills: { has: words } },
          { employer: { displayName: like(q.q) } },
          { profession: { in: slugs } },
        ],
      });
    }
    if (q.profession) and.push({ profession: q.profession });
    if (q.city) and.push({ city: like(q.city) });
    if (q.skill) and.push({ skills: { has: q.skill.toLowerCase() } });
    if (q.jobType) and.push({ jobType: q.jobType });
    // Monthly comparison only: a daily or hourly rate is not converted into a guess.
    if (q.minPaise)
      and.push({
        payPeriod: 'MONTH',
        OR: [
          { salaryMaxPaise: { gte: q.minPaise } },
          { salaryMinPaise: { gte: q.minPaise } },
        ],
      });
    if (q.maxExperienceMonths !== undefined)
      and.push({ experienceMinMonths: { lte: q.maxExperienceMonths } });
    if (q.accommodation === 'true') and.push({ accommodation: true });
    if (q.food === 'true') and.push({ food: true });
    if (q.immediate === 'true') and.push({ immediateJoining: true });
    if (q.relocation === 'true') and.push({ relocationOk: true });
    if (q.urgent === 'true') and.push({ urgent: true });
    if (q.hours) and.push({ workingHours: like(q.hours) });
    if (q.verified === 'true')
      and.push({
        employer: {
          OR: [
            { salon: { verification: { status: 'APPROVED' } } },
            {
              checks: {
                some: {
                  status: 'VERIFIED',
                  type: { in: ['OWNERSHIP', 'REGISTRATION'] },
                  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                },
              },
            },
          ],
        },
      });
    if (q.postedDays)
      and.push({
        postedAt: { gte: new Date(Date.now() - q.postedDays * 86_400_000) },
      });
    const here =
      q.lat !== undefined && q.lng !== undefined
        ? { lat: q.lat, lng: q.lng }
        : null;
    const km = q.km ?? 25;
    if (here) {
      const dLat = km / 111;
      const dLng =
        km / (111 * Math.max(0.1, Math.cos((here.lat * Math.PI) / 180)));
      and.push({
        lat: { gte: here.lat - dLat, lte: here.lat + dLat },
        lng: { gte: here.lng - dLng, lte: here.lng + dLng },
      });
    }
    const where = { AND: and };
    const orderBy = [{ postedAt: 'desc' as const }, { id: 'asc' as const }];
    if (here) {
      // The box narrows through the index; exact distance and order are computed on that small set.
      const rows = (
        await this.prisma.talentVacancy.findMany({
          where,
          include: VACANCY_INCLUDE,
          orderBy,
          take: 500,
        })
      )
        .map((v) => ({ v, d: distanceKm(here, { lat: v.lat!, lng: v.lng! }) }))
        .filter((x) => x.d <= km)
        .sort((a, b) => a.d - b.d);
      return {
        items: rows
          .slice((q.page - 1) * PAGE, q.page * PAGE)
          .map((x) => vacancyCard(x.v, x.d)),
        total: rows.length,
        page: q.page,
        pageSize: PAGE,
      };
    }
    const [total, rows] = await Promise.all([
      this.prisma.talentVacancy.count({ where }),
      this.prisma.talentVacancy.findMany({
        where,
        include: VACANCY_INCLUDE,
        orderBy,
        skip: (q.page - 1) * PAGE,
        take: PAGE,
      }),
    ]);
    return {
      items: rows.map((v) => vacancyCard(v)),
      total,
      page: q.page,
      pageSize: PAGE,
    };
  }

  async publicVacancy(id: string) {
    const v = await this.prisma.talentVacancy.findFirst({
      where: { AND: [{ id }, liveVacancy()] },
      include: VACANCY_INCLUDE,
    });
    if (!v) throw notFound('This job is no longer open.');
    return vacancyDto(v);
  }

  // ---------- Professional ----------
  async jobState(userId: string, vacancyId: string) {
    const p = await this.prisma.talentProfessional.findUnique({
      where: { userId },
    });
    if (!p || p.status !== 'ACTIVE')
      return { hasProfile: false, saved: false, application: null };
    const [saved, a] = await Promise.all([
      this.prisma.talentSavedJob.count({
        where: { professionalId: p.id, vacancyId },
      }),
      this.prisma.talentApplication.findUnique({
        where: {
          vacancyId_professionalId: { vacancyId, professionalId: p.id },
        },
      }),
    ]);
    return {
      hasProfile: true,
      saved: saved > 0,
      application: a ? { id: a.id, stage: a.stage } : null,
    };
  }

  async saveJob(userId: string, vacancyId: string, on: boolean) {
    const p = await this.pros.requireActive(userId);
    if (on) {
      await this.publicVacancy(vacancyId);
      await this.prisma.talentSavedJob.createMany({
        data: [{ professionalId: p.id, vacancyId }],
        skipDuplicates: true,
      });
    } else {
      await this.prisma.talentSavedJob.deleteMany({
        where: { professionalId: p.id, vacancyId },
      });
    }
    return { saved: on };
  }

  async savedJobs(userId: string) {
    const p = await this.pros.requireMine(userId);
    const rows = await this.prisma.talentSavedJob.findMany({
      where: { professionalId: p.id },
      include: { vacancy: { include: VACANCY_INCLUDE } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => vacancyCard(r.vacancy));
  }

  async apply(
    userId: string,
    vacancyId: string,
    input: {
      note?: string | null;
      sharePhone: boolean;
      confirmCurrentEmployer: boolean;
    },
  ) {
    const p = await this.pros.requireActive(userId);
    const v = await this.prisma.talentVacancy.findFirst({
      where: { AND: [{ id: vacancyId }, liveVacancy()] },
      include: VACANCY_INCLUDE,
    });
    if (!v) throw notFound('This job is no longer open.');
    const members = await this.core.memberIds(v.employerId);
    if (members.includes(userId))
      throw invalidState('You cannot apply to your own business.');
    if (p.blocks.some((b) => b.employerId === v.employerId))
      throw invalidState('You blocked this employer. Unblock it to apply.');
    const salons = await this.core.ownSalonIds(v.employerId);
    const works = await this.prisma.salonStaff.count({
      where: { userId, salonId: { in: salons }, accessRevokedAt: null },
    });
    if (works && !input.confirmCurrentEmployer) {
      throw fail(
        TalentErrorCode.CURRENT_EMPLOYER,
        'This job is at your current workplace. Confirm that they may see your application.',
        HttpStatus.CONFLICT,
      );
    }
    const open = await this.prisma.talentApplication.count({
      where: {
        professionalId: p.id,
        stage: { in: TALENT_OPEN_STAGES },
      },
    });
    if (open >= TALENT_LIMITS.openApplications)
      throw invalidState('You have too many open applications.');
    const data = { note: input.note || null, sharePhone: input.sharePhone };
    let again = false;
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        const a = await tx.talentApplication.create({
          data: { vacancyId, professionalId: p.id, ...data },
        });
        await this.core.audit(tx, {
          entityType: 'APPLICATION',
          entityId: a.id,
          action: 'APPLIED',
          toStatus: 'APPLIED',
          actorUserId: userId,
        });
        return a.id;
      });
    } catch (e) {
      if (!isUnique(e)) throw e;
      // One application per job. After withdrawing, the same one may be reopened, once at a time.
      id = await this.prisma.$transaction(async (tx) => {
        const changed = await tx.talentApplication.updateMany({
          where: { vacancyId, professionalId: p.id, stage: 'WITHDRAWN' },
          data: { ...data, stage: 'APPLIED', interviewRequestedAt: null },
        });
        if (!changed.count)
          throw fail(
            TalentErrorCode.DUPLICATE,
            'You have already applied to this job.',
            HttpStatus.CONFLICT,
          );
        const a = await tx.talentApplication.findUniqueOrThrow({
          where: {
            vacancyId_professionalId: { vacancyId, professionalId: p.id },
          },
        });
        await this.core.audit(tx, {
          entityType: 'APPLICATION',
          entityId: a.id,
          action: 'REAPPLIED',
          fromStatus: 'WITHDRAWN',
          toStatus: 'APPLIED',
          actorUserId: userId,
        });
        return a.id;
      });
      again = true;
    }
    await this.core.notify(
      members,
      'talent.application.received',
      again ? `${id}:${Date.now()}` : id,
      'New job application',
      `Someone applied for ${v.title}.`,
      this.employerLink(v),
      { applicationId: id, vacancyId },
    );
    return this.jobState(userId, vacancyId);
  }

  private employerLink(v: VacancyRow) {
    return v.employer.salonId
      ? `/dashboard/salons/${v.employer.salonId}/hire-staff?tab=applications`
      : `/talent/employers/${v.employerId}?tab=applications`;
  }

  async myApplications(userId: string): Promise<TalentApplicationDto[]> {
    const p = await this.pros.requireMine(userId);
    const rows = await this.prisma.talentApplication.findMany({
      where: { professionalId: p.id },
      include: { vacancy: { include: VACANCY_INCLUDE } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const events = await this.prisma.talentAuditEvent.findMany({
      where: {
        entityType: 'APPLICATION',
        entityId: { in: rows.map((r) => r.id) },
        toStatus: { not: null },
      },
      orderBy: { createdAt: 'asc' },
      // Deliberately no note or actor: employer remarks are never shown to the candidate.
      select: { entityId: true, toStatus: true, createdAt: true },
    });
    return rows.map((a) => ({
      id: a.id,
      stage: a.stage,
      note: a.note,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
      interviewRequestedAt: a.interviewRequestedAt?.toISOString() ?? null,
      vacancy: vacancyCard(a.vacancy),
      history: events
        .filter((e) => e.entityId === a.id)
        .map((e) => ({ stage: e.toStatus!, at: e.createdAt.toISOString() })),
    }));
  }

  private async myApplication(userId: string, id: string) {
    const a = await this.prisma.talentApplication.findFirst({
      where: { id, professional: { userId } },
      include: { vacancy: { include: VACANCY_INCLUDE } },
    });
    if (!a) throw notFound('Application not found.');
    return a;
  }

  async withdraw(userId: string, id: string) {
    const a = await this.myApplication(userId, id);
    await this.move(
      a.id,
      a.stage,
      'WITHDRAWN',
      TALENT_WITHDRAWABLE,
      userId,
      null,
    );
    return { ok: true };
  }

  async requestInterview(userId: string, id: string) {
    const a = await this.myApplication(userId, id);
    if (!['APPLIED', 'UNDER_REVIEW', 'SHORTLISTED'].includes(a.stage))
      throw invalidState('An interview cannot be requested now.');
    const done = await this.prisma.talentApplication.updateMany({
      where: { id, interviewRequestedAt: null },
      data: { interviewRequestedAt: new Date() },
    });
    if (done.count) {
      await this.core.notify(
        await this.core.memberIds(a.vacancy.employerId),
        'talent.application.received',
        `${id}:interview`,
        'Interview requested',
        `A candidate asked for an interview for ${a.vacancy.title}.`,
        this.employerLink(a.vacancy),
        { applicationId: id, vacancyId: a.vacancyId },
      );
    }
    return { ok: true };
  }

  /** Conditional update: two people acting at once cannot both win. */
  private async move(
    id: string,
    from: TalentStage,
    to: TalentStage,
    allowedFrom: TalentStage[],
    actorUserId: string,
    note: string | null,
  ) {
    if (!allowedFrom.includes(from))
      throw invalidState('This application can no longer be changed this way.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentApplication.updateMany({
        where: { id, stage: from },
        data: { stage: to },
      });
      if (!n.count)
        throw invalidState('This application changed. Refresh and try again.');
      if (to === 'WITHDRAWN' || to === 'REJECTED')
        await this.core.tidy(
          tx,
          [id],
          to === 'WITHDRAWN' ? 'DECLINED' : 'WITHDRAWN',
        );
      await this.core.audit(tx, {
        entityType: 'APPLICATION',
        entityId: id,
        action: 'STAGE_CHANGED',
        fromStatus: from,
        toStatus: to,
        actorUserId,
        note,
      });
    });
  }

  // ---------- Employer ----------
  private screen(input: TalentVacancyInput): TalentAdFlag[] {
    const flags = screenTalentAd(
      [
        input.title,
        input.description,
        input.responsibilities,
        input.commissionText,
        input.incentiveText,
        input.locality,
        input.workingHours,
        input.workingDays,
        input.weeklyLeave,
        ...input.skills,
      ]
        .filter(Boolean)
        .join('\n'),
      input.payPeriod === 'MONTH'
        ? { minPaise: input.salaryMinPaise, maxPaise: input.salaryMaxPaise }
        : undefined,
    );
    const blocked = flags.filter((f) => f.severity === 'BLOCK');
    if (blocked.length)
      throw fail(
        TalentErrorCode.AD_BLOCKED,
        `This advertisement cannot be posted. ${blocked.map((f) => f.label).join('. ')}.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { flags: blocked },
      );
    return flags;
  }

  private data(input: TalentVacancyInput) {
    return {
      ...input,
      skills: [...new Set(input.skills.map((s) => s.toLowerCase()))],
      joiningDate: input.joiningDate ? new Date(input.joiningDate) : null,
      applyBy: new Date(input.applyBy),
    };
  }

  async createVacancy(
    userId: string,
    employerId: string,
    input: TalentVacancyInput,
  ) {
    const { employer } = await this.core.requireEmployer(userId, employerId);
    if (['REJECTED', 'SUSPENDED'].includes(employer.status))
      throw invalidState('This employer cannot post jobs.');
    const flags = this.screen(input);
    const v = await this.prisma.$transaction(async (tx) => {
      const row = await tx.talentVacancy.create({
        data: {
          ...this.data(input),
          lat: input.lat ?? employer.lat,
          lng: input.lng ?? employer.lng,
          employerId,
          createdByUserId: userId,
          flags: flags as unknown as Prisma.InputJsonValue,
        },
      });
      await this.core.audit(tx, {
        entityType: 'VACANCY',
        entityId: row.id,
        action: 'CREATED',
        toStatus: 'DRAFT',
        actorUserId: userId,
      });
      return row;
    });
    return this.employerVacancy(userId, employerId, v.id);
  }

  private async own(userId: string, employerId: string, id: string) {
    await this.core.requireEmployer(userId, employerId);
    const v = await this.prisma.talentVacancy.findFirst({
      where: { id, employerId },
      include: VACANCY_INCLUDE,
    });
    if (!v) throw notFound('Vacancy not found.');
    return v;
  }

  async updateVacancy(
    userId: string,
    employerId: string,
    id: string,
    input: TalentVacancyInput,
  ) {
    const v = await this.own(userId, employerId, id);
    if (v.status === 'CLOSED')
      throw invalidState('Reopen or duplicate a closed job to change it.');
    const flags = this.screen(input);
    const next: TalentVacancyStatus =
      ['ACTIVE', 'PAUSED'].includes(v.status) && flags.length
        ? 'PENDING_REVIEW'
        : v.status;
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentVacancy.updateMany({
        where: { id, status: v.status },
        data: {
          ...this.data(input),
          status: next,
          flags: flags as unknown as Prisma.InputJsonValue,
        },
      });
      if (!n.count)
        throw invalidState('This job changed. Refresh and try again.');
      await this.core.audit(tx, {
        entityType: 'VACANCY',
        entityId: id,
        action: 'UPDATED',
        fromStatus: v.status,
        toStatus: next,
        actorUserId: userId,
      });
    });
    return this.employerVacancy(userId, employerId, id);
  }

  /** PUBLISH and REOPEN re-check employer approval, the deadline and the advertisement every time. */
  async vacancyAction(
    userId: string,
    employerId: string,
    id: string,
    action: 'PUBLISH' | 'PAUSE' | 'REOPEN' | 'CLOSE',
  ) {
    const v = await this.own(userId, employerId, id);
    let to: TalentVacancyStatus;
    let flags = v.flags as unknown as TalentAdFlag[];
    if (action === 'PUBLISH' || action === 'REOPEN') {
      if (!talentFlags().employerHiring)
        throw invalidState('New job posting is paused right now.');
      await this.core.requireApproved(userId, employerId);
      if (v.applyBy < todayIst())
        throw invalidState('Choose a later “apply by” date first.');
      // Posting limits apply only when FastQue has switched plans on.
      if (!v.postedAt) await this.fees.checkPosting(employerId, v.applyBy);
      flags = this.screen({
        ...v,
        skills: v.skills,
      } as unknown as TalentVacancyInput);
      const sentBack = v.status === 'REJECTED' || v.status === 'PENDING_REVIEW';
      to = flags.length || sentBack ? 'PENDING_REVIEW' : 'ACTIVE';
    } else to = action === 'PAUSE' ? 'PAUSED' : 'CLOSED';
    if (!TALENT_VACANCY_NEXT[v.status].includes(to))
      throw invalidState(
        `A ${v.status.toLowerCase().replace('_', ' ')} job cannot be changed this way.`,
      );
    const closedFor: { userId: string; id: string }[] = [];
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.talentVacancy.updateMany({
        where: { id, status: v.status },
        data: {
          status: to,
          flags: flags as unknown as Prisma.InputJsonValue,
          ...(to === 'ACTIVE' ? { postedAt: v.postedAt ?? new Date() } : {}),
        },
      });
      if (!n.count)
        throw invalidState('This job changed. Refresh and try again.');
      await this.core.audit(tx, {
        entityType: 'VACANCY',
        entityId: id,
        action,
        fromStatus: v.status,
        toStatus: to,
        actorUserId: userId,
      });
      if (to === 'CLOSED') {
        const open = await tx.talentApplication.findMany({
          where: {
            vacancyId: id,
            stage: { in: TALENT_OPEN_STAGES },
          },
          include: { professional: { select: { userId: true } } },
        });
        for (const a of open) {
          await tx.talentApplication.update({
            where: { id: a.id },
            data: { stage: 'POSITION_CLOSED' },
          });
          await this.core.audit(tx, {
            entityType: 'APPLICATION',
            entityId: a.id,
            action: 'POSITION_CLOSED',
            fromStatus: a.stage,
            toStatus: 'POSITION_CLOSED',
            actorUserId: userId,
          });
          closedFor.push({ userId: a.professional.userId, id: a.id });
        }
        await this.core.tidy(
          tx,
          open.map((a) => a.id),
          'WITHDRAWN',
        );
        await tx.talentInvitation.updateMany({
          where: { vacancyId: id, status: 'SENT' },
          data: { status: 'CANCELLED' },
        });
      }
    });
    for (const c of closedFor)
      await this.core.notify(
        [c.userId],
        'talent.application.updated',
        `${c.id}:POSITION_CLOSED`,
        'Job closed',
        `${v.title} is closed.`,
        '/talent/profile?tab=applications',
        { applicationId: c.id },
      );
    return this.employerVacancy(userId, employerId, id);
  }

  async duplicate(userId: string, employerId: string, id: string) {
    const v = await this.own(userId, employerId, id);
    const min = new Date(Date.now() + 30 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const {
      title,
      profession,
      jobType,
      city,
      locality,
      lat,
      lng,
      salaryMinPaise,
      salaryMaxPaise,
      payPeriod,
      commissionText,
      incentiveText,
      experienceMinMonths,
      skills,
      description,
      responsibilities,
      workingHours,
      workingDays,
      weeklyLeave,
      accommodation,
      food,
      transport,
      openings,
      immediateJoining,
      relocationOk,
    } = v;
    return this.createVacancy(userId, employerId, {
      title,
      profession,
      jobType,
      city,
      locality,
      lat,
      lng,
      salaryMinPaise,
      salaryMaxPaise,
      payPeriod,
      commissionText,
      incentiveText,
      experienceMinMonths,
      skills,
      description,
      responsibilities,
      workingHours,
      workingDays,
      weeklyLeave,
      accommodation,
      food,
      transport,
      openings,
      immediateJoining,
      relocationOk,
      urgent: false,
      applyBy: min,
    } as TalentVacancyInput);
  }

  private async counts(ids: string[]) {
    const rows = await this.prisma.talentApplication.groupBy({
      by: ['vacancyId', 'stage'],
      where: { vacancyId: { in: ids }, professional: { status: 'ACTIVE' } },
      _count: { _all: true },
    });
    return (id: string, ...stages: TalentStage[]) =>
      rows
        .filter(
          (r) =>
            r.vacancyId === id && (!stages.length || stages.includes(r.stage)),
        )
        .reduce((n, r) => n + r._count._all, 0);
  }

  async employerVacancies(
    userId: string,
    employerId: string,
  ): Promise<TalentEmployerVacancy[]> {
    await this.core.requireEmployer(userId, employerId);
    const rows = await this.prisma.talentVacancy.findMany({
      where: { employerId },
      include: VACANCY_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const count = await this.counts(rows.map((r) => r.id));
    return rows.map((v) => ({
      ...vacancyDto(v),
      applications: count(v.id),
      shortlisted: count(v.id, 'SHORTLISTED'),
      flags: v.flags as unknown as TalentAdFlag[],
      reviewNote: v.reviewNote,
    }));
  }

  async employerVacancy(userId: string, employerId: string, id: string) {
    const v = await this.own(userId, employerId, id);
    const count = await this.counts([id]);
    return {
      ...vacancyDto(v),
      applications: count(id),
      shortlisted: count(id, 'SHORTLISTED'),
      flags: v.flags as unknown as TalentAdFlag[],
      reviewNote: v.reviewNote,
    };
  }

  async overview(userId: string, employerId: string) {
    const list = await this.employerVacancies(userId, employerId);
    const by = (s: string) => list.filter((v) => v.status === s).length;
    return {
      active: by('ACTIVE'),
      drafts: by('DRAFT'),
      waitingReview: by('PENDING_REVIEW'),
      closed: by('CLOSED') + by('EXPIRED'),
      applications: list.reduce((n, v) => n + v.applications, 0),
      shortlisted: list.reduce((n, v) => n + v.shortlisted, 0),
    };
  }

  async candidates(
    userId: string,
    employerId: string,
    q: { vacancyId?: string; stage?: TalentStage; page: number },
  ): Promise<TalentPage<TalentCandidateDto>> {
    await this.core.requireEmployer(userId, employerId);
    const where: Prisma.TalentApplicationWhereInput = {
      vacancy: { employerId },
      ...(q.vacancyId ? { vacancyId: q.vacancyId } : {}),
      // A withdrawn candidate, or one who blocked this employer, disappears from the list.
      stage: q.stage ?? { not: 'WITHDRAWN' },
      professional: { status: 'ACTIVE', blocks: { none: { employerId } } },
    };
    if (q.stage === 'WITHDRAWN')
      return { items: [], total: 0, page: q.page, pageSize: PAGE };
    const [total, rows] = await Promise.all([
      this.prisma.talentApplication.count({ where }),
      this.prisma.talentApplication.findMany({
        where,
        include: CANDIDATE_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (q.page - 1) * PAGE,
        take: PAGE,
      }),
    ]);
    return {
      items: rows.map((a) => ({
        id: a.id,
        stage: a.stage,
        note: a.note,
        createdAt: a.createdAt.toISOString(),
        interviewRequestedAt: a.interviewRequestedAt?.toISOString() ?? null,
        vacancyId: a.vacancyId,
        vacancyTitle: a.vacancy.title,
        // Shown only because the candidate ticked the box on this application.
        phone: a.sharePhone ? a.professional.user.phone : null,
        professional: publicProfile(a.professional, 'talent/files'),
      })),
      total,
      page: q.page,
      pageSize: PAGE,
    };
  }

  async setStage(
    userId: string,
    employerId: string,
    id: string,
    to: TalentStage,
    reason: string | null,
  ) {
    await this.core.requireEmployer(userId, employerId);
    const a = await this.prisma.talentApplication.findFirst({
      where: {
        id,
        vacancy: { employerId },
        professional: { status: 'ACTIVE', blocks: { none: { employerId } } },
      },
      include: {
        vacancy: { select: { title: true } },
        professional: { select: { userId: true } },
      },
    });
    if (!a) throw notFound('Application not found.');
    const allowed = TALENT_EMPLOYER_STAGE_NEXT[a.stage] ?? [];
    await this.move(
      id,
      a.stage,
      to,
      allowed.includes(to) ? [a.stage] : [],
      userId,
      reason,
    );
    const label = {
      UNDER_REVIEW: 'is being reviewed',
      SHORTLISTED: 'was shortlisted',
      REJECTED: 'was not selected',
    }[to as string];
    await this.core.notify(
      [a.professional.userId],
      'talent.application.updated',
      `${id}:${to}`,
      'Application update',
      `Your application for ${a.vacancy.title} ${label ?? 'changed'}.`,
      '/talent/profile?tab=applications',
      { applicationId: id },
    );
    return { ok: true };
  }
}
