import { HttpStatus, Injectable } from '@nestjs/common';
import {
  TalentErrorCode,
  type AuthenticatedUser,
  type TalentFieldInvite,
  type TalentFieldSubmissionDto,
  type TalentFieldSubmissionInput,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  fail,
  forbidden,
  invalidState,
  isUnique,
  notFound,
  TalentCoreService,
} from './talent-core';

const DAY = 86_400_000;
const mask = (p: string) => `${p.slice(0, 5)}•••••${p.slice(-2)}`;

/**
 * Field executives collect details; the person decides. A submission never creates a profile or a
 * business on its own: the person signs in with the same verified mobile number, reads what was
 * entered, and confirms or declines.
 */
@Injectable()
export class TalentFieldService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
  ) {}

  private async executive(user: AuthenticatedUser) {
    const e = await this.prisma.employeeProfile.findUnique({
      where: { userId: user.id },
    });
    if (!e) throw forbidden('Your employee profile is not set up yet.');
    return e;
  }

  async submit(user: AuthenticatedUser, input: TalentFieldSubmissionInput) {
    const e = await this.executive(user);
    const me = await this.prisma.user.findUnique({ where: { id: user.id } });
    if (me?.phone === input.phone)
      throw invalidState('You cannot register yourself through the field app.');
    const today = await this.prisma.talentFieldSubmission.count({
      where: {
        employeeProfileId: e.id,
        createdAt: { gte: new Date(Date.now() - DAY) },
      },
    });
    if (today >= 40)
      throw invalidState('You reached the limit of 40 registrations a day.');
    if (input.leadId) {
      const lead = await this.prisma.employeeCrmLead.count({
        where: { id: input.leadId, employeeProfileId: e.id },
      });
      if (!lead) throw notFound('Lead not found.');
    }
    // Duplicate detection: the same person or business is recorded once, and the executive is told why.
    let duplicate: string | null = null;
    if (input.kind === 'PROFESSIONAL') {
      const existing = await this.prisma.talentProfessional.count({
        where: { user: { phone: input.phone }, status: { not: 'DELETED' } },
      });
      if (existing) duplicate = 'Already has a Talent profile';
    } else {
      const existing = await this.prisma.talentEmployer.count({
        where: {
          OR: [
            { contactPhone: input.phone },
            { members: { some: { user: { phone: input.phone } } } },
          ],
        },
      });
      if (existing) duplicate = 'Business already registered';
    }
    const { kind, phone, leadId, ...rest } = input;
    const name = kind === 'PROFESSIONAL' ? input.fullName : input.displayName;
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const s = await tx.talentFieldSubmission.create({
          data: {
            kind,
            phone,
            name,
            city: input.city,
            leadId: leadId ?? null,
            payload: rest,
            employeeProfileId: e.id,
            status: duplicate ? 'DUPLICATE' : 'PENDING_CONSENT',
            duplicateReason: duplicate,
            expiresAt: new Date(Date.now() + 14 * DAY),
          },
        });
        await this.core.audit(tx, {
          entityType: 'FIELD',
          entityId: s.id,
          action: 'SUBMITTED',
          toStatus: s.status,
          actorUserId: user.id,
        });
        return s;
      });
      const owner = duplicate
        ? null
        : await this.prisma.user.findFirst({
            where: { phone, phoneVerifiedAt: { not: null }, deletedAt: null },
          });
      if (owner)
        await this.core.notify(
          [owner.id],
          'talent.field',
          row.id,
          'Please check your details',
          'A FastQue executive entered your details for FastQue Talent. Nothing is shared until you confirm.',
          kind === 'PROFESSIONAL' ? '/talent/register' : '/talent/employers',
          { submissionId: row.id },
        );
      return (await this.mine(user)).find((x) => x.id === row.id)!;
    } catch (err) {
      if (isUnique(err))
        throw fail(
          TalentErrorCode.DUPLICATE,
          'This number is already waiting for the person to confirm.',
          HttpStatus.CONFLICT,
        );
      throw err;
    }
  }

  async mine(user: AuthenticatedUser): Promise<TalentFieldSubmissionDto[]> {
    const e = await this.executive(user);
    const rows = await this.prisma.talentFieldSubmission.findMany({
      where: { employeeProfileId: e.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const outcome = await this.outcomes(rows);
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind as 'PROFESSIONAL' | 'EMPLOYER',
      name: r.name,
      phoneMasked: mask(r.phone),
      city: r.city,
      status:
        r.status === 'PENDING_CONSENT' && r.expiresAt < new Date()
          ? 'EXPIRED'
          : r.status,
      duplicateReason: r.duplicateReason,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      ...outcome(r),
    }));
  }

  /** Verified results count, not raw sign-ups: a checked profile, a confirmed hire, a finished shift. */
  private async outcomes(
    rows: {
      kind: string;
      status: string;
      confirmedUserId: string | null;
      resultId: string | null;
    }[],
  ) {
    const users = rows
      .filter((r) => r.kind === 'PROFESSIONAL' && r.confirmedUserId)
      .map((r) => r.confirmedUserId!);
    const emps = rows
      .filter((r) => r.kind === 'EMPLOYER' && r.resultId)
      .map((r) => r.resultId!);
    const pros = await this.prisma.talentProfessional.findMany({
      where: { userId: { in: users } },
      select: {
        userId: true,
        checks: { where: { status: 'VERIFIED' }, select: { id: true } },
        applications: {
          where: { placement: { status: 'CONFIRMED' } },
          select: { id: true },
        },
        bookings: {
          where: { status: { in: ['CLOSED', 'DISPUTE_RESOLVED'] } },
          select: { id: true },
        },
      },
    });
    const employers = await this.prisma.talentEmployer.findMany({
      where: { id: { in: emps } },
      select: {
        id: true,
        status: true,
        checks: { where: { status: 'VERIFIED' }, select: { id: true } },
        vacancies: {
          where: {
            applications: { some: { placement: { status: 'CONFIRMED' } } },
          },
          select: { id: true },
        },
      },
    });
    return (r: {
      kind: string;
      confirmedUserId: string | null;
      resultId: string | null;
    }) => {
      if (r.kind === 'PROFESSIONAL') {
        const p = pros.find((x) => x.userId === r.confirmedUserId);
        return {
          resultVerified: !!p?.checks.length,
          resultPlaced:
            !!p && (p.applications.length > 0 || p.bookings.length > 0),
        };
      }
      const e = employers.find((x) => x.id === r.resultId);
      return {
        resultVerified: !!e && (e.status === 'APPROVED' || e.checks.length > 0),
        resultPlaced: !!e?.vacancies.length,
      };
    };
  }

  // ---------- The person's side ----------
  private async myPhone(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId } });
    // Only a verified number proves the details are about this person.
    return u?.phone && u.phoneVerifiedAt ? u.phone : null;
  }

  async invites(userId: string): Promise<TalentFieldInvite[]> {
    const phone = await this.myPhone(userId);
    if (!phone) return [];
    const rows = await this.prisma.talentFieldSubmission.findMany({
      where: {
        phone,
        status: 'PENDING_CONSENT',
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    const execs = await this.prisma.employeeProfile.findMany({
      where: { id: { in: rows.map((r) => r.employeeProfileId) } },
    });
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind as 'PROFESSIONAL' | 'EMPLOYER',
      executiveName:
        execs.find((e) => e.id === r.employeeProfileId)?.fullName ?? 'FastQue',
      payload: { ...(r.payload as object), city: r.city },
      createdAt: r.createdAt.toISOString(),
    }));
  }

  private async pending(userId: string, id: string) {
    const phone = await this.myPhone(userId);
    const s = phone
      ? await this.prisma.talentFieldSubmission.findFirst({
          where: {
            id,
            phone,
            status: 'PENDING_CONSENT',
            expiresAt: { gt: new Date() },
          },
        })
      : null;
    if (!s) throw notFound('Nothing is waiting for you to confirm.');
    return s;
  }

  /**
   * Professionals: the answer is a pre-filled registration form. The profile itself is made by the
   * person through the normal registration, with their own date of birth and consent.
   * Employers: the business is created waiting for FastQue's review, like any other registration.
   */
  async confirm(userId: string, id: string) {
    const s = await this.pending(userId, id);
    const p = s.payload as Record<string, unknown>;
    let resultId: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      if (s.kind === 'EMPLOYER') {
        const e = await tx.talentEmployer.create({
          data: {
            type: typeof p.type === 'string' ? p.type : 'OTHER',
            displayName: s.name,
            contactName:
              typeof p.contactName === 'string' ? p.contactName : s.name,
            contactPhone: s.phone,
            city: s.city,
            addressLine:
              typeof p.addressLine === 'string' ? p.addressLine : s.city,
            about: typeof p.need === 'string' ? p.need.slice(0, 1200) : null,
            members: { create: { userId, role: 'OWNER' } },
          },
        });
        resultId = e.id;
        await this.core.audit(tx, {
          entityType: 'EMPLOYER',
          entityId: e.id,
          action: 'REGISTERED_FROM_FIELD',
          toStatus: 'PENDING',
          actorUserId: userId,
        });
      }
      const n = await tx.talentFieldSubmission.updateMany({
        where: { id, status: 'PENDING_CONSENT' },
        data: { status: 'CONFIRMED', confirmedUserId: userId, resultId },
      });
      if (!n.count) throw invalidState('This was already answered.');
      await this.core.audit(tx, {
        entityType: 'FIELD',
        entityId: id,
        action: 'CONFIRMED',
        fromStatus: 'PENDING_CONSENT',
        toStatus: 'CONFIRMED',
        actorUserId: userId,
      });
    });
    return s.kind === 'EMPLOYER'
      ? { kind: 'EMPLOYER', employerId: resultId }
      : { kind: 'PROFESSIONAL', prefill: { ...p, city: s.city } };
  }

  async decline(userId: string, id: string) {
    await this.pending(userId, id);
    await this.prisma.talentFieldSubmission.updateMany({
      where: { id, status: 'PENDING_CONSENT' },
      // The details entered by the executive are erased; only the fact of a declined visit stays.
      data: { status: 'DECLINED', payload: {}, name: 'Declined' },
    });
    await this.core.audit(this.prisma, {
      entityType: 'FIELD',
      entityId: id,
      action: 'DECLINED',
      toStatus: 'DECLINED',
      actorUserId: userId,
    });
    return { ok: true };
  }

  // ---------- Admin ----------
  async performance(from: Date, to: Date) {
    const rows = await this.prisma.talentFieldSubmission.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: {
        employeeProfileId: true,
        kind: true,
        status: true,
        confirmedUserId: true,
        resultId: true,
      },
    });
    const outcome = await this.outcomes(rows);
    const execs = await this.prisma.employeeProfile.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.employeeProfileId))] } },
    });
    const by = new Map<string, Record<string, number>>();
    for (const r of rows) {
      const m: Record<string, number> = by.get(r.employeeProfileId) ?? {
        submitted: 0,
        confirmed: 0,
        duplicates: 0,
        declined: 0,
        verified: 0,
        placed: 0,
      };
      m.submitted++;
      if (r.status === 'CONFIRMED') m.confirmed++;
      if (r.status === 'DUPLICATE') m.duplicates++;
      if (r.status === 'DECLINED') m.declined++;
      const o = outcome(r);
      if (o.resultVerified) m.verified++;
      if (o.resultPlaced) m.placed++;
      by.set(r.employeeProfileId, m);
    }
    return (
      [...by]
        .map(([id, m]) => ({
          employeeProfileId: id,
          name: execs.find((e) => e.id === id)?.fullName ?? '—',
          territory: execs.find((e) => e.id === id)?.territory ?? null,
          submitted: m.submitted,
          confirmed: m.confirmed,
          duplicates: m.duplicates,
          declined: m.declined,
          verified: m.verified,
          placed: m.placed,
        }))
        // Ranked by verified results, then confirmed people: never by raw registrations.
        .sort(
          (a, b) =>
            b.placed - a.placed ||
            b.verified - a.verified ||
            b.confirmed - a.confirmed,
        )
    );
  }
}
