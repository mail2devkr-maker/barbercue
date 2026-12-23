import { randomBytes } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  talentCompletion,
  TalentErrorCode,
  TALENT_LIMITS,
  TALENT_OPEN_STAGES,
  type TalentFileKind,
  type TalentPage,
  type TalentPrivacyInput,
  type TalentProfileDto,
  type TalentProfileInput,
  type TalentProSearch,
  type TalentPublicProfile,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { checkTalentUpload } from './talent-upload';
import {
  ACTIVE_USER,
  CONSENT_VERSION,
  fail,
  fileDto,
  invalid,
  invalidState,
  isUnique,
  notFound,
  PRO_INCLUDE,
  publicProfile,
  TalentCoreService,
  talentFlags,
} from './talent-core';

const FULL = {
  ...PRO_INCLUDE,
  references: true,
  blocks: { include: { employer: { select: { displayName: true } } } },
} as const satisfies Prisma.TalentProfessionalInclude;

@Injectable()
export class TalentProfessionalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  /** The caller's own, usable profile. */
  async requireMine(userId: string) {
    const p = await this.prisma.talentProfessional.findUnique({
      where: { userId },
      include: FULL,
    });
    if (!p || p.status === 'DELETED') {
      throw fail(
        TalentErrorCode.PROFILE_REQUIRED,
        'Create your professional profile first.',
        HttpStatus.NOT_FOUND,
      );
    }
    return p;
  }

  async requireActive(userId: string) {
    const p = await this.requireMine(userId);
    if (p.status === 'SUSPENDED')
      throw invalidState(
        `Your Talent profile is restricted: ${p.statusReason ?? 'contact support'}`,
      );
    return p;
  }

  async mine(userId: string): Promise<TalentProfileDto> {
    const p = await this.requireMine(userId);
    const dto: TalentProfileDto = {
      id: p.id,
      slug: p.slug,
      fullName: p.fullName,
      dateOfBirth: p.dateOfBirth.toISOString().slice(0, 10),
      phone: p.user.phone,
      phoneVerified: !!p.user.phoneVerifiedAt,
      email: p.email,
      city: p.city,
      locality: p.locality,
      preferredLocations: p.preferredLocations,
      languages: p.languages,
      category: p.category,
      specializations: p.specializations,
      experienceMonths: p.experienceMonths,
      employmentStatus: p.employmentStatus,
      expectedSalaryPaise: p.expectedSalaryPaise,
      hourlyRatePaise: p.hourlyRatePaise,
      dailyRatePaise: p.dailyRatePaise,
      jobTypes: p.jobTypes as TalentProfileDto['jobTypes'],
      availability: p.availability as TalentProfileDto['availability'],
      availabilityUpdatedAt: p.availabilityUpdatedAt.toISOString(),
      noticeDays: p.noticeDays,
      relocate: p.relocate,
      needsAccommodation: p.needsAccommodation,
      workingHours: p.workingHours,
      bio: p.bio,
      visibility: p.visibility,
      showRates: p.showRates,
      showHistory: p.showHistory,
      featuredOptIn: p.featuredOptIn,
      visibleToCurrentEmployer: p.visibleToCurrentEmployer,
      status: p.status,
      skills: p.skills.map((s) => ({ name: s.name, verified: !!s.verifiedAt })),
      files: p.files.map((f) => fileDto(f, 'talent/files')),
      history: p.history,
      references: p.references.map(({ id, name, relationship, phone }) => ({
        id,
        name,
        relationship,
        phone,
      })),
      blocks: p.blocks.map((b) => ({
        employerId: b.employerId,
        name: b.employer.displayName,
      })),
      completion: 0,
    };
    dto.completion = talentCompletion(dto);
    return dto;
  }

  async save(userId: string, input: TalentProfileInput) {
    const { consent: _consent, dateOfBirth, email, ...rest } = input;
    void _consent;
    const data = {
      ...rest,
      email: email || null,
      dateOfBirth: new Date(`${dateOfBirth}T00:00:00Z`),
    };
    const existing = await this.prisma.talentProfessional.findUnique({
      where: { userId },
    });
    if (existing?.status === 'SUSPENDED') await this.requireActive(userId);
    const base =
      input.fullName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 50) || 'professional';
    try {
      await this.prisma.$transaction(async (tx) => {
        const changed =
          !existing ||
          JSON.stringify(existing.availability) !==
            JSON.stringify(input.availability);
        // A deleted profile that is registered again starts private, like any new one.
        const p = existing
          ? await tx.talentProfessional.update({
              where: { userId },
              data: {
                ...data,
                ...(changed ? { availabilityUpdatedAt: new Date() } : {}),
                ...(existing.status === 'DELETED'
                  ? {
                      status: 'ACTIVE' as const,
                      deletedAt: null,
                      visibility: 'PRIVATE' as const,
                    }
                  : {}),
              },
            })
          : await tx.talentProfessional.create({
              data: {
                ...data,
                userId,
                slug: `${base}-${randomBytes(4).toString('hex')}`,
              },
            });
        if (!existing || existing.status === 'DELETED') {
          await tx.talentConsent.create({
            data: {
              professionalId: p.id,
              kind: 'PROFILE_STORAGE',
              version: CONSENT_VERSION,
              granted: true,
            },
          });
        }
        await this.core.audit(tx, {
          entityType: 'PROFESSIONAL',
          entityId: p.id,
          action: existing ? 'UPDATED' : 'REGISTERED',
          actorUserId: userId,
        });
      });
    } catch (e) {
      // Two tabs registering at once: the unique userId keeps one profile.
      if (isUnique(e))
        throw fail(
          TalentErrorCode.DUPLICATE,
          'You already have a profile.',
          HttpStatus.CONFLICT,
        );
      throw e;
    }
    return this.mine(userId);
  }

  async setAvailability(userId: string, availability: string[]) {
    const p = await this.requireActive(userId);
    await this.prisma.talentProfessional.update({
      where: { id: p.id },
      data: { availability, availabilityUpdatedAt: new Date() },
    });
    return this.mine(userId);
  }

  async setPrivacy(userId: string, input: TalentPrivacyInput) {
    const p = await this.requireActive(userId);
    const { publicConsent, ...data } = input;
    const goingPublic =
      data.visibility === 'PUBLIC' && p.visibility !== 'PUBLIC';
    if (goingPublic && !talentFlags().publicProfiles)
      throw invalidState('Public profiles are not available yet.');
    if (goingPublic && !publicConsent)
      throw invalid('Confirm that you want to publish your profile.');
    if (data.visibility !== 'PUBLIC') data.featuredOptIn = false;
    const change = (kind: string, before: boolean, after: boolean) =>
      before === after
        ? []
        : [
            {
              professionalId: p.id,
              kind,
              version: CONSENT_VERSION,
              granted: after,
            },
          ];
    await this.prisma.$transaction(async (tx) => {
      await tx.talentProfessional.update({ where: { id: p.id }, data });
      await tx.talentConsent.createMany({
        data: [
          ...change(
            'PUBLIC_PROFILE',
            p.visibility === 'PUBLIC',
            data.visibility === 'PUBLIC',
          ),
          ...change('FEATURED', p.featuredOptIn, data.featuredOptIn),
          ...change(
            'CURRENT_EMPLOYER',
            p.visibleToCurrentEmployer,
            data.visibleToCurrentEmployer,
          ),
        ],
      });
      await this.core.audit(tx, {
        entityType: 'PROFESSIONAL',
        entityId: p.id,
        action: 'PRIVACY_CHANGED',
        fromStatus: p.visibility,
        toStatus: data.visibility,
        actorUserId: userId,
      });
    });
    return this.mine(userId);
  }

  async setSkills(userId: string, names: string[]) {
    const p = await this.requireActive(userId);
    const wanted = new Map(
      names.map((n) => [n.toLowerCase().replace(/\s+/g, ' '), n]),
    );
    // Keep existing rows so a verified skill is never reset by saving the list again.
    await this.prisma.$transaction([
      this.prisma.talentSkill.deleteMany({
        where: { professionalId: p.id, nameKey: { notIn: [...wanted.keys()] } },
      }),
      this.prisma.talentSkill.createMany({
        data: [...wanted].map(([nameKey, name]) => ({
          professionalId: p.id,
          nameKey,
          name,
        })),
        skipDuplicates: true,
      }),
    ]);
    return this.mine(userId);
  }

  async addHistory(
    userId: string,
    data: {
      employerName: string;
      title: string;
      fromMonth: string;
      toMonth?: string | null;
      description?: string | null;
      isPublic: boolean;
    },
  ) {
    const p = await this.requireActive(userId);
    if (p.history.length >= 30)
      throw invalid('You can list up to 30 past jobs.');
    await this.prisma.talentWorkHistory.create({
      data: { ...data, professionalId: p.id },
    });
    return this.mine(userId);
  }
  async removeHistory(userId: string, id: string) {
    const p = await this.requireMine(userId);
    await this.prisma.talentWorkHistory.deleteMany({
      where: { id, professionalId: p.id },
    });
    return this.mine(userId);
  }
  async addReference(
    userId: string,
    r: { name: string; relationship: string; phone: string },
  ) {
    const p = await this.requireActive(userId);
    if (p.references.length >= 5)
      throw invalid('You can add up to 5 references.');
    await this.prisma.talentReference.create({
      data: {
        professionalId: p.id,
        name: r.name,
        relationship: r.relationship,
        phone: r.phone,
      },
    });
    return this.mine(userId);
  }
  async removeReference(userId: string, id: string) {
    const p = await this.requireMine(userId);
    await this.prisma.talentReference.deleteMany({
      where: { id, professionalId: p.id },
    });
    return this.mine(userId);
  }
  async block(userId: string, employerId: string, on: boolean) {
    const p = await this.requireMine(userId);
    if (on) {
      const e = await this.prisma.talentEmployer.findUnique({
        where: { id: employerId },
      });
      if (!e) throw notFound('Employer not found.');
      await this.prisma.talentEmployerBlock.createMany({
        data: [{ professionalId: p.id, employerId }],
        skipDuplicates: true,
      });
    } else {
      await this.prisma.talentEmployerBlock.deleteMany({
        where: { professionalId: p.id, employerId },
      });
    }
    return this.mine(userId);
  }

  // ---------- Files ----------
  async upload(
    userId: string,
    file: Express.Multer.File | undefined,
    meta: {
      kind: TalentFileKind;
      caption?: string | null;
      skill?: string | null;
      isPublic: string;
      customerConsent: string;
    },
  ) {
    const p = await this.requireActive(userId);
    if (p.files.length >= TALENT_LIMITS.files)
      throw invalid(`You can keep up to ${TALENT_LIMITS.files} files.`);
    const ready = await checkTalentUpload(meta.kind, file?.buffer);
    if (p.files.some((f) => f.sha256 === ready.sha256 && f.kind === meta.kind))
      throw fail(
        TalentErrorCode.DUPLICATE,
        'You already uploaded this file.',
        HttpStatus.CONFLICT,
      );
    const flags = this.publication(
      meta.kind,
      meta.isPublic === 'true',
      meta.customerConsent === 'true',
    );
    const storageKey = `talent/${p.id}/${randomBytes(16).toString('hex')}.${ready.ext}`;
    await this.storage.put(storageKey, ready.body, ready.mimeType);
    const oldPhotos =
      meta.kind === 'PHOTO' ? p.files.filter((f) => f.kind === 'PHOTO') : [];
    try {
      await this.prisma.$transaction([
        this.prisma.talentFile.deleteMany({
          where: { id: { in: oldPhotos.map((f) => f.id) } },
        }),
        this.prisma.talentFile.create({
          data: {
            professionalId: p.id,
            kind: meta.kind,
            storageKey,
            mimeType: ready.mimeType,
            sizeBytes: ready.body.length,
            sha256: ready.sha256,
            caption: meta.caption || null,
            skill: meta.skill || null,
            ...flags,
          },
        }),
      ]);
    } catch (e) {
      await this.storage.delete(storageKey).catch(() => undefined);
      throw e;
    }
    await this.dropObjects(oldPhotos.map((f) => f.storageKey));
    return this.mine(userId);
  }

  private publication(
    kind: TalentFileKind,
    isPublic: boolean,
    customerConsent: boolean,
  ) {
    if (kind === 'PHOTO') return { isPublic: true, customerConsent: true };
    if (kind === 'CERTIFICATE')
      return { isPublic: false, customerConsent: false };
    if (isPublic && !customerConsent)
      throw invalid(
        'Confirm the people shown agreed before you publish this file.',
      );
    return { isPublic, customerConsent };
  }

  async patchFile(
    userId: string,
    id: string,
    body: {
      caption?: string | null;
      skill?: string | null;
      isPublic: boolean;
      customerConsent: boolean;
    },
  ) {
    const p = await this.requireActive(userId);
    const f = p.files.find((x) => x.id === id);
    if (!f) throw notFound('File not found.');
    await this.prisma.talentFile.update({
      where: { id },
      data: {
        caption: body.caption || null,
        skill: body.skill || null,
        ...this.publication(f.kind, body.isPublic, body.customerConsent),
      },
    });
    return this.mine(userId);
  }

  async removeFile(userId: string, id: string) {
    const p = await this.requireMine(userId);
    const f = p.files.find((x) => x.id === id);
    if (!f) throw notFound('File not found.');
    await this.prisma.talentFile.delete({ where: { id } });
    await this.dropObjects([f.storageKey]);
    return this.mine(userId);
  }

  private async dropObjects(keys: string[]) {
    await Promise.all(
      keys.map((k) => this.storage.delete(k).catch(() => undefined)),
    );
  }

  async publicFile(id: string) {
    const f = await this.prisma.talentFile.findFirst({
      where: {
        id,
        isPublic: true,
        professional: {
          status: 'ACTIVE',
          visibility: 'PUBLIC',
          user: ACTIVE_USER,
        },
      },
    });
    return this.bytes(f);
  }

  /** The owner, or an approved employer who may see this person. Certificates stay with the owner. */
  async privateFile(userId: string, id: string) {
    const f = await this.prisma.talentFile.findUnique({
      where: { id },
      include: { professional: { select: { userId: true, id: true } } },
    });
    if (!f) throw notFound('File not found.');
    if (f.professional.userId !== userId) {
      if (!f.isPublic) throw notFound('File not found.');
      const memberships = await this.prisma.talentEmployerMember.findMany({
        where: { userId, employer: { status: 'APPROVED' } },
      });
      let allowed = false;
      for (const m of memberships) {
        if (await this.employerMaySee(userId, m.employerId, f.professional.id))
          allowed = true;
      }
      if (!allowed) throw notFound('File not found.');
    }
    return this.bytes(f);
  }

  private async bytes(f: { storageKey: string; mimeType: string } | null) {
    const body = f ? await this.storage.get(f.storageKey) : null;
    if (!f || !body) throw notFound('File not found.');
    return { body, mimeType: f.mimeType };
  }

  // ---------- Being found ----------
  /** Professionals this employer may discover. Own staff stay hidden unless they allowed it. */
  async discoverable(
    employerId: string,
  ): Promise<Prisma.TalentProfessionalWhereInput> {
    const salons = await this.core.ownSalonIds(employerId);
    return {
      status: 'ACTIVE',
      visibility: { in: ['EMPLOYERS', 'PUBLIC'] },
      NOT: { availability: { has: 'NOT_LOOKING' } },
      blocks: { none: { employerId } },
      user: {
        ...ACTIVE_USER,
        talentEmployerMemberships: { none: { employerId } },
      },
      OR: [
        { visibleToCurrentEmployer: true },
        {
          user: {
            staffMemberships: {
              none: { salonId: { in: salons }, accessRevokedAt: null },
            },
          },
        },
      ],
    };
  }

  private async employerMaySee(
    userId: string,
    employerId: string,
    professionalId: string,
  ) {
    try {
      await this.core.requireApproved(userId, employerId);
    } catch {
      return false;
    }
    const applied = await this.prisma.talentApplication.count({
      where: {
        professionalId,
        stage: { not: 'WITHDRAWN' },
        vacancy: { employerId },
        professional: { status: 'ACTIVE', blocks: { none: { employerId } } },
      },
    });
    if (applied) return true;
    return (
      (await this.prisma.talentProfessional.count({
        where: {
          AND: [{ id: professionalId }, await this.discoverable(employerId)],
        },
      })) > 0
    );
  }

  async search(
    scope: Prisma.TalentProfessionalWhereInput,
    q: TalentProSearch,
    fileBase?: string,
  ): Promise<TalentPage<TalentPublicProfile>> {
    const like = (s: string) => ({ contains: s, mode: 'insensitive' as const });
    const where: Prisma.TalentProfessionalWhereInput = {
      AND: [
        scope,
        q.profession ? { category: q.profession } : {},
        q.city ? { city: like(q.city) } : {},
        q.availability ? { availability: { has: q.availability } } : {},
        q.minExperienceMonths
          ? { experienceMonths: { gte: q.minExperienceMonths } }
          : {},
        q.skill
          ? {
              skills: {
                some: { nameKey: { contains: q.skill.toLowerCase() } },
              },
            }
          : {},
        q.q
          ? {
              OR: [
                { fullName: like(q.q) },
                { category: like(q.q.replace(/\s+/g, '-')) },
                {
                  skills: {
                    some: { nameKey: { contains: q.q.toLowerCase() } },
                  },
                },
              ],
            }
          : {},
      ],
    };
    const [total, rows] = await Promise.all([
      this.prisma.talentProfessional.count({ where }),
      this.prisma.talentProfessional.findMany({
        where,
        include: PRO_INCLUDE,
        orderBy: [{ availabilityUpdatedAt: 'desc' }, { id: 'asc' }],
        skip: (q.page - 1) * TALENT_LIMITS.pageSize,
        take: TALENT_LIMITS.pageSize,
      }),
    ]);
    return {
      items: rows.map((r) => publicProfile(r, fileBase)),
      total,
      page: q.page,
      pageSize: TALENT_LIMITS.pageSize,
    };
  }

  publicScope(): Prisma.TalentProfessionalWhereInput {
    return {
      status: 'ACTIVE',
      visibility: 'PUBLIC',
      user: ACTIVE_USER,
      NOT: { availability: { has: 'NOT_LOOKING' } },
    };
  }

  async publicBySlug(slug: string) {
    const p = await this.prisma.talentProfessional.findFirst({
      where: {
        slug,
        status: 'ACTIVE',
        visibility: 'PUBLIC',
        user: ACTIVE_USER,
      },
      include: PRO_INCLUDE,
    });
    if (!p) throw notFound('This profile is not public.');
    return publicProfile(p);
  }

  async featured() {
    const rows = await this.prisma.talentProfessional.findMany({
      where: { AND: [this.publicScope(), { featuredOptIn: true }] },
      include: PRO_INCLUDE,
      orderBy: { availabilityUpdatedAt: 'desc' },
      take: 6,
    });
    return rows.map((r) => publicProfile(r));
  }

  // ---------- Data rights ----------
  async exportData(userId: string) {
    const p = await this.requireMine(userId);
    const [applications, saved, consents] = await Promise.all([
      this.prisma.talentApplication.findMany({
        where: { professionalId: p.id },
        select: {
          stage: true,
          note: true,
          sharePhone: true,
          createdAt: true,
          vacancy: {
            select: {
              title: true,
              employer: { select: { displayName: true } },
            },
          },
        },
      }),
      this.prisma.talentSavedJob.findMany({ where: { professionalId: p.id } }),
      this.prisma.talentConsent.findMany({ where: { professionalId: p.id } }),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      profile: await this.mine(userId),
      applications,
      saved,
      consents,
    };
  }

  /** Erases personal details and files. Applications keep only de-identified facts for employers. */
  async deleteProfile(userId: string) {
    const p = await this.requireMine(userId);
    if (p.status === 'SUSPENDED')
      throw invalidState('Contact support to delete a restricted profile.');
    const working = await this.prisma.talentShiftBooking.count({
      where: {
        professionalId: p.id,
        status: {
          in: ['CHECKED_IN', 'STARTED', 'DISPUTED', 'PAYMENT_PENDING'],
        },
      },
    });
    if (working)
      throw invalidState(
        'Finish your current shift, payment or dispute before deleting your profile.',
      );
    await this.prisma.$transaction(async (tx) => {
      const where = { professionalId: p.id };
      await tx.talentFile.deleteMany({ where });
      await tx.talentSkill.deleteMany({ where });
      await tx.talentWorkHistory.deleteMany({ where });
      await tx.talentReference.deleteMany({ where });
      await tx.talentSavedJob.deleteMany({ where });
      await tx.talentEmployerBlock.deleteMany({ where });
      const open = await tx.talentApplication.findMany({
        where: {
          ...where,
          stage: { in: [...TALENT_OPEN_STAGES, 'OFFER_MADE'] },
        },
      });
      for (const a of open) {
        await this.core.audit(tx, {
          entityType: 'APPLICATION',
          entityId: a.id,
          action: 'WITHDRAWN',
          fromStatus: a.stage,
          toStatus: 'WITHDRAWN',
          actorUserId: userId,
        });
      }
      await tx.talentApplication.updateMany({
        where: { id: { in: open.map((a) => a.id) } },
        data: { stage: 'WITHDRAWN' },
      });
      await this.core.tidy(
        tx,
        open.map((a) => a.id),
        'DECLINED',
      );
      // An agreed joining that has not started is cancelled, with the employer told why.
      const joining = await tx.talentPlacement.findMany({
        where: { application: where, status: 'AWAITING_JOINING' },
      });
      for (const j of joining) {
        await tx.talentPlacement.update({
          where: { id: j.id },
          data: {
            status: 'CANCELLED',
            reason: 'Candidate left FastQue Talent',
          },
        });
        await tx.talentOffer.update({
          where: { id: j.offerId },
          data: { status: 'DECLINED' },
        });
        await tx.talentApplication.update({
          where: { id: j.applicationId },
          data: { stage: 'JOINING_CANCELLED' },
        });
        await this.core.audit(tx, {
          entityType: 'APPLICATION',
          entityId: j.applicationId,
          action: 'JOINING_CANCELLED',
          fromStatus: 'OFFER_ACCEPTED',
          toStatus: 'JOINING_CANCELLED',
          actorUserId: userId,
        });
      }
      // Future shifts end; shifts already worked keep their payment record so wages stay claimable.
      const shifts = await tx.talentShiftBooking.findMany({
        where: {
          ...where,
          status: {
            in: ['APPLIED', 'SELECTED', 'ACCEPTED', 'ARRIVAL_PENDING'],
          },
        },
      });
      for (const b of shifts) {
        await tx.talentShiftBooking.update({
          where: { id: b.id },
          data: { status: 'CANCELLED_BY_PROFESSIONAL', acceptBy: null },
        });
        await tx.talentShift.updateMany({
          where: {
            id: b.shiftId,
            status: 'FILLED',
            startsAt: { gt: new Date() },
          },
          data: { status: 'PUBLISHED' },
        });
        await this.core.audit(tx, {
          entityType: 'BOOKING',
          entityId: b.id,
          action: 'CANCELLED',
          fromStatus: b.status,
          toStatus: 'CANCELLED_BY_PROFESSIONAL',
          actorUserId: userId,
        });
      }
      await tx.talentInstantProfile.deleteMany({ where });
      await tx.talentTimeOff.deleteMany({ where });
      await tx.talentInvitation.deleteMany({ where });
      // Free text about the person held by employers goes too.
      await tx.talentApplicationNote.deleteMany({
        where: { application: where },
      });
      await tx.talentInterview.updateMany({
        where: { application: where },
        data: { note: null, replyNote: null },
      });
      await tx.talentAssessment.updateMany({
        where: { application: where },
        data: { note: null },
      });
      await tx.talentApplication.updateMany({
        where,
        data: { note: null, sharePhone: false },
      });
      await tx.talentConsent.create({
        data: {
          ...where,
          kind: 'PROFILE_STORAGE',
          version: CONSENT_VERSION,
          granted: false,
        },
      });
      await tx.talentProfessional.update({
        where: { id: p.id },
        data: {
          status: 'DELETED',
          deletedAt: new Date(),
          slug: `deleted-${randomBytes(8).toString('hex')}`,
          fullName: 'Deleted profile',
          dateOfBirth: new Date('1970-01-01'),
          email: null,
          city: '-',
          locality: null,
          preferredLocations: [],
          languages: [],
          specializations: [],
          expectedSalaryPaise: null,
          hourlyRatePaise: null,
          dailyRatePaise: null,
          workingHours: null,
          bio: null,
          visibility: 'PRIVATE',
          featuredOptIn: false,
          visibleToCurrentEmployer: false,
          availability: ['NOT_LOOKING'],
        },
      });
      await this.core.audit(tx, {
        entityType: 'PROFESSIONAL',
        entityId: p.id,
        action: 'DELETED',
        actorUserId: userId,
      });
    });
    await this.dropObjects(p.files.map((f) => f.storageKey));
    return { ok: true };
  }
}
