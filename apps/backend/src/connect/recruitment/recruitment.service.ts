import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import {
  Prisma,
  type ConnectConversation,
  type ConnectJobPost,
  type ConnectProProfile,
} from '@prisma/client';
import {
  availabilityBadges,
  categoryForEmployment,
  CONNECT_INBOX_CATEGORY_LABEL,
  RECRUIT_EMPLOYMENT_LABEL,
  RECRUIT_PROFESSION_LABEL,
  RECRUIT_STARTERS,
  type ConnectRecruitmentCategory,
  type RecruitAvailability,
  type RecruitEmploymentType,
  type RecruitJobPostInput,
  type RecruitProfession,
  type RecruitProProfileInput,
  type RecruitSystemMessageType,
} from '@barbercue/shared';
import { DbDeadlineSchedulerService } from '../../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ConnectAccessService,
  type ConnectViewer,
} from '../connect-access.service';
import {
  ConnectConfigService,
  connectError,
  connectNotFound,
} from '../connect-config';
import { ConnectMessagesService } from '../connect-messages.service';
import { ConnectNotifyService } from '../connect-notify.service';
import { ConnectRecruitGuard, proOf } from './recruit-guard.service';

export type RecruitRole = 'OWNER' | 'MANAGER';
export const recruitKey = (salonId: string, proId: string) =>
  `${salonId}:${proId}`;

/** Category precedence: a conversation only moves "up" (an employee stays an employee). */
const CATEGORY_RANK: Record<ConnectRecruitmentCategory, number> = {
  RECRUITMENT: 0,
  FREELANCERS: 1,
  PART_TIME: 2,
  INSTANT_HIRING: 3,
  JOB_APPLICATIONS: 4,
  EMPLOYEES: 5,
  PARTNERS: 0,
  SUPPORT: 0,
};

const IST_DAY = (d = new Date()) => {
  const ist = new Date(d.getTime() + 330 * 60_000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 330 * 60_000);
};

