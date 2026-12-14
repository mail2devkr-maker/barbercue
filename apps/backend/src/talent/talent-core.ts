import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import {
  NotificationCategory,
  TalentErrorCode,
  talentFlagsFrom,
  type NotificationType,
  type TalentEmployerCard,
  type TalentFileDto,
  type TalentFlags,
  type TalentPublicProfile,
  type TalentVacancyCard,
  type TalentVacancyDto,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service';
import { PrismaService } from '../prisma/prisma.service';

export type Db = PrismaService | Prisma.TransactionClient;
export const CONSENT_VERSION = '2026-11';

/** Read per request, so a flag change needs no code path to be re-created. */
export const talentFlags = (): TalentFlags => talentFlagsFrom(process.env);

export const fail = (
  code: TalentErrorCode,
  message: string,
  status: HttpStatus,
  details?: Record<string, unknown>,
) => new AppException(code, message, status, details);
export const notFound = (what = 'Not found.') =>
  fail(TalentErrorCode.NOT_FOUND, what, HttpStatus.NOT_FOUND);
export const forbidden = (message = 'You do not have permission to do this.') =>
  fail(TalentErrorCode.FORBIDDEN, message, HttpStatus.FORBIDDEN);
export const invalidState = (message: string) =>
  fail(TalentErrorCode.INVALID_STATE, message, HttpStatus.CONFLICT);
export const invalid = (message: string, details?: Record<string, unknown>) =>
  fail(
    TalentErrorCode.VALIDATION,
    message,
    HttpStatus.UNPROCESSABLE_ENTITY,
    details,
  );

const FLAG_KEY = 'talent:flag';
/** Extra sub-flag a route needs. The master flag is always required by TalentGuard. */
export const TalentFeature = (flag: keyof TalentFlags) =>
  SetMetadata(FLAG_KEY, flag);

/**
 * 404 until FASTQUE_TALENT_ENABLED (and the route's sub-flag) is on. Admin routes do not use this
 * guard: turning Talent off must never stop admins from resolving what already exists.
 */
@Injectable()
export class TalentGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const flags = talentFlags();
    const feature = this.reflector.getAllAndOverride<
      keyof TalentFlags | undefined
    >(FLAG_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!flags.talent || (feature && !flags[feature])) {
      throw fail(
        TalentErrorCode.DISABLED,
        'This part of FastQue Talent is not available yet.',
        HttpStatus.NOT_FOUND,
      );
    }
    return true;
  }
}

export interface AuditInput {
  entityType:
    | 'PROFESSIONAL'
    | 'EMPLOYER'
    | 'VACANCY'
    | 'APPLICATION'
    | 'REPORT'
    | 'REQUEST'
    | 'STAFF'
    | 'SHIFT'
    | 'BOOKING'
    | 'CHECK'
    | 'REVIEW'
    | 'APPEAL'
    | 'FIELD'
    | 'INVOICE'
    | 'CONFIG';
  entityId: string;
  action: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  actorUserId?: string | null;
  note?: string | null;
}

