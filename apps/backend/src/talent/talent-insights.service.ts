import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TALENT_MIN_SAMPLE, type TalentAnalytics } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { invalid, TalentCoreService, todayIst } from './talent-core';

const DAY = 86_400_000;
const median = (v: number[]) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const rate = (a: number, b: number) =>
  b ? Math.round((a / b) * 1000) / 10 : null;

/** A spreadsheet cell that cannot be read as a formula by Excel. */
function cell(v: unknown): string {
  let s =
    v === null || v === undefined
      ? ''
      : v instanceof Date
        ? v.toISOString()
        : typeof v === 'string'
          ? v
          : typeof v === 'number' || typeof v === 'boolean'
            ? v.toString()
            : JSON.stringify(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Real counts only. Market figures appear only above a minimum sample, and wages never mix with fees. */
@Injectable()
export class TalentInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
  ) {}

  range(q: { from?: string; to?: string }) {
    const to = q.to ? new Date(`${q.to}T00:00:00Z`) : todayIst();
    const toEnd = new Date(to.getTime() + DAY);
    const from = q.from
      ? new Date(`${q.from}T00:00:00Z`)
      : new Date(toEnd.getTime() - 30 * DAY);
    if (from >= toEnd || toEnd.getTime() - from.getTime() > 400 * DAY)
      throw invalid('Choose a range of up to 400 days.');
    return { from, to: toEnd };
  }

  async analytics(
    q: { from?: string; to?: string },
    employerId?: string,
  ): Promise<TalentAnalytics> {
    const { from, to } = this.range(q);
    const at = { gte: from, lt: to };
    const vac: Prisma.TalentVacancyWhereInput = employerId
      ? { employerId }
      : {};
    const app: Prisma.TalentApplicationWhereInput = employerId
      ? { vacancy: { employerId } }
      : {};
    const shift: Prisma.TalentShiftWhereInput = employerId
      ? { employerId }
      : {};
    const [
      professionals,
      employers,
      vacancies,
      applications,
      interviews,
      offers,
      accepted,
      placements,
      shifts,
      booked,
      noShows,
      completed,
      hires,
      wageRows,
      fees,
      spend,
    ] = await Promise.all([
      employerId
        ? 0
        : this.prisma.talentProfessional.count({
            where: { createdAt: at, status: { not: 'DELETED' } },
          }),
      employerId
        ? 0
        : this.prisma.talentEmployer.count({
            where: { reviewedAt: at, status: 'APPROVED' },
          }),
      this.prisma.talentVacancy.count({ where: { ...vac, postedAt: at } }),
      this.prisma.talentApplication.count({ where: { ...app, createdAt: at } }),
      this.prisma.talentInterview.count({
        where: { application: app, createdAt: at },
      }),
      this.prisma.talentOffer.count({
        where: { application: app, createdAt: at },
      }),
      this.prisma.talentOffer.count({
        where: { application: app, createdAt: at, status: 'ACCEPTED' },
      }),
      this.prisma.talentPlacement.count({
        where: { application: app, confirmedAt: at },
      }),
      this.prisma.talentShift.count({ where: { ...shift, createdAt: at } }),
      this.prisma.talentShiftBooking.count({
        where: {
          shift,
          startsAt: at,
          status: {
            notIn: ['APPLIED', 'SELECTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED'],
          },
        },
      }),
      this.prisma.talentShiftBooking.count({
        where: {
          shift,
          startsAt: at,
          status: { in: ['NO_SHOW_PROFESSIONAL', 'NO_SHOW_EMPLOYER'] },
        },
      }),
      this.prisma.talentShiftBooking.count({
        where: {
          shift,
          startsAt: at,
          status: {
            in: ['COMPLETED', 'PAYMENT_PENDING', 'CLOSED', 'DISPUTE_RESOLVED'],
          },
        },
      }),
      this.prisma.talentPlacement.findMany({
        where: { application: app, confirmedAt: at },
        select: {
          confirmedAt: true,
          application: { select: { createdAt: true } },
        },
      }),
      employerId
        ? []
        : this.prisma.talentVacancy.findMany({
            where: { postedAt: at },
            select: {
              profession: true,
              city: true,
              payPeriod: true,
              salaryMinPaise: true,
            },
          }),
      employerId
        ? null
        : this.prisma.talentInvoicePayment.aggregate({
            where: { receivedOn: at },
            _sum: { amountPaise: true },
          }),
      employerId
        ? this.prisma.talentPaymentEntry.aggregate({
            where: {
              status: 'CONFIRMED',
              createdAt: at,
              payment: { booking: { shift: { employerId } } },
            },
            _sum: { amountPaise: true },
          })
        : null,
    ]);
    const groups = new Map<string, number[]>();
    for (const w of wageRows) {
      const k = `${w.profession}|${w.city.trim().toLowerCase()}|${w.payPeriod}`;
      groups.set(k, [...(groups.get(k) ?? []), w.salaryMinPaise]);
    }
    const wages = [...groups]
      .filter(([, v]) => v.length >= TALENT_MIN_SAMPLE)
      .map(([k, v]) => {
        const [profession, city, payPeriod] = k.split('|');
        return {
          profession,
          city,
          payPeriod,
          medianPaise: median(v)!,
          samples: v.length,
        };
      });
    const days = hires.map(
      (h) =>
        (h.confirmedAt!.getTime() - h.application.createdAt.getTime()) / DAY,
    );
    return {
      range: {
        from: from.toISOString().slice(0, 10),
        to: new Date(to.getTime() - DAY).toISOString().slice(0, 10),
      },
      counts: {
        professionals,
        employers,
        vacancies,
        applications,
        interviews,
        offers,
        offersAccepted: accepted,
        placements,
        shifts,
        shiftsBooked: booked,
        shiftNoShows: noShows,
        shiftsCompleted: completed,
        ...(spend ? { tempSpendPaise: spend._sum.amountPaise ?? 0 } : {}),
      },
      rates: {
        offerAcceptance: rate(accepted, offers),
        applicationToHire: rate(placements, applications),
        shiftCompletion: rate(completed, booked),
        noShow: rate(noShows, booked),
      },
      medianDaysToHire:
        days.length >= (employerId ? 1 : TALENT_MIN_SAMPLE)
          ? Math.round(median(days)! * 10) / 10
          : null,
      wages,
      feesCollectedPaise: fees?._sum.amountPaise ?? 0,
      minSample: TALENT_MIN_SAMPLE,
    };
  }

  // ---------- Exports: only what an admin needs, never contact details of professionals ----------
  async export(
    adminId: string,
    entity: string,
    q: { from?: string; to?: string },
  ) {
    const { from, to } = this.range(q);
    const at = { gte: from, lt: to };
    let header: string[] = [];
    let rows: unknown[][] = [];
    if (entity === 'professionals') {
      header = [
        'id',
        'name',
        'city',
        'profession',
        'experienceMonths',
        'visibility',
        'status',
        'createdAt',
      ];
      rows = (
        await this.prisma.talentProfessional.findMany({
          where: { createdAt: at, status: { not: 'DELETED' } },
          take: 50_000,
        })
      ).map((p) => [
        p.id,
        p.fullName,
        p.city,
        p.category,
        p.experienceMonths,
        p.visibility,
        p.status,
        p.createdAt,
      ]);
    } else if (entity === 'employers') {
      header = [
        'id',
        'name',
        'type',
        'city',
        'status',
        'salonLinked',
        'businessPhone',
        'createdAt',
      ];
      rows = (
        await this.prisma.talentEmployer.findMany({
          where: { createdAt: at },
          take: 50_000,
        })
      ).map((e) => [
        e.id,
        e.displayName,
        e.type,
        e.city,
        e.status,
        !!e.salonId,
        e.contactPhone,
        e.createdAt,
      ]);
    } else if (entity === 'vacancies') {
      header = [
        'id',
        'title',
        'employerId',
        'profession',
        'city',
        'status',
        'payMinRupees',
        'payMaxRupees',
        'payPeriod',
        'openings',
        'postedAt',
      ];
      rows = (
        await this.prisma.talentVacancy.findMany({
          where: { createdAt: at },
          take: 50_000,
        })
      ).map((v) => [
        v.id,
        v.title,
        v.employerId,
        v.profession,
        v.city,
        v.status,
        v.salaryMinPaise / 100,
        (v.salaryMaxPaise ?? 0) / 100 || '',
        v.payPeriod,
        v.openings,
        v.postedAt,
      ]);
    } else if (entity === 'applications') {
      header = [
        'id',
        'vacancyId',
        'professionalId',
        'stage',
        'createdAt',
        'updatedAt',
      ];
      rows = (
        await this.prisma.talentApplication.findMany({
          where: { createdAt: at },
          take: 50_000,
        })
      ).map((a) => [
        a.id,
        a.vacancyId,
        a.professionalId,
        a.stage,
        a.createdAt,
        a.updatedAt,
      ]);
    } else if (entity === 'placements') {
      header = [
        'id',
        'applicationId',
        'status',
        'plannedDate',
        'employerStartDate',
        'professionalStartDate',
        'confirmedAt',
        'assisted',
      ];
      rows = (
        await this.prisma.talentPlacement.findMany({
          where: { createdAt: at },
          take: 50_000,
        })
      ).map((p) => [
        p.id,
        p.applicationId,
        p.status,
        p.plannedDate,
        p.employerStartDate,
        p.professionalStartDate,
        p.confirmedAt,
        !!p.requestId,
      ]);
    } else if (entity === 'shifts') {
      header = [
        'bookingId',
        'shiftId',
        'employerId',
        'professionalId',
        'status',
        'startsAt',
        'endsAt',
        'payableRupees',
        'paymentStatus',
      ];
      rows = (
        await this.prisma.talentShiftBooking.findMany({
          where: { startsAt: at },
          include: { shift: true, payment: true },
          take: 50_000,
        })
      ).map((b) => [
        b.id,
        b.shiftId,
        b.shift.employerId,
        b.professionalId,
        b.status,
        b.startsAt,
        b.endsAt,
        b.payment ? b.payment.payablePaise / 100 : '',
        b.payment?.status ?? '',
      ]);
    } else if (entity === 'invoices') {
      header = [
        'number',
        'employerId',
        'source',
        'status',
        'totalRupees',
        'discountRupees',
        'issuedAt',
        'dueAt',
      ];
      rows = (
        await this.prisma.talentInvoice.findMany({
          where: { createdAt: at },
          take: 50_000,
        })
      ).map((i) => [
        i.number,
        i.employerId,
        i.source,
        i.status,
        i.totalPaise / 100,
        i.discountPaise / 100,
        i.issuedAt,
        i.dueAt,
      ]);
    } else throw invalid('Unknown export.');
    await this.core.audit(this.prisma, {
      entityType: 'CONFIG',
      entityId: `export:${entity}`,
      action: 'EXPORTED',
      actorUserId: adminId,
      note: `${rows.length} rows, ${from.toISOString().slice(0, 10)} to ${to.toISOString().slice(0, 10)}`,
    });
    // The byte-order mark makes Excel read Hindi and the rupee sign correctly.
    return (
      '﻿' +
      [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') +
      '\r\n'
    );
  }

  async audit(q: { entityType?: string; entityId?: string; page: number }) {
    const where: Prisma.TalentAuditEventWhereInput = {
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.talentAuditEvent.count({ where }),
      this.prisma.talentAuditEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * 50,
        take: 50,
      }),
    ]);
    return { total, page: q.page, pageSize: 50, items };
  }
}
