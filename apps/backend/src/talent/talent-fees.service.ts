import { Injectable } from '@nestjs/common';
import { Prisma, TalentInvoiceStatus } from '@prisma/client';
import {
  talentFeeConfigSchema,
  TALENT_FEE_DEFAULTS,
  type AuthenticatedUser,
  type TalentFeeConfig,
  type TalentInvoiceDto,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  invalid,
  invalidState,
  notFound,
  TalentCoreService,
  talentFlags,
  todayIst,
} from './talent-core';
import { TalentTrustService } from './talent-trust.service';

const DAY = 86_400_000;
const INCLUDE = {
  employer: { select: { displayName: true } },
  payments: { orderBy: { receivedOn: 'asc' } },
} as const satisfies Prisma.TalentInvoiceInclude;
type Row = Prisma.TalentInvoiceGetPayload<{ include: typeof INCLUDE }>;
type Line = { description: string; amountPaise: number };

/**
 * FastQue's own fees. Off unless the monetization flag is on AND an admin enables the plan. Invoices
 * are recorded and settled offline: no gateway, no automatic charge, nothing hardcoded.
 */
@Injectable()
export class TalentFeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: TalentCoreService,
    private readonly trust: TalentTrustService,
  ) {}

  async config(): Promise<TalentFeeConfig> {
    const row = await this.prisma.talentConfig.findUnique({
      where: { key: 'fees' },
    });
    const parsed = talentFeeConfigSchema.safeParse({
      ...TALENT_FEE_DEFAULTS,
      ...((row?.value ?? {}) as Record<string, unknown>),
    });
    return parsed.success ? parsed.data : TALENT_FEE_DEFAULTS;
  }
  async active(): Promise<TalentFeeConfig | null> {
    const c = await this.config();
    return talentFlags().monetization && c.enabled ? c : null;
  }
  async publicConfig() {
    const c = await this.active();
    return { active: !!c, config: c };
  }

  async saveConfig(adminId: string, value: TalentFeeConfig) {
    await this.prisma.$transaction(async (tx) => {
      await tx.talentConfig.upsert({
        where: { key: 'fees' },
        update: { value, updatedById: adminId },
        create: { key: 'fees', value, updatedById: adminId },
      });
      await this.core.audit(tx, {
        entityType: 'CONFIG',
        entityId: 'fees',
        action: 'FEES_UPDATED',
        actorUserId: adminId,
        note: JSON.stringify(value).slice(0, 1000),
      });
    });
    return this.config();
  }

  // ---------- Rules the hiring flow asks about ----------
  private async subscribedUntil(employerId: string): Promise<Date | null> {
    const paid = await this.prisma.talentInvoice.findFirst({
      where: {
        employerId,
        source: 'SUBSCRIPTION',
        status: { in: ['PAID', 'WAIVED'] },
      },
      orderBy: { updatedAt: 'desc' },
    });
    return paid ? new Date(paid.updatedAt.getTime() + 30 * DAY) : null;
  }

  /** Called before a job goes live. Does nothing while fees are off. */
  async checkPosting(employerId: string, applyBy: Date) {
    const c = await this.active();
    if (!c) return;
    if (applyBy.getTime() > todayIst().getTime() + c.postValidityDays * DAY)
      throw invalid(
        `A job can stay open for up to ${c.postValidityDays} days.`,
      );
    const month = new Date(todayIst());
    month.setUTCDate(1);
    const posted = await this.prisma.talentVacancy.count({
      where: { employerId, postedAt: { gte: month } },
    });
    const sub = await this.subscribedUntil(employerId);
    const allowed =
      c.freePostsPerMonth + (sub && sub > new Date() ? c.subscriptionPosts : 0);
    if (posted >= allowed)
      throw invalidState(
        `You have used the ${allowed} free job posts for this month. A plan adds more; ask FastQue.`,
      );
  }

  // ---------- Employer requests ----------
  async requestFeatured(userId: string, employerId: string, vacancyId: string) {
    const c = await this.active();
    if (!c) throw invalidState('Featured jobs are not offered right now.');
    await this.core.requireApproved(userId, employerId);
    const v = await this.prisma.talentVacancy.findFirst({
      where: { id: vacancyId, employerId, status: 'ACTIVE' },
    });
    if (!v) throw notFound('Choose one of your live jobs.');
    return this.create(
      employerId,
      'FEATURED',
      `${vacancyId}:${todayIst().toISOString().slice(0, 10)}`,
      [
        {
          description: `Featured job for ${c.featuredDays} days: ${v.title}`,
          amountPaise: c.featuredPaise,
        },
      ],
      userId,
      'ISSUED',
    );
  }
  async requestSubscription(userId: string, employerId: string) {
    const c = await this.active();
    if (!c) throw invalidState('Plans are not offered right now.');
    await this.core.requireApproved(userId, employerId);
    return this.create(
      employerId,
      'SUBSCRIPTION',
      `${employerId}:${todayIst().toISOString().slice(0, 7)}`,
      [
        {
          description: `Monthly plan: ${c.subscriptionPosts} extra job posts`,
          amountPaise: c.subscriptionPaise,
        },
      ],
      userId,
      'ISSUED',
    );
  }

  private async create(
    employerId: string,
    source: string,
    sourceId: string | null,
    lines: Line[],
    actor: string,
    status: TalentInvoiceStatus = 'DRAFT',
    dueInDays = 15,
  ) {
    const subtotal = lines.reduce((n, l) => n + l.amountPaise, 0);
    try {
      const inv = await this.prisma.$transaction(async (tx) => {
        const row = await tx.talentInvoice.create({
          data: {
            employerId,
            source,
            sourceId,
            lines,
            subtotalPaise: subtotal,
            totalPaise: subtotal,
            status,
            createdById: actor,
            ...(status === 'ISSUED'
              ? {
                  issuedAt: new Date(),
                  dueAt: new Date(Date.now() + dueInDays * DAY),
                }
              : {}),
          },
          include: INCLUDE,
        });
        await this.core.audit(tx, {
          entityType: 'INVOICE',
          entityId: row.id,
          action: 'CREATED',
          toStatus: status,
          actorUserId: actor,
        });
        return row;
      });
      return this.dto(inv);
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw invalidState('This is already invoiced.');
      throw e;
    }
  }

  /** Drafts for confirmed hires and finished shifts that have no invoice yet. A person issues them. */
  async accrue(user: AuthenticatedUser) {
    await this.trust.requireStaff(user, ['FINANCE']);
    const c = await this.active();
    if (!c) throw invalidState('Fees are switched off.');
    const billed = new Set(
      (
        await this.prisma.talentInvoice.findMany({
          where: { source: { in: ['PLACEMENT', 'ASSISTED', 'SHIFT'] } },
          select: { sourceId: true },
        })
      ).map((i) => i.sourceId),
    );
    const placements = await this.prisma.talentPlacement.findMany({
      where: { status: 'CONFIRMED' },
      include: {
        request: true,
        application: { include: { vacancy: true, professional: true } },
      },
    });
    let made = 0;
    for (const p of placements) {
      if (billed.has(p.id)) continue;
      const assisted = !!p.request;
      const amount = assisted
        ? (p.request!.feePaise ?? c.assistedPaise)
        : c.placementPaise;
      if (!amount) continue;
      await this.create(
        p.application.vacancy.employerId,
        assisted ? 'ASSISTED' : 'PLACEMENT',
        p.id,
        [
          {
            description: `${assisted ? 'Assisted hire' : 'Placement'}: ${p.application.professional.fullName}, ${p.application.vacancy.title}`,
            amountPaise: amount,
          },
        ],
        user.id,
      );
      made++;
    }
    const shifts = await this.prisma.talentShiftBooking.findMany({
      where: { status: 'CLOSED' },
      include: { shift: true, payment: true },
    });
    for (const b of shifts) {
      if (billed.has(b.id)) continue;
      const amount =
        c.shiftFeeMode === 'FIXED'
          ? c.shiftFeePaise
          : Math.round(
              ((b.payment?.payablePaise ?? 0) * c.shiftFeeBps) / 10_000,
            );
      if (!amount) continue;
      await this.create(
        b.shift.employerId,
        'SHIFT',
        b.id,
        [
          {
            description: `Completed shift: ${b.shift.title}`,
            amountPaise: amount,
          },
        ],
        user.id,
      );
      made++;
    }
    return { created: made };
  }

  // ---------- Invoices ----------
  dto(i: Row): TalentInvoiceDto {
    const paid = i.payments.reduce((n, p) => n + p.amountPaise, 0);
    return {
      id: i.id,
      number: i.number,
      employerId: i.employerId,
      employerName: i.employer.displayName,
      source: i.source,
      lines: i.lines as Line[],
      subtotalPaise: i.subtotalPaise,
      discountPaise: i.discountPaise,
      totalPaise: i.totalPaise,
      paidPaise: paid,
      balancePaise:
        i.status === 'WAIVED' || i.status === 'VOID'
          ? 0
          : Math.max(0, i.totalPaise - paid),
      status: i.status,
      waived: i.status === 'WAIVED',
      reason: i.reason,
      issuedAt: i.issuedAt?.toISOString() ?? null,
      dueAt: i.dueAt?.toISOString() ?? null,
      createdAt: i.createdAt.toISOString(),
      payments: i.payments.map((p) => ({
        id: p.id,
        amountPaise: p.amountPaise,
        method: p.method,
        reference: p.reference,
        receivedOn: p.receivedOn.toISOString().slice(0, 10),
      })),
    };
  }

  async employerInvoices(userId: string, employerId: string) {
    await this.core.requireEmployer(userId, employerId);
    const rows = await this.prisma.talentInvoice.findMany({
      // Drafts are internal until FastQue issues them.
      where: { employerId, status: { not: 'DRAFT' } },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return {
      invoices: rows.map((r) => this.dto(r)),
      fees: await this.publicConfig(),
    };
  }

  async list(user: AuthenticatedUser, q: { status?: string; page: number }) {
    await this.trust.requireStaff(user, ['FINANCE']);
    const where: Prisma.TalentInvoiceWhereInput =
      q.status && q.status in TalentInvoiceStatus
        ? { status: q.status as TalentInvoiceStatus }
        : {};
    const [total, rows] = await Promise.all([
      this.prisma.talentInvoice.count({ where }),
      this.prisma.talentInvoice.findMany({
        where,
        include: INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * 25,
        take: 25,
      }),
    ]);
    return {
      total,
      page: q.page,
      pageSize: 25,
      items: rows.map((r) => this.dto(r)),
    };
  }

  async manual(
    user: AuthenticatedUser,
    b: {
      employerId: string;
      lines: Line[];
      dueInDays: number;
      note?: string | null;
    },
  ) {
    await this.trust.requireStaff(user, ['FINANCE']);
    const e = await this.prisma.talentEmployer.count({
      where: { id: b.employerId },
    });
    if (!e) throw notFound('Employer not found.');
    return this.create(
      b.employerId,
      'MANUAL',
      null,
      b.lines,
      user.id,
      'DRAFT',
      b.dueInDays,
    );
  }

  private async change(
    user: AuthenticatedUser,
    id: string,
    fn: (
      tx: Prisma.TransactionClient,
      i: Row,
    ) =>
      | Prisma.TalentInvoiceUpdateInput
      | Promise<Prisma.TalentInvoiceUpdateInput>,
    action: string,
    note: string | null,
  ) {
    await this.trust.requireStaff(user, ['FINANCE']);
    const out = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "talent_invoices" WHERE "id" = ${id} FOR UPDATE`;
      const i = await tx.talentInvoice.findUnique({
        where: { id },
        include: INCLUDE,
      });
      if (!i) throw notFound('Invoice not found.');
      const data = await fn(tx, i);
      const row = await tx.talentInvoice.update({
        where: { id },
        data,
        include: INCLUDE,
      });
      await this.core.audit(tx, {
        entityType: 'INVOICE',
        entityId: id,
        action,
        fromStatus: i.status,
        toStatus: row.status,
        actorUserId: user.id,
        note,
      });
      // A featured job is switched on only once its invoice is paid or waived.
      if (
        row.source === 'FEATURED' &&
        ['PAID', 'WAIVED'].includes(row.status) &&
        !['PAID', 'WAIVED'].includes(i.status)
      ) {
        const c = await this.config();
        await tx.talentVacancy.updateMany({
          where: { id: row.sourceId!.split(':')[0] },
          data: { featuredUntil: new Date(Date.now() + c.featuredDays * DAY) },
        });
      }
      return row;
    });
    return this.dto(out);
  }

  async issue(user: AuthenticatedUser, id: string, dueInDays = 15) {
    const inv = await this.change(
      user,
      id,
      (_tx, i) => {
        if (i.status !== 'DRAFT')
          throw invalidState('Only a draft can be issued.');
        return {
          status: 'ISSUED',
          issuedAt: new Date(),
          dueAt: new Date(Date.now() + dueInDays * DAY),
        };
      },
      'ISSUED',
      null,
    );
    await this.core.notify(
      await this.core.memberIds(inv.employerId),
      'talent.invoice',
      id,
      'New FastQue invoice',
      `Invoice ${inv.number} is ready. Pay FastQue directly; this app does not take payments.`,
      `/talent/employers/${inv.employerId}?tab=plans`,
      { invoiceId: id },
    );
    return inv;
  }

  adjust(
    user: AuthenticatedUser,
    id: string,
    b: { discountPaise: number; waive: boolean; reason: string },
  ) {
    return this.change(
      user,
      id,
      (_tx, i) => {
        if (!['DRAFT', 'ISSUED'].includes(i.status) || i.payments.length)
          throw invalidState('Only an unpaid invoice can be changed.');
        if (b.discountPaise > i.subtotalPaise)
          throw invalid('The discount is larger than the invoice.');
        return {
          discountPaise: b.discountPaise,
          totalPaise: i.subtotalPaise - b.discountPaise,
          reason: b.reason,
          ...(b.waive ? { status: 'WAIVED' } : {}),
        };
      },
      b.waive ? 'WAIVED' : 'DISCOUNTED',
      b.reason,
    );
  }

  pay(
    user: AuthenticatedUser,
    id: string,
    b: {
      amountPaise: number;
      method: string;
      reference?: string | null;
      receivedOn: string;
    },
  ) {
    return this.change(
      user,
      id,
      async (tx, i) => {
        if (!['ISSUED', 'PARTIALLY_PAID'].includes(i.status))
          throw invalidState('Record payments against an issued invoice.');
        const paid = i.payments.reduce((n, p) => n + p.amountPaise, 0);
        if (b.amountPaise > i.totalPaise - paid)
          throw invalid('That is more than is owed.');
        await tx.talentInvoicePayment.create({
          data: {
            invoiceId: id,
            amountPaise: b.amountPaise,
            method: b.method,
            reference: b.reference || null,
            receivedOn: new Date(b.receivedOn),
            recordedById: user.id,
          },
        });
        return {
          status:
            paid + b.amountPaise >= i.totalPaise ? 'PAID' : 'PARTIALLY_PAID',
        };
      },
      'PAYMENT_RECORDED',
      `${b.amountPaise} ${b.method} ${b.reference ?? ''}`.trim(),
    );
  }

  void(user: AuthenticatedUser, id: string, reason: string) {
    return this.change(
      user,
      id,
      (_tx, i) => {
        if (!['DRAFT', 'ISSUED'].includes(i.status) || i.payments.length)
          throw invalidState('An invoice with payments cannot be voided.');
        return { status: 'VOID', reason };
      },
      'VOIDED',
      reason,
    );
  }
}