@Injectable()
export class TalentCoreService {
  private readonly logger = new Logger(TalentCoreService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  /** Written on the same transaction as the change it records. Never holds PII. */
  async audit(db: Db, input: AuditInput): Promise<void> {
    await db.talentAuditEvent.create({ data: input });
  }

  /**
   * Ends whatever is still pending on these applications: scheduled interviews, open assessments,
   * unanswered offers and joinings that have not started.
   */
  async tidy(db: Db, ids: string[], offer: 'WITHDRAWN' | 'DECLINED') {
    const where = { applicationId: { in: ids } };
    await db.talentInterview.updateMany({
      where: { ...where, status: 'SCHEDULED' },
      data: { status: 'CANCELLED', reason: 'Application closed' },
    });
    await db.talentAssessment.updateMany({
      where: { ...where, status: 'OPEN' },
      data: { status: 'CANCELLED' },
    });
    await db.talentOffer.updateMany({
      where: { ...where, status: 'SENT' },
      data: { status: offer, respondedAt: new Date() },
    });
  }

  /** After commit only. A delivery problem never undoes the business change. */
  async notify(
    userIds: string[],
    type: NotificationType,
    key: string,
    title: string,
    body: string,
    deepLink: string,
    ids: Record<string, string>,
  ): Promise<void> {
    for (const userId of new Set(userIds)) {
      try {
        await this.delivery.deliverToUser({
          dedupeKey: `${type}:${key}:${userId}`,
          userId,
          type,
          inAppPayload: ids,
          deepLink,
          push: {
            title,
            body,
            data: { type, ...ids },
            category: NotificationCategory.BOOKING_UPDATES,
          },
        });
      } catch (e) {
        this.logger.warn(
          `Talent notification ${type} failed: ${e instanceof Error ? e.message : 'unknown'}`,
        );
      }
    }
  }

  /**
   * The employer this user may act for. Salon-linked employers follow the salon's CURRENT owner, so
   * selling a salon removes access at once. Strangers get the same 404 as a missing employer.
   */
  async requireEmployer(userId: string, employerId: string) {
    const m = await this.prisma.talentEmployerMember.findUnique({
      where: { employerId_userId: { employerId, userId } },
      include: { employer: { include: { salon: true } } },
    });
    if (
      !m ||
      (m.role === 'OWNER' &&
        m.employer.salon &&
        m.employer.salon.ownerUserId !== userId)
    ) {
      throw notFound('Employer not found.');
    }
    return { employer: m.employer, role: m.role };
  }

  async requireApproved(userId: string, employerId: string) {
    const { employer } = await this.requireEmployer(userId, employerId);
    if (
      employer.status !== 'APPROVED' ||
      (employer.salon && employer.salon.status !== 'ACTIVE')
    ) {
      throw fail(
        TalentErrorCode.EMPLOYER_NOT_APPROVED,
        'This employer has to be approved by FastQue before it can do this.',
        HttpStatus.CONFLICT,
      );
    }
    return employer;
  }

  /** Salons whose staff must stay invisible to this employer (its own and its owners' other salons). */
  async ownSalonIds(employerId: string): Promise<string[]> {
    const rows = await this.prisma.salon.findMany({
      where: {
        OR: [
          { talentEmployer: { id: employerId } },
          {
            owner: {
              talentEmployerMemberships: { some: { employerId } },
            },
          },
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async memberIds(employerId: string): Promise<string[]> {
    const e = await this.prisma.talentEmployer.findUnique({
      where: { id: employerId },
      include: { members: true, salon: { select: { ownerUserId: true } } },
    });
    return (e?.members ?? [])
      .filter(
        (m) =>
          m.role !== 'OWNER' || !e?.salon || e.salon.ownerUserId === m.userId,
      )
      .map((m) => m.userId);
  }
}

// ---------- Query fragments ----------
export const ACTIVE_USER = {
  status: 'ACTIVE',
  deletedAt: null,
} as const satisfies Prisma.UserWhereInput;

export const LIVE_EMPLOYER: Prisma.TalentEmployerWhereInput = {
  status: 'APPROVED',
  OR: [{ salonId: null }, { salon: { status: 'ACTIVE' } }],
};

export function todayIst(now = new Date()): Date {
  return new Date(
    new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10),
  );
}
export function liveVacancy(): Prisma.TalentVacancyWhereInput {
  return {
    status: 'ACTIVE',
    applyBy: { gte: todayIst() },
    employer: LIVE_EMPLOYER,
  };
}

const ACTIVE_CHECKS = {
  where: { status: 'VERIFIED' as const },
  select: { type: true, expiresAt: true },
};
export const EMPLOYER_INCLUDE = {
  salon: { select: { verification: { select: { status: true } } } },
  checks: ACTIVE_CHECKS,
} as const;
/** Checks that are verified and still in date, as type names. */
export function badgesOf(checks: { type: string; expiresAt: Date | null }[]) {
  const now = new Date();
  return [
    ...new Set(
      checks
        .filter((c) => !c.expiresAt || c.expiresAt > now)
        .map((c) => c.type),
    ),
  ].sort();
}
export const VACANCY_INCLUDE = {
  employer: { include: EMPLOYER_INCLUDE },
} as const;
export type VacancyRow = Prisma.TalentVacancyGetPayload<{
  include: typeof VACANCY_INCLUDE;
}>;
export const PRO_INCLUDE = {
  user: { select: { phone: true, phoneVerifiedAt: true } },
  skills: { orderBy: { name: 'asc' } },
  files: { orderBy: { createdAt: 'desc' } },
  history: { orderBy: { fromMonth: 'desc' } },
  checks: ACTIVE_CHECKS,
} as const satisfies Prisma.TalentProfessionalInclude;
export type ProRow = Prisma.TalentProfessionalGetPayload<{
  include: typeof PRO_INCLUDE;
}>;

// ---------- Mappers (the only place rows become responses) ----------
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function employerCard(e: VacancyRow['employer']): TalentEmployerCard {
  return {
    id: e.id,
    displayName: e.displayName,
    type: e.type,
    city: e.city,
    // Only a completed FastQue salon verification earns the badge; approval to post is not one.
    verified:
      e.salon?.verification?.status === 'APPROVED' ||
      badgesOf(e.checks).some((b) => b === 'OWNERSHIP' || b === 'REGISTRATION'),
    salonId: e.salonId,
    badges: badgesOf(e.checks),
  };
}

export function vacancyCard(
  v: VacancyRow,
  km: number | null = null,
): TalentVacancyCard {
  const expired = v.status === 'ACTIVE' && v.applyBy < todayIst();
  return {
    id: v.id,
    title: v.title,
    profession: v.profession,
    jobType: v.jobType as TalentVacancyCard['jobType'],
    city: v.city,
    locality: v.locality,
    salaryMinPaise: v.salaryMinPaise,
    salaryMaxPaise: v.salaryMaxPaise,
    payPeriod: v.payPeriod,
    commissionText: v.commissionText,
    accommodation: v.accommodation,
    food: v.food,
    immediateJoining: v.immediateJoining,
    urgent: v.urgent,
    experienceMinMonths: v.experienceMinMonths,
    openings: v.openings,
    postedAt: v.postedAt?.toISOString() ?? null,
    applyBy: day(v.applyBy)!,
    status: expired ? 'EXPIRED' : v.status,
    employer: employerCard(v.employer),
    distanceKm: km === null ? null : Math.round(km * 10) / 10,
    featured: !!v.featuredUntil && v.featuredUntil > new Date(),
  };
}

export function vacancyDto(v: VacancyRow): TalentVacancyDto {
  return {
    ...vacancyCard(v),
    incentiveText: v.incentiveText,
    skills: v.skills,
    description: v.description,
    responsibilities: v.responsibilities,
    workingHours: v.workingHours,
    workingDays: v.workingDays,
    weeklyLeave: v.weeklyLeave,
    transport: v.transport,
    joiningDate: day(v.joiningDate),
    relocationOk: v.relocationOk,
    lat: v.lat,
    lng: v.lng,
  };
}

export function fileDto(
  f: ProRow['files'][number],
  base: string,
): TalentFileDto {
  return {
    id: f.id,
    kind: f.kind,
    mimeType: f.mimeType,
    caption: f.caption,
    skill: f.skill,
    isPublic: f.isPublic,
    customerConsent: f.customerConsent,
    path: `${base}/${f.id}`,
  };
}

/** Whitelist mapping: a new column is private until someone adds it here on purpose. */
export function publicProfile(
  p: ProRow,
  fileBase = 'talent/public/files',
): TalentPublicProfile {
  const photo = p.files.find((f) => f.kind === 'PHOTO');
  return {
    id: p.id,
    slug: p.slug,
    fullName: p.fullName,
    city: p.city,
    category: p.category,
    specializations: p.specializations,
    experienceMonths: p.experienceMonths,
    languages: p.languages,
    availability: p.availability as TalentPublicProfile['availability'],
    bio: p.bio,
    phoneVerified: !!p.user.phoneVerifiedAt,
    badges: badgesOf(p.checks),
    skills: p.skills.map((s) => ({ name: s.name, verified: !!s.verifiedAt })),
    certificates: p.files
      .filter((f) => f.kind === 'CERTIFICATE' && f.caption)
      .map((f) => f.caption!),
    expectedSalaryPaise: p.showRates ? p.expectedSalaryPaise : null,
    hourlyRatePaise: p.showRates ? p.hourlyRatePaise : null,
    dailyRatePaise: p.showRates ? p.dailyRatePaise : null,
    history: p.showHistory
      ? p.history
          .filter((h) => h.isPublic)
          .map(({ professionalId, ...h }) => (void professionalId, h))
      : [],
    files: p.files
      .filter((f) => f.isPublic && !['CERTIFICATE', 'PHOTO'].includes(f.kind))
      .map((f) => fileDto(f, fileBase)),
    photoPath: photo ? `${fileBase}/${photo.id}` : null,
  };
}

export const isUnique = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