function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const dLat = r(bLat - aLat);
  const dLng = r(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * Connect Recruitment core: professional profiles, public job posts, contact from a job,
 * connection requests, discovery, the recruitment conversation context and inbox organisation.
 * Every conversation operation goes through ConnectAccessService first.
 */
@Injectable()
export class ConnectRecruitmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ConnectAccessService,
    private readonly messages: ConnectMessagesService,
    private readonly notify: ConnectNotifyService,
    private readonly config: ConnectConfigService,
    private readonly guard: ConnectRecruitGuard,
    @Optional() private readonly deadlines?: DbDeadlineSchedulerService,
  ) {}

  // ---------- Gates ----------

  /** Owner or manager of the salon, or 404. */
  async salonRole(userId: string, salonId: string): Promise<RecruitRole> {
    const role = await this.access.salonRole(userId, salonId);
    if (role !== 'OWNER' && role !== 'MANAGER') throw connectNotFound();
    return role;
  }

  /** A recruitment conversation the caller may see, or 404. */
  async viewer(conversationId: string, userId: string): Promise<ConnectViewer> {
    const v = await this.access.load(conversationId, userId);
    if (v.conv.kind !== 'RECRUITMENT') throw connectNotFound();
    return v;
  }

  /** Owners and Connect managers of a salon (recruitment notification targets). */
  salonUserIds(salonId: string) {
    return this.access.tenantUserIds({
      salonId,
      homeProviderId: null,
      kind: 'RECRUITMENT',
    });
  }

  side(v: ConnectViewer): 'SALON' | 'PROFESSIONAL' {
    return v.side === 'SALON' ? 'SALON' : 'PROFESSIONAL';
  }

  signal() {
    this.deadlines?.signal('booking');
  }

  async audit(
    salonId: string | null,
    conversationId: string | null,
    actorUserId: string | null,
    action: string,
    meta?: Record<string, unknown>,
  ) {
    await this.prisma.connectAuditEvent.create({
      data: {
        salonId,
        conversationId,
        actorUserId,
        action,
        meta: meta as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async event(
    salonId: string | null,
    type: string,
    o: {
      conversationId?: string | null;
      actorUserId?: string | null;
      valuePaise?: number | null;
      seconds?: number | null;
      meta?: Record<string, unknown>;
    } = {},
  ) {
    await this.prisma.connectAnalyticsEvent.create({
      data: {
        salonId,
        type,
        conversationId: o.conversationId ?? null,
        actorUserId: o.actorUserId ?? null,
        valuePaise: o.valuePaise ?? null,
        seconds: o.seconds ?? null,
        meta: o.meta as Prisma.InputJsonValue | undefined,
      },
    });
  }

  /**
   * A labelled system message. Interactive cards (offers, interviews, agreements) are always
   * posted; informational messages respect the admin switch for their type.
   */
  async system(
    conv: Pick<ConnectConversation, 'id'>,
    body: string,
    card: {
      type:
        | 'JOB'
        | 'SHIFT_OFFER'
        | 'INTERVIEW'
        | 'AGREEMENT'
        | 'CONNECTION'
        | 'SYSTEM';
      id?: string | null;
      systemType?: RecruitSystemMessageType;
    },
    notify: 'CUSTOMER' | 'SALON' | 'BOTH' | 'NONE' = 'NONE',
  ) {
    if (card.type === 'SYSTEM' && card.systemType) {
      const cfg = await this.config.get();
      if (cfg.recruitment.systemMessages[card.systemType] === false)
        return null;
    }
    return this.messages.post(conv.id, {
      body,
      senderKind: 'SYSTEM',
      kind: 'RECRUITMENT_CARD',
      meta: {
        card: {
          type: card.type,
          id: card.id ?? null,
          systemType: card.systemType ?? null,
        },
      },
      notify,
    });
  }

  // ---------- Professional profile ----------

  async myProfile(userId: string) {
    const p = await this.prisma.connectProProfile.findUnique({
      where: { userId },
    });
    if (!p) return { profile: null };
    return { profile: await this.profileDto(p, 'SELF') };
  }

  async saveProfile(userId: string, input: RecruitProProfileInput) {
    const data = {
      displayName: input.displayName,
      profession: input.profession,
      headline: input.headline ?? null,
      skills: [...new Set(input.skills.map((s) => s.trim()))],
      experienceYears: input.experienceYears,
      city: input.city,
      locality: input.locality ?? null,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      expectedPayPaise: input.expectedPayPaise ?? null,
      expectedPayUnit: input.expectedPayUnit ?? null,
      openToFullTime: input.openToFullTime,
      openToPartTime: input.openToPartTime,
      discoverable: input.discoverable,
      sharePhoneWithConnections: input.sharePhoneWithConnections,
      portfolioUrl: input.portfolioUrl ?? null,
    };
    const p = await this.prisma.connectProProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    await this.audit(null, null, userId, 'REC_PROFILE_SAVED', {
      discoverable: p.discoverable,
      sharePhone: p.sharePhoneWithConnections,
    });
    return { profile: await this.profileDto(p, 'SELF') };
  }

  async setAvailability(
    userId: string,
    availability: RecruitAvailability,
    availableUntil?: string,
  ) {
    const p = await this.prisma.connectProProfile.findUnique({
      where: { userId },
    });
    if (!p) throw this.profileRequired();
    const saved = await this.prisma.connectProProfile.update({
      where: { userId },
      data: {
        availability,
        availabilitySetAt: new Date(),
        availableUntil: availableUntil ? new Date(availableUntil) : null,
      },
    });
    return { profile: await this.profileDto(saved, 'SELF') };
  }

  profileRequired() {
    return connectError(
      'RECRUIT_PROFILE_REQUIRED',
      'Add your name, profession and city first.',
      HttpStatus.CONFLICT,
    );
  }

  async nextShiftAt(proId: string): Promise<Date | null> {
    const a = await this.prisma.connectAgreement.findFirst({
      where: {
        professionalId: proId,
        status: 'CONFIRMED',
        startsAt: { gt: new Date() },
      },
      orderBy: { startsAt: 'asc' },
      select: { startsAt: true },
    });
    return a?.startsAt ?? null;
  }

  /**
   * A profile as one viewer may see it. SELF sees everything; a salon sees the recruiting
   * fields, and the phone number only with the professional's consent and a conversation.
   */
  async profileDto(
    p: ConnectProProfile,
    viewer: 'SELF' | 'SALON',
    o: {
      connected?: boolean;
      salonLat?: number | null;
      salonLng?: number | null;
    } = {},
  ) {
    const [user, completed, nextShift] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: p.userId },
        select: { phone: true, phoneVerifiedAt: true },
      }),
      this.prisma.connectAgreement.count({
        where: { professionalId: p.userId, status: 'COMPLETED' },
      }),
      this.nextShiftAt(p.userId),
    ]);
    const distanceKm =
      o.salonLat != null && o.salonLng != null && p.lat != null && p.lng != null
        ? Math.round(km(o.salonLat, o.salonLng, p.lat, p.lng) * 10) / 10
        : null;
    return {
      userId: p.userId,
      displayName: p.displayName,
      profession: p.profession,
      professionLabel:
        RECRUIT_PROFESSION_LABEL[p.profession as RecruitProfession] ??
        p.profession,
      headline: p.headline,
      skills: p.skills,
      experienceYears: p.experienceYears,
      city: p.city,
      locality: p.locality,
      expectedPayPaise: p.expectedPayPaise,
      expectedPayUnit: p.expectedPayUnit,
      openToFullTime: p.openToFullTime,
      openToPartTime: p.openToPartTime,
      portfolioUrl: p.portfolioUrl,
      phoneVerified: !!user?.phoneVerifiedAt,
      completedShifts: completed,
      badges: availabilityBadges(
        {
          availability: p.availability as RecruitAvailability,
          availabilitySetAt: p.availabilitySetAt,
          availableUntil: p.availableUntil,
          openToFullTime: p.openToFullTime,
        },
        nextShift,
      ),
      distanceKm,
      phone:
        viewer === 'SELF' || (o.connected && p.sharePhoneWithConnections)
          ? (user?.phone ?? null)
          : null,
      ...(viewer === 'SELF'
        ? {
            discoverable: p.discoverable,
            sharePhoneWithConnections: p.sharePhoneWithConnections,
            availability: p.availability,
            lat: p.lat,
            lng: p.lng,
          }
        : {}),
    };
  }

  // ---------- Job posts ----------

  async createJob(salonId: string, userId: string, input: RecruitJobPostInput) {
    await this.salonRole(userId, salonId);
    const job = await this.prisma.connectJobPost.create({
      data: {
        salonId,
        createdById: userId,
        ...input,
        skills: input.skills ?? [],
      },
    });
    await this.audit(salonId, null, userId, 'REC_JOB_CREATED', {
      jobPostId: job.id,
    });
    return this.jobDto(job, null);
  }

  async closeJob(salonId: string, userId: string, jobId: string) {
    await this.salonRole(userId, salonId);
    const job = await this.prisma.connectJobPost.findFirst({
      where: { id: jobId, salonId },
    });
    if (!job) throw connectNotFound();
    if (job.status === 'CLOSED') return this.jobDto(job, null);
    const closed = await this.prisma.connectJobPost.update({
      where: { id: jobId },
      data: { status: 'CLOSED', closedAt: new Date() },
    });
    await this.audit(salonId, null, userId, 'REC_JOB_CLOSED', {
      jobPostId: jobId,
    });
    // Tell everyone with an open application.
    const apps = await this.prisma.connectJobApplication.findMany({
      where: {
        jobPostId: jobId,
        status: { in: ['APPLIED', 'ACKNOWLEDGED', 'SHORTLISTED'] },
        conversationId: { not: null },
      },
      select: { id: true, conversationId: true },
    });
    for (const a of apps) {
      await this.prisma.connectJobApplication.update({
        where: { id: a.id },
        data: { status: 'CLOSED', decidedAt: new Date() },
      });
      await this.system(
        { id: a.conversationId! },
        `The job "${job.title}" has been closed by the salon.`,
        { type: 'SYSTEM', systemType: 'JOB_CLOSED', id: jobId },
        'CUSTOMER',
      );
    }
    return this.jobDto(closed, null);
  }

  async salonJobs(salonId: string, userId: string) {
    await this.salonRole(userId, salonId);
    const jobs = await this.prisma.connectJobPost.findMany({
      where: { salonId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const counts = await this.prisma.connectJobApplication.groupBy({
      by: ['jobPostId'],
      where: { salonId },
      _count: { _all: true },
    });
    return Promise.all(
      jobs.map(async (j) => ({
        ...(await this.jobDto(j, null)),
        applications:
          counts.find((c) => c.jobPostId === j.id)?._count._all ?? 0,
      })),
    );
  }

  /** Public view of a job: the post and the salon's public facts only. Never professional data. */
  async jobDto(j: ConnectJobPost, viewerId: string | null) {
    const salon = await this.prisma.salon.findUnique({
      where: { id: j.salonId },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        addressLine: true,
        localityText: true,
        city: { select: { name: true, slug: true, countryCode: true } },
        locality: { select: { name: true } },
        photos: { where: { type: 'COVER' }, take: 1, select: { url: true } },
      },
    });
    const rating = await this.prisma.review.aggregate({
      where: { salonId: j.salonId },
      _avg: { rating: true },
      _count: { _all: true },
    });
    const saved = viewerId
      ? !!(await this.prisma.connectSavedJob.findUnique({
          where: { userId_jobPostId: { userId: viewerId, jobPostId: j.id } },
        }))
      : false;
    return {
      id: j.id,
      title: j.title,
      profession: j.profession,
      professionLabel:
        RECRUIT_PROFESSION_LABEL[j.profession as RecruitProfession] ??
        j.profession,
      employmentType: j.employmentType,
      employmentLabel:
        RECRUIT_EMPLOYMENT_LABEL[j.employmentType as RecruitEmploymentType] ??
        j.employmentType,
      description: j.description,
      payMinPaise: j.payMinPaise,
      payMaxPaise: j.payMaxPaise,
      payUnit: j.payUnit,
      hours: j.hours,
      vacancies: j.vacancies,
      skills: j.skills,
      status: j.status,
      createdAt: j.createdAt.toISOString(),
      saved,
      salon: salon
        ? {
            id: salon.id,
            name: salon.name,
            verified: salon.status === 'ACTIVE',
            city: salon.city?.name ?? null,
            locality: salon.locality?.name ?? salon.localityText ?? null,
            address: salon.addressLine,
            logoUrl: salon.photos[0]?.url ?? null,
            rating: rating._count._all
              ? Math.round((rating._avg.rating ?? 0) * 10) / 10
              : null,
            reviewCount: rating._count._all,
            profilePath: salon.city
              ? `/${salon.city.countryCode.toLowerCase()}/${salon.city.slug}/${salon.slug}`
              : null,
          }
        : null,
    };
  }

  async publicJobs(
    q: {
      city?: string;
      profession?: string;
      employmentType?: string;
      q?: string;
      cursor?: string;
    },
    viewerId: string | null,
  ) {
    const where: Prisma.ConnectJobPostWhereInput = {
      status: 'OPEN',
      salon: { status: 'ACTIVE' },
    };
    if (q.profession) where.profession = q.profession;
    if (q.employmentType) where.employmentType = q.employmentType;
    if (q.city)
      where.salon = {
        status: 'ACTIVE',
        city: { name: { contains: q.city, mode: 'insensitive' } },
      };
    if (q.q)
      where.OR = [
        { title: { contains: q.q, mode: 'insensitive' } },
        { description: { contains: q.q, mode: 'insensitive' } },
        { salon: { name: { contains: q.q, mode: 'insensitive' } } },
      ];
    const rows = await this.prisma.connectJobPost.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 21,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, 20);
    return {
      jobs: await Promise.all(page.map((j) => this.jobDto(j, viewerId))),
      nextCursor: rows.length > 20 ? page[page.length - 1].id : null,
      starters: RECRUIT_STARTERS,
    };
  }

  async publicJob(id: string, viewerId: string | null) {
    const j = await this.prisma.connectJobPost.findFirst({
      where: { id, salon: { status: 'ACTIVE' } },
    });
    if (!j) throw connectNotFound();
    const dto = await this.jobDto(j, viewerId);
    let mine: { conversationId: string | null; applied: boolean } | null = null;
    if (viewerId) {
      const conv = await this.prisma.connectConversation.findUnique({
        where: { recruitmentKey: recruitKey(j.salonId, viewerId) },
        select: { id: true },
      });
      const app = await this.prisma.connectJobApplication.findUnique({
        where: {
          jobPostId_professionalId: { jobPostId: id, professionalId: viewerId },
        },
        select: { id: true },
      });
      mine = { conversationId: conv?.id ?? null, applied: !!app };
    }
    return { job: dto, mine, starters: RECRUIT_STARTERS };
  }

  async toggleSave(userId: string, jobPostId: string, save: boolean) {
    const j = await this.prisma.connectJobPost.findUnique({
      where: { id: jobPostId },
      select: { id: true },
    });
    if (!j) throw connectNotFound();
    if (save)
      await this.prisma.connectSavedJob.upsert({
        where: { userId_jobPostId: { userId, jobPostId } },
        create: { userId, jobPostId },
        update: {},
      });
    else
      await this.prisma.connectSavedJob.deleteMany({
        where: { userId, jobPostId },
      });
    return { saved: save };
  }

  async savedJobs(userId: string) {
    const rows = await this.prisma.connectSavedJob.findMany({
      where: { userId },
      include: { jobPost: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return Promise.all(rows.map((r) => this.jobDto(r.jobPost, userId)));
  }

  async follow(userId: string, salonId: string, on: boolean) {
    const s = await this.prisma.salon.findFirst({
      where: { id: salonId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!s) throw connectNotFound();
    if (on)
      await this.prisma.connectSalonFollow.upsert({
        where: { userId_salonId: { userId, salonId } },
        create: { userId, salonId },
        update: {},
      });
    else
      await this.prisma.connectSalonFollow.deleteMany({
        where: { userId, salonId },
      });
    return { following: on };
  }

  /** Hiring salons for professionals: salons with open posts, followed ones first. */
  async hiringSalons(userId: string, city?: string) {
    const follows = await this.prisma.connectSalonFollow.findMany({
      where: { userId },
      select: { salonId: true },
    });
    const followed = new Set(follows.map((f) => f.salonId));
    const groups = await this.prisma.connectJobPost.groupBy({
      by: ['salonId'],
      where: {
        status: 'OPEN',
        salon: {
          status: 'ACTIVE',
          ...(city
            ? { city: { name: { contains: city, mode: 'insensitive' } } }
            : {}),
        },
      },
      _count: { _all: true },
      orderBy: { salonId: 'asc' },
      take: 100,
    });
    const salons = await this.prisma.salon.findMany({
      where: { id: { in: groups.map((g) => g.salonId) } },
      select: {
        id: true,
        name: true,
        city: { select: { name: true } },
        locality: { select: { name: true } },
      },
    });
    return salons
      .map((s) => ({
        id: s.id,
        name: s.name,
        city: s.city?.name ?? null,
        locality: s.locality?.name ?? null,
        openJobs: groups.find((g) => g.salonId === s.id)?._count._all ?? 0,
        following: followed.has(s.id),
      }))
      .sort(
        (a, b) =>
          Number(b.following) - Number(a.following) || b.openJobs - a.openJobs,
      );
  }

  // ---------- Conversations ----------

  /**
   * The one recruitment conversation between a salon and a professional (created on first
   * contact). The category only moves up (see CATEGORY_RANK); the latest job becomes the context.
   */
  async ensureConversation(
    salonId: string,
    proId: string,
    o: {
      jobPostId?: string | null;
      category: ConnectRecruitmentCategory;
      opening: string;
    },
  ): Promise<{ conv: ConnectConversation; created: boolean }> {
    const key = recruitKey(salonId, proId);
    const existing = await this.prisma.connectConversation.findUnique({
      where: { recruitmentKey: key },
    });
    if (existing) {
      const cur = existing.category ?? 'RECRUITMENT';
      const data: Prisma.ConnectConversationUncheckedUpdateInput = {};
      if (CATEGORY_RANK[o.category] > CATEGORY_RANK[cur])
        data.category = o.category;
      if (o.jobPostId && o.jobPostId !== existing.jobPostId)
        data.jobPostId = o.jobPostId;
      const conv = Object.keys(data).length
        ? await this.prisma.connectConversation.update({
            where: { id: existing.id },
            data,
          })
        : existing;
      return { conv, created: false };
    }
    try {
      const conv = await this.prisma.$transaction(async (tx) => {
        const c = await tx.connectConversation.create({
          data: {
            kind: 'RECRUITMENT',
            salonId,
            customerId: proId,
            recruitmentKey: key,
            category: o.category,
            jobPostId: o.jobPostId ?? null,
            lastMessageSeq: 1,
            lastMessageAt: new Date(),
          },
        });
        await tx.connectParticipant.create({
          data: { conversationId: c.id, userId: proId, side: 'CUSTOMER' },
        });
        await tx.connectMessage.create({
          data: {
            conversationId: c.id,
            seq: 1,
            senderKind: 'SYSTEM',
            kind: 'SYSTEM',
            body: o.opening,
            meta: { event: 'opened', recruitment: true },
          },
        });
        await tx.connectAnalyticsEvent.create({
          data: {
            salonId,
            conversationId: c.id,
            type: 'REC_CONVERSATION_STARTED',
            meta: { category: o.category },
          },
        });
        return c;
      });
      return { conv, created: true };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const conv = await this.prisma.connectConversation.findUnique({
          where: { recruitmentKey: key },
        });
        if (conv) return { conv, created: false };
      }
      throw err;
    }
  }

  private async assertNotBlocked(
    salonId: string,
    proId: string,
    side: 'SALON' | 'PROFESSIONAL',
  ) {
    const b = await this.guard.isBlocked(salonId, proId);
    if (b.byPro || b.bySalon)
      throw connectError(
        'RECRUIT_BLOCKED',
        side === 'PROFESSIONAL'
          ? b.byPro
            ? 'You blocked this salon. Unblock it first.'
            : 'This salon is not accepting messages from you.'
          : 'This professional is not accepting requests from your salon.',
        HttpStatus.FORBIDDEN,
      );
  }

  /**
   * A professional acts on a public job: Connect with owner, Ask a question, Request interview or
   * Apply. Needs a signed-in user with a minimal profile. Messaging without applying is allowed.
   */
  async contactFromJob(
    userId: string,
    jobPostId: string,
    input: {
      intent: 'CONNECT' | 'ASK' | 'REQUEST_INTERVIEW' | 'APPLY';
      starterKey?: string;
      body?: string;
    },
  ) {
    const job = await this.prisma.connectJobPost.findFirst({
      where: { id: jobPostId, salon: { status: 'ACTIVE' } },
    });
    if (!job) throw connectNotFound();
    const profile = await this.prisma.connectProProfile.findUnique({
      where: { userId },
    });
    if (!profile) throw this.profileRequired();
    const ownerIds = await this.access.tenantUserIds({
      salonId: job.salonId,
      homeProviderId: null,
      kind: 'RECRUITMENT',
    });
    if (ownerIds.includes(userId))
      throw connectError(
        'RECRUIT_OWN_SALON',
        'This is your own salon’s job.',
        HttpStatus.CONFLICT,
      );
    await this.assertNotBlocked(job.salonId, userId, 'PROFESSIONAL');
    if (input.intent === 'APPLY' && job.status !== 'OPEN')
      throw connectError(
        'RECRUIT_JOB_CLOSED',
        'This job is no longer accepting applications.',
        HttpStatus.CONFLICT,
      );

    const key = recruitKey(job.salonId, userId);
    const exists = await this.prisma.connectConversation.findUnique({
      where: { recruitmentKey: key },
      select: { id: true },
    });
    if (!exists) {
      const cfg = await this.config.get();
      const today = await this.prisma.connectConversation.count({
        where: {
          kind: 'RECRUITMENT',
          customerId: userId,
          createdAt: { gte: IST_DAY() },
        },
      });
      if (today >= cfg.recruitment.newConversationsPerProPerDay)
        throw connectError(
          'RECRUIT_DAILY_LIMIT',
          'You have started many new conversations today. Try again tomorrow.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
    }
    const category: ConnectRecruitmentCategory =
      input.intent === 'APPLY'
        ? 'JOB_APPLICATIONS'
        : categoryForEmployment(job.employmentType as RecruitEmploymentType);
    const { conv, created } = await this.ensureConversation(
      job.salonId,
      userId,
      {
        jobPostId: job.id,
        category,
        opening: `${profile.displayName} started a conversation about "${job.title}".`,
      },
    );
    // Attach the job context once per job.
    const hasCard = await this.prisma.connectMessage.findFirst({
      where: {
        conversationId: conv.id,
        kind: 'RECRUITMENT_CARD',
        meta: { path: ['card', 'id'], equals: job.id },
      },
      select: { id: true },
    });
    if (!hasCard)
      await this.system(conv, `About the job: ${job.title}`, {
        type: 'JOB',
        id: job.id,
      });

    let applicationId: string | null = null;
    if (input.intent === 'APPLY') {
      const app = await this.prisma.connectJobApplication.upsert({
        where: {
          jobPostId_professionalId: {
            jobPostId: job.id,
            professionalId: userId,
          },
        },
        create: {
          jobPostId: job.id,
          professionalId: userId,
          salonId: job.salonId,
          conversationId: conv.id,
          note: input.body?.slice(0, 600) ?? null,
        },
        update: {},
      });
      applicationId = app.id;
      if (app.createdAt.getTime() > Date.now() - 5000) {
        await this.system(
          conv,
          `${profile.displayName} applied for "${job.title}".`,
          { type: 'SYSTEM', systemType: 'APPLICATION_RECEIVED', id: app.id },
          'SALON',
        );
        await this.system(
          conv,
          'Your application was sent. The salon will reply here.',
          {
            type: 'SYSTEM',
            systemType: 'APPLICATION_ACKNOWLEDGED',
            id: app.id,
          },
        );
        await this.event(job.salonId, 'REC_APPLICATION', {
          conversationId: conv.id,
          actorUserId: userId,
          meta: { jobPostId: job.id },
        });
      }
    }
    const starter = input.starterKey
      ? RECRUIT_STARTERS.find((s) => s.key === input.starterKey)
      : undefined;
    const body =
      input.body?.trim() ||
      starter?.text ||
      (input.intent === 'REQUEST_INTERVIEW'
        ? `I would like to request an interview for "${job.title}".`
        : '');
    if (body && input.intent !== 'APPLY') {
      const v = await this.access.load(conv.id, userId);
      await this.messages.send(v, {
        clientMessageId: `rec${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
        body,
      });
    }
    if (created)
      await this.event(job.salonId, 'REC_PRO_INITIATED', {
        conversationId: conv.id,
        actorUserId: userId,
        meta: { intent: input.intent },
      });
    return { conversationId: conv.id, applicationId };
  }

  // ---------- Applications (salon side) ----------

  async applications(salonId: string, userId: string, jobPostId?: string) {
    await this.salonRole(userId, salonId);
    const rows = await this.prisma.connectJobApplication.findMany({
      where: { salonId, ...(jobPostId ? { jobPostId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { jobPost: { select: { title: true } } },
    });
    const profiles = await this.prisma.connectProProfile.findMany({
      where: { userId: { in: rows.map((r) => r.professionalId) } },
    });
    return Promise.all(
      rows.map(async (r) => {
        const p = profiles.find((x) => x.userId === r.professionalId);
        return {
          id: r.id,
          jobPostId: r.jobPostId,
          jobTitle: r.jobPost.title,
          status: r.status,
          note: r.note,
          conversationId: r.conversationId,
          createdAt: r.createdAt.toISOString(),
          professional: p
            ? await this.profileDto(p, 'SALON', { connected: true })
            : null,
        };
      }),
    );
  }

  async setApplicationStatus(
    salonId: string,
    userId: string,
    appId: string,
    status: 'SHORTLISTED' | 'REJECTED' | 'ACKNOWLEDGED',
  ) {
    await this.salonRole(userId, salonId);
    const app = await this.prisma.connectJobApplication.findFirst({
      where: { id: appId, salonId },
    });
    if (!app) throw connectNotFound();
    if (['HIRED', 'WITHDRAWN', 'CLOSED'].includes(app.status))
      throw connectError(
        'RECRUIT_APPLICATION_CLOSED',
        'This application is closed.',
        HttpStatus.CONFLICT,
      );
    await this.prisma.connectJobApplication.update({
      where: { id: appId },
      data: { status, decidedAt: new Date() },
    });
    await this.audit(
      salonId,
      app.conversationId,
      userId,
      'REC_APPLICATION_STATUS',
      { appId, status },
    );
    if (app.conversationId && status === 'SHORTLISTED')
      await this.system(
        { id: app.conversationId },
        'You have been shortlisted.',
        { type: 'SYSTEM', systemType: 'SHORTLISTED', id: appId },
        'CUSTOMER',
      );
    if (app.conversationId && status === 'REJECTED')
      await this.system(
        { id: app.conversationId },
        'The salon has decided not to go ahead with this application.',
        { type: 'SYSTEM', systemType: 'OFFER_DECLINED', id: appId },
        'CUSTOMER',
      );
    return { ok: true };
  }

  // ---------- Discovery (salon side) ----------

  async discover(
    salonId: string,
    userId: string,
    q: {
      profession?: string;
      skill?: string;
      minExperience?: number;
      city?: string;
      locality?: string;
      maxDistanceKm?: number;
      availability?: 'NOW' | 'TODAY' | 'WEEKEND' | 'PART_TIME' | 'FULL_TIME';
      maxPayPaise?: number;
      minCompletedShifts?: number;
      verifiedOnly?: boolean;
    },
  ) {
    await this.salonRole(userId, salonId);
    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: { lat: true, lng: true, city: { select: { name: true } } },
    });
    const blocked = await this.prisma.connectRecruitBlock.findMany({
      where: { salonId },
      select: { professionalId: true },
    });
    const ownerIds = await this.access.tenantUserIds({
      salonId,
      homeProviderId: null,
      kind: 'RECRUITMENT',
    });
    const where: Prisma.ConnectProProfileWhereInput = {
      discoverable: true,
      userId: { notIn: [...blocked.map((b) => b.professionalId), ...ownerIds] },
      user: { status: 'ACTIVE' },
    };
    if (q.profession) where.profession = q.profession;
    if (q.skill) where.skills = { has: q.skill };
    if (q.minExperience) where.experienceYears = { gte: q.minExperience };
    const city = q.city ?? (q.maxDistanceKm ? undefined : salon?.city?.name);
    if (city) where.city = { contains: city, mode: 'insensitive' };
    if (q.locality)
      where.locality = { contains: q.locality, mode: 'insensitive' };
    if (q.maxPayPaise)
      where.OR = [
        { expectedPayPaise: null },
        { expectedPayPaise: { lte: q.maxPayPaise } },
      ];
    if (q.availability === 'PART_TIME') where.openToPartTime = true;
    if (q.availability === 'FULL_TIME') where.openToFullTime = true;
    if (q.verifiedOnly)
      where.user = { status: 'ACTIVE', phoneVerifiedAt: { not: null } };
    const rows = await this.prisma.connectProProfile.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
    const out: Record<string, unknown>[] = [];
    for (const p of rows) {
      const dto = await this.profileDto(p, 'SALON', {
        salonLat: salon?.lat,
        salonLng: salon?.lng,
      });
      if (
        q.maxDistanceKm &&
        (dto.distanceKm == null || dto.distanceKm > q.maxDistanceKm)
      )
        continue;
      if (q.minCompletedShifts && dto.completedShifts < q.minCompletedShifts)
        continue;
      const k = dto.badges[0]?.kind;
      if (q.availability === 'NOW' && k !== 'AVAILABLE_NOW') continue;
      if (q.availability === 'TODAY' && k !== 'AVAILABLE_NOW' && k !== 'TODAY')
        continue;
      if (q.availability === 'WEEKEND' && k === 'UNAVAILABLE') continue;
      const conv = await this.prisma.connectConversation.findUnique({
        where: { recruitmentKey: recruitKey(salonId, p.userId) },
        select: { id: true },
      });
      const pending = await this.prisma.connectConnectionRequest.findFirst({
        where: {
          salonId,
          professionalId: p.userId,
          status: { in: ['PENDING', 'IGNORED'] },
        },
        select: { id: true },
      });
      out.push({
        ...dto,
        phone: null,
        conversationId: conv?.id ?? null,
        requestPending: !!pending,
      });
      if (out.length >= 50) break;
    }
    return { professionals: out };
  }

  async viewProfile(salonId: string, userId: string, proId: string) {
    await this.salonRole(userId, salonId);
    const p = await this.prisma.connectProProfile.findUnique({
      where: { userId: proId },
    });
    const conv = await this.prisma.connectConversation.findUnique({
      where: { recruitmentKey: recruitKey(salonId, proId) },
      select: { id: true },
    });
    const applied = await this.prisma.connectJobApplication.findFirst({
      where: { salonId, professionalId: proId },
      select: { id: true },
    });
    // Visible only if discoverable, or already in contact with this salon.
    if (!p || (!p.discoverable && !conv && !applied)) throw connectNotFound();
    const b = await this.guard.isBlocked(salonId, proId);
    if (b.byPro) throw connectNotFound();
    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: { lat: true, lng: true },
    });
    await this.event(salonId, 'REC_PROFILE_VIEW', {
      actorUserId: userId,
      meta: { professionalId: proId },
    });
    return {
      profile: await this.profileDto(p, 'SALON', {
        connected: !!conv,
        salonLat: salon?.lat,
        salonLng: salon?.lng,
      }),
      conversationId: conv?.id ?? null,
    };
  }

  // ---------- Owner reaches out ----------

  /**
   * Owner → professional. An existing conversation, or an active application (when the salon
   * permissions allow), opens the conversation directly; anything else is a connection request
   * the professional can accept, decline, ignore or block.
   */
  async reachOut(
    salonId: string,
    userId: string,
    input: {
      professionalId: string;
      message?: string;
      jobPostId?: string;
      purpose: 'CONNECT' | 'INVITE_TO_APPLY' | 'OFFER_SHIFT';
    },
  ) {
    await this.salonRole(userId, salonId);
    const proId = input.professionalId;
    const p = await this.prisma.connectProProfile.findUnique({
      where: { userId: proId },
    });
    if (!p) throw connectNotFound();
    await this.assertNotBlocked(salonId, proId, 'SALON');
    if (input.jobPostId) {
      const j = await this.prisma.connectJobPost.findFirst({
        where: { id: input.jobPostId, salonId },
      });
      if (!j) throw connectNotFound();
    }
    const conv = await this.prisma.connectConversation.findUnique({
      where: { recruitmentKey: recruitKey(salonId, proId) },
    });
    const cfg = await this.config.get();
    const activeApp = await this.prisma.connectJobApplication.findFirst({
      where: {
        salonId,
        professionalId: proId,
        status: {
          in: [
            'APPLIED',
            'ACKNOWLEDGED',
            'SHORTLISTED',
            'INTERVIEW',
            'OFFERED',
          ],
        },
      },
    });
    if (conv || (activeApp && cfg.recruitment.applicantsCanBeMessaged)) {
      const c =
        conv ??
        (
          await this.ensureConversation(salonId, proId, {
            jobPostId: activeApp!.jobPostId,
            category: 'JOB_APPLICATIONS',
            opening: 'The salon opened a conversation about your application.',
          })
        ).conv;
      if (input.message) {
        const v = await this.access.load(c.id, userId);
        await this.messages.send(v, {
          clientMessageId: `rec${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
          body: input.message,
        });
      }
      return {
        mode: 'CONVERSATION' as const,
        conversationId: c.id,
        requestId: null,
      };
    }
    if (!p.discoverable) throw connectNotFound();
    const since = IST_DAY();
    const sentToday = await this.prisma.connectConnectionRequest.count({
      where: { salonId, createdAt: { gte: since } },
    });
    if (sentToday >= cfg.recruitment.connectionRequestsPerSalonPerDay)
      throw connectError(
        'RECRUIT_REQUEST_LIMIT',
        `Your salon can send ${cfg.recruitment.connectionRequestsPerSalonPerDay} connection requests a day. Try again tomorrow.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const declined = await this.prisma.connectConnectionRequest.findFirst({
      where: {
        salonId,
        professionalId: proId,
        status: 'DECLINED',
        decidedAt: {
          gte: new Date(
            Date.now() - cfg.recruitment.declineCooldownDays * 86_400_000,
          ),
        },
      },
    });
    if (declined)
      throw connectError(
        'RECRUIT_RECENTLY_DECLINED',
        'This professional declined a recent request from your salon.',
        HttpStatus.CONFLICT,
      );
    try {
      const r = await this.prisma.connectConnectionRequest.create({
        data: {
          salonId,
          professionalId: proId,
          requestedById: userId,
          purpose: input.purpose,
          message: input.message ?? null,
          jobPostId: input.jobPostId ?? null,
        },
      });
      await this.event(salonId, 'REC_CONNECTION_REQUESTED', {
        actorUserId: userId,
        meta: { requestId: r.id, purpose: input.purpose },
      });
      await this.audit(salonId, null, userId, 'REC_CONNECTION_REQUESTED', {
        requestId: r.id,
        professionalId: proId,
      });
      const salon = await this.prisma.salon.findUnique({
        where: { id: salonId },
        select: { name: true },
      });
      this.notify.pulse([proId], 'connect.recruitment', {
        type: 'connection_request',
        requestId: r.id,
      });
      await this.notifyPro(
        proId,
        `recreq:${r.id}`,
        salon?.name ?? 'A salon',
        'wants to connect with you about work on FastQue.',
      );
      return {
        mode: 'REQUEST' as const,
        conversationId: null,
        requestId: r.id,
      };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      )
        throw connectError(
          'RECRUIT_REQUEST_PENDING',
          'You already have a pending request with this professional.',
          HttpStatus.CONFLICT,
        );
      throw err;
    }
  }

  private async notifyPro(
    proId: string,
    key: string,
    title: string,
    body: string,
  ) {
    await this.notify.toUser({
      dedupeKey: key,
      userId: proId,
      title,
      body,
      deepLink: '/account/recruitment?tab=requests',
    });
  }

  async myRequests(userId: string) {
    const rows = await this.prisma.connectConnectionRequest.findMany({
      where: { professionalId: userId, status: { in: ['PENDING', 'IGNORED'] } },
      orderBy: { createdAt: 'desc' },
      include: {
        salon: {
          select: {
            id: true,
            name: true,
            city: { select: { name: true } },
            status: true,
          },
        },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      purpose: r.purpose,
      message: r.message,
      status: r.status,
      jobPostId: r.jobPostId,
      createdAt: r.createdAt.toISOString(),
      salon: {
        id: r.salon.id,
        name: r.salon.name,
        city: r.salon.city?.name ?? null,
        verified: r.salon.status === 'ACTIVE',
      },
    }));
  }

  async salonRequests(salonId: string, userId: string) {
    await this.salonRole(userId, salonId);
    const rows = await this.prisma.connectConnectionRequest.findMany({
      where: { salonId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        professional: {
          select: {
            connectProProfile: {
              select: { displayName: true, profession: true },
            },
          },
        },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      purpose: r.purpose,
      // An ignored request reads as unanswered to the salon.
      status: r.status === 'IGNORED' ? 'PENDING' : r.status,
      createdAt: r.createdAt.toISOString(),
      conversationId: r.conversationId,
      professional: {
        id: r.professionalId,
        name: r.professional.connectProProfile?.displayName ?? 'Professional',
        profession: r.professional.connectProProfile?.profession ?? null,
      },
    }));
  }

  async decideRequest(
    userId: string,
    requestId: string,
    decision: 'ACCEPT' | 'DECLINE' | 'IGNORE' | 'BLOCK',
  ) {
    const r = await this.prisma.connectConnectionRequest.findFirst({
      where: { id: requestId, professionalId: userId },
    });
    if (!r) throw connectNotFound();
    if (
      r.status !== 'PENDING' &&
      !(r.status === 'IGNORED' && decision !== 'IGNORE')
    )
      throw connectError(
        'RECRUIT_REQUEST_CLOSED',
        'This request was already answered.',
        HttpStatus.CONFLICT,
      );
    const status = {
      ACCEPT: 'ACCEPTED',
      DECLINE: 'DECLINED',
      IGNORE: 'IGNORED',
      BLOCK: 'BLOCKED',
    }[decision];
    // Claim it: only one decision wins.
    const claimed = await this.prisma.connectConnectionRequest.updateMany({
      where: { id: r.id, status: r.status },
      data: { status, decidedAt: new Date() },
    });
    if (!claimed.count)
      throw connectError(
        'RECRUIT_REQUEST_CLOSED',
        'This request was already answered.',
        HttpStatus.CONFLICT,
      );
    await this.audit(r.salonId, null, userId, `REC_CONNECTION_${status}`, {
      requestId,
    });
    if (decision === 'BLOCK') {
      await this.block(r.salonId, userId, 'PROFESSIONAL', userId);
      return { status, conversationId: null };
    }
    if (decision !== 'ACCEPT') return { status, conversationId: null };
    const job = r.jobPostId
      ? await this.prisma.connectJobPost.findUnique({
          where: { id: r.jobPostId },
        })
      : null;
    const { conv } = await this.ensureConversation(r.salonId, userId, {
      jobPostId: r.jobPostId,
      category: job
        ? categoryForEmployment(job.employmentType as RecruitEmploymentType)
        : 'RECRUITMENT',
      opening: 'Connection request accepted.',
    });
    await this.prisma.connectConnectionRequest.update({
      where: { id: r.id },
      data: { conversationId: conv.id },
    });
    const purpose =
      {
        CONNECT: 'wants to connect',
        INVITE_TO_APPLY: 'invited you to apply',
        OFFER_SHIFT: 'wants to offer you a shift',
      }[r.purpose] ?? 'wants to connect';
    await this.system(
      conv,
      `Connection accepted. The salon ${purpose}.${r.message ? `\n“${r.message}”` : ''}`,
      { type: 'CONNECTION', id: r.id, systemType: 'CONNECTION_ACCEPTED' },
      'SALON',
    );
    if (job)
      await this.system(conv, `About the job: ${job.title}`, {
        type: 'JOB',
        id: job.id,
      });
    await this.event(r.salonId, 'REC_CONNECTION_ACCEPTED', {
      conversationId: conv.id,
      actorUserId: userId,
      meta: { requestId },
    });
    return { status, conversationId: conv.id };
  }

  // ---------- Blocking ----------

  async block(
    salonId: string,
    proId: string,
    side: 'SALON' | 'PROFESSIONAL',
    actorId: string,
  ) {
    await this.prisma.connectRecruitBlock.upsert({
      where: {
        salonId_professionalId_blockedBySide: {
          salonId,
          professionalId: proId,
          blockedBySide: side,
        },
      },
      create: {
        salonId,
        professionalId: proId,
        blockedBySide: side,
        createdById: actorId,
      },
      update: {},
    });
    await this.prisma.connectConnectionRequest.updateMany({
      where: {
        salonId,
        professionalId: proId,
        status: { in: ['PENDING', 'IGNORED'] },
      },
      data: {
        status: side === 'PROFESSIONAL' ? 'BLOCKED' : 'WITHDRAWN',
        decidedAt: new Date(),
      },
    });
    const conv = await this.prisma.connectConversation.findUnique({
      where: { recruitmentKey: recruitKey(salonId, proId) },
    });
    if (conv)
      await this.prisma.connectConversation.update({
        where: { id: conv.id },
        data:
          side === 'PROFESSIONAL'
            ? { customerBlockedAt: new Date() }
            : { salonBlockedAt: new Date() },
      });
    await this.audit(salonId, conv?.id ?? null, actorId, 'REC_BLOCKED', {
      side,
      professionalId: proId,
    });
    return { blocked: true };
  }

  async setBlocked(v: ConnectViewer, on: boolean) {
    const side = this.side(v);
    const salonId = v.conv.salonId!;
    const proId = proOf(v.conv);
    if (on) return this.block(salonId, proId, side, v.userId);
    await this.prisma.connectRecruitBlock.deleteMany({
      where: { salonId, professionalId: proId, blockedBySide: side },
    });
    await this.prisma.connectConversation.update({
      where: { id: v.conv.id },
      data:
        side === 'PROFESSIONAL'
          ? { customerBlockedAt: null }
          : { salonBlockedAt: null },
    });
    await this.audit(salonId, v.conv.id, v.userId, 'REC_UNBLOCKED', { side });
    return { blocked: false };
  }

  // ---------- Conversation context (header) ----------

  /**
   * The recruitment header. The professional's side sees the salon; the salon sees the
   * professional's recruiting profile, with the phone only by consent.
   */
  async context(v: ConnectViewer) {
    const c = v.conv;
    const salonId = c.salonId!;
    const proId = proOf(c);
    const [salon, profile, job, application, blocks] = await Promise.all([
      this.prisma.salon.findUnique({
        where: { id: salonId },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          addressLine: true,
          localityText: true,
          phone: true,
          showPhoneToCustomers: true,
          lat: true,
          lng: true,
          city: { select: { name: true, slug: true, countryCode: true } },
          locality: { select: { name: true } },
          photos: { where: { type: 'COVER' }, take: 1, select: { url: true } },
          operatingHours: {
            orderBy: { dayOfWeek: 'asc' },
            select: {
              dayOfWeek: true,
              openTime: true,
              closeTime: true,
              isClosed: true,
            },
          },
        },
      }),
      this.prisma.connectProProfile.findUnique({ where: { userId: proId } }),
      c.jobPostId
        ? this.prisma.connectJobPost.findUnique({ where: { id: c.jobPostId } })
        : null,
      this.prisma.connectJobApplication.findFirst({
        where: { salonId, professionalId: proId },
        orderBy: { createdAt: 'desc' },
      }),
      this.guard.isBlocked(salonId, proId),
    ]);
    if (!salon) throw connectNotFound();
    const rating = await this.prisma.review.aggregate({
      where: { salonId },
      _avg: { rating: true },
      _count: { _all: true },
    });
    const viewerSide = this.side(v);
    return {
      conversationId: c.id,
      viewerSide,
      category: c.category ?? 'RECRUITMENT',
      categoryLabel: CONNECT_INBOX_CATEGORY_LABEL[c.category ?? 'RECRUITMENT'],
      blockedByMe: viewerSide === 'SALON' ? blocks.bySalon : blocks.byPro,
      blockedByOther: viewerSide === 'SALON' ? blocks.byPro : blocks.bySalon,
      salon: {
        id: salon.id,
        name: salon.name,
        verified: salon.status === 'ACTIVE',
        logoUrl: salon.photos[0]?.url ?? null,
        city: salon.city?.name ?? null,
        locality: salon.locality?.name ?? salon.localityText ?? null,
        address: salon.addressLine,
        phone: salon.showPhoneToCustomers ? salon.phone : null,
        rating: rating._count._all
          ? Math.round((rating._avg.rating ?? 0) * 10) / 10
          : null,
        reviewCount: rating._count._all,
        hours: salon.operatingHours,
        profilePath: salon.city
          ? `/${salon.city.countryCode.toLowerCase()}/${salon.city.slug}/${salon.slug}`
          : null,
      },
      professional: profile
        ? await this.profileDto(
            profile,
            viewerSide === 'SALON' ? 'SALON' : 'SELF',
            { connected: true, salonLat: salon.lat, salonLng: salon.lng },
          )
        : null,
      activeJob: job ? await this.jobDto(job, null) : null,
      application: application
        ? {
            id: application.id,
            status: application.status,
            jobPostId: application.jobPostId,
          }
        : null,
    };
  }

  // ---------- Inbox organisation ----------

  async patchParticipant(
    v: ConnectViewer,
    p: {
      pinned?: boolean;
      favourite?: boolean;
      markedUnread?: boolean;
      archived?: boolean;
      muted?: boolean;
      labels?: string[];
    },
  ) {
    const data = {
      ...(p.pinned !== undefined ? { pinned: p.pinned } : {}),
      ...(p.favourite !== undefined ? { favourite: p.favourite } : {}),
      ...(p.markedUnread !== undefined ? { markedUnread: p.markedUnread } : {}),
      ...(p.archived !== undefined ? { archived: p.archived } : {}),
      ...(p.muted !== undefined ? { muted: p.muted } : {}),
      ...(p.labels
        ? { labels: [...new Set(p.labels.map((l) => l.toLowerCase()))] }
        : {}),
    };
    const part = await this.prisma.connectParticipant.upsert({
      where: {
        conversationId_userId: { conversationId: v.conv.id, userId: v.userId },
      },
      create: {
        conversationId: v.conv.id,
        userId: v.userId,
        side: v.side,
        ...data,
      },
      update: data,
    });
    return {
      pinned: part.pinned,
      favourite: part.favourite,
      markedUnread: part.markedUnread,
      archived: part.archived,
      muted: part.muted,
      labels: part.labels,
    };
  }
}
