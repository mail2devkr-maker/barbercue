import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  TalentErrorCode,
  type TalentEmployerDto,
  type TalentEmployerInput,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  employerCard,
  EMPLOYER_INCLUDE,
  fail,
  invalidState,
  isUnique,
  notFound,
  TalentCoreService,
} from './talent-core';

type Row = Prisma.TalentEmployerGetPayload<{
  include: typeof EMPLOYER_INCLUDE;
}>;

@Injectable()
export class TalentEmployersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
  ) {}

  private dto(e: Row, role: string): TalentEmployerDto {
    return {
      ...employerCard(e),
      legalName: e.legalName,
      contactName: e.contactName,
      contactPhone: e.contactPhone,
      contactEmail: e.contactEmail,
      locality: e.locality,
      addressLine: e.addressLine,
      about: e.about,
      registrationNumber: e.registrationNumber,
      status: e.status,
      reviewNote: e.reviewNote,
      role,
    };
  }

  async mine(userId: string): Promise<TalentEmployerDto[]> {
    const rows = await this.prisma.talentEmployerMember.findMany({
      where: {
        userId,
        OR: [
          { role: 'RECRUITER' },
          { employer: { salonId: null } },
          { employer: { salon: { ownerUserId: userId } } },
        ],
      },
      include: { employer: { include: EMPLOYER_INCLUDE } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((m) => this.dto(m.employer, m.role));
  }

  async get(userId: string, id: string) {
    const { role } = await this.core.requireEmployer(userId, id);
    const e = await this.prisma.talentEmployer.findUniqueOrThrow({
      where: { id },
      include: EMPLOYER_INCLUDE,
    });
    return this.dto(e, role);
  }

  /** Non-partner employer. Always waits for a human review before it can post or search. */
  async register(userId: string, input: TalentEmployerInput) {
    const { authorized: _a, contactEmail, ...rest } = input;
    void _a;
    const open = await this.prisma.talentEmployerMember.findMany({
      where: { userId, employer: { salonId: null } },
      include: { employer: true },
    });
    const same = (a: string, b: string) =>
      a.trim().toLowerCase() === b.trim().toLowerCase();
    if (
      open.some(
        (m) =>
          same(m.employer.displayName, rest.displayName) &&
          same(m.employer.city, rest.city),
      )
    ) {
      throw fail(
        TalentErrorCode.DUPLICATE,
        'You already registered this business.',
        HttpStatus.CONFLICT,
      );
    }
    if (open.length >= 5)
      throw invalidState('Contact support to add more businesses.');
    const created = await this.prisma.$transaction(async (tx) => {
      const e = await tx.talentEmployer.create({
        data: {
          ...rest,
          contactEmail: contactEmail || null,
          members: { create: { userId, role: 'OWNER' } },
        },
      });
      await this.core.audit(tx, {
        entityType: 'EMPLOYER',
        entityId: e.id,
        action: 'REGISTERED',
        toStatus: 'PENDING',
        actorUserId: userId,
      });
      return e;
    });
    return this.get(userId, created.id);
  }

  async update(userId: string, id: string, input: TalentEmployerInput) {
    const { employer } = await this.core.requireEmployer(userId, id);
    if (employer.status === 'SUSPENDED')
      throw invalidState('This employer is suspended. Contact support.');
    const { authorized: _a, contactEmail, ...rest } = input;
    void _a;
    const data = { ...rest, contactEmail: contactEmail || null };
    // Name, type and address of a salon come from the salon; only contact and description change here.
    const salonSafe = {
      contactName: data.contactName,
      contactPhone: data.contactPhone,
      contactEmail: data.contactEmail,
      about: data.about,
    };
    const identity =
      employer.displayName !== data.displayName ||
      (employer.legalName ?? '') !== (data.legalName ?? '') ||
      employer.city !== data.city ||
      employer.addressLine !== data.addressLine;
    const status =
      !employer.salonId && (identity || employer.status === 'REJECTED')
        ? 'PENDING'
        : employer.status;
    await this.prisma.$transaction(async (tx) => {
      await tx.talentEmployer.update({
        where: { id },
        data: employer.salonId ? salonSafe : { ...data, status },
      });
      await this.core.audit(tx, {
        entityType: 'EMPLOYER',
        entityId: id,
        action: 'UPDATED',
        fromStatus: employer.status,
        toStatus: status,
        actorUserId: userId,
      });
    });
    return this.get(userId, id);
  }

  /** A FastQue salon owner hires with the salon details already on file. Created once per salon. */
  async forSalon(userId: string, salonId: string) {
    const salon = await this.prisma.salon.findFirst({
      where: { id: salonId, ownerUserId: userId },
      include: { city: true, talentEmployer: true, owner: true },
    });
    if (!salon) throw notFound('Salon not found.');
    if (salon.status !== 'ACTIVE')
      throw invalidState('Your salon has to be live on FastQue first.');
    let id = salon.talentEmployer?.id;
    if (!id) {
      try {
        const e = await this.prisma.$transaction(async (tx) => {
          const row = await tx.talentEmployer.create({
            data: {
              type: 'SALON',
              displayName: salon.name.slice(0, 120),
              salonId,
              contactName: salon.name.slice(0, 100),
              contactPhone: salon.phone ?? salon.owner.phone ?? '',
              contactEmail: salon.email,
              city: salon.city.name.slice(0, 80),
              locality: salon.localityText?.slice(0, 120),
              addressLine: salon.addressLine.slice(0, 240),
              lat: salon.lat,
              lng: salon.lng,
              status: 'APPROVED',
              reviewNote: 'Live FastQue salon',
            },
          });
          await this.core.audit(tx, {
            entityType: 'EMPLOYER',
            entityId: row.id,
            action: 'CREATED_FROM_SALON',
            toStatus: 'APPROVED',
            actorUserId: userId,
          });
          return row;
        });
        id = e.id;
      } catch (e) {
        if (!isUnique(e)) throw e;
        id = (
          await this.prisma.talentEmployer.findUniqueOrThrow({
            where: { salonId },
          })
        ).id;
      }
    }
    await this.prisma.talentEmployerMember.upsert({
      where: { employerId_userId: { employerId: id, userId } },
      update: { role: 'OWNER' },
      create: { employerId: id, userId, role: 'OWNER' },
    });
    return this.get(userId, id);
  }
}
