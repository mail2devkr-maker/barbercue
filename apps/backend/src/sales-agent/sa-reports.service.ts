import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SALES_STATUSES, type SalesPlaybook } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SaChannelsService } from './sa-channels.service';
import { SaConfigService } from './sa-config.service';
import { SaJobsService } from './sa-jobs.service';
import { SaLlmService } from './sa-llm.service';

/** Groups smaller than this are shown, but never used for advice. */
export const ENOUGH = 20;
interface Group {
  name: string;
  contacted: number;
  replied: number;
  ready: number;
  onboarded: number;
}

/** Figures from real records. Practice leads are never counted. */
@Injectable()
export class SaReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: SaConfigService,
    private readonly jobs: SaJobsService,
    private readonly channels: SaChannelsService,
    private readonly llm: SaLlmService,
  ) {}

  async overview() {
    const real = { simulated: false };
    const n = (where: Prisma.SaLeadWhereInput) =>
      this.prisma.saLead.count({ where: { ...real, ...where } });
    const msg = (where: Prisma.SaMessageWhereInput) =>
      this.prisma.saMessage.count({ where: { lead: real, ...where } });
    const state = await this.config.state();
    const [
      byStatus,
      contacted,
      replied,
      interested,
      qualified,
      visits,
      onboarded,
      activated,
      waiting,
      attempted,
      delivered,
      read,
      approvals,
      unanswered,
      spent,
      all,
      playbook,
    ] = await Promise.all([
      this.prisma.saLead.groupBy({ by: ['status'], where: real, _count: true }),
      n({ lastOutboundAt: { not: null } }),
      n({ lastInboundAt: { not: null } }),
      n({ evidence: { some: { factor: 'interest' } } }),
      n({ readyAt: { not: null } }),
      n({ crmMeetingId: { not: null } }),
      n({ onboardedAt: { not: null } }),
      n({ activatedAt: { not: null } }),
      n({ waitingForPerson: true }),
      msg({ direction: 'OUT', sentAt: { not: null } }),
      msg({ direction: 'OUT', deliveredAt: { not: null } }),
      msg({ direction: 'OUT', readAt: { not: null } }),
      msg({ status: 'WAITING' }),
      msg({
        status: 'BLOCKED',
        createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
      }),
      this.config.spent(),
      this.prisma.saUsage.groupBy({
        by: ['kind', 'actual'],
        _sum: { costMicroUsd: true },
      }),
      this.config.playbook(),
    ]);
    const cost = (actual: boolean) =>
      all
        .filter((r) => r.actual === actual)
        .reduce((s, r) => s + Number(r._sum.costMicroUsd ?? 0), 0);
    const total = cost(true) + cost(false);
    return {
      mode: state.mode,
      stopped: state.stopped,
      stoppedReason: state.stoppedReason,
      playbookVersion: playbook.version,
      statuses: Object.fromEntries(
        Object.keys(SALES_STATUSES).map((k) => [
          k,
          byStatus.find((r) => r.status === k)?._count ?? 0,
        ]),
      ),
      total: byStatus.reduce((s, r) => s + r._count, 0),
      contacted,
      replied,
      interested,
      qualified,
      visits,
      onboarded,
      activated,
      waiting,
      approvals,
      blockedWeek: unanswered,
      messages: { sent: attempted, delivered, read },
      cost: {
        todayMicroUsd: spent.today,
        monthMicroUsd: spent.month,
        actualMicroUsd: cost(true),
        estimatedMicroUsd: cost(false),
        perQualified: qualified ? total / qualified : null,
        perOnboarded: onboarded ? total / onboarded : null,
      },
    };
  }

  private groups(by: Prisma.Sql, days: number): Promise<Group[]> {
    const since = new Date(Date.now() - days * 86_400_000);
    return this.prisma.$queryRaw<Group[]>(Prisma.sql`
      SELECT ${by} AS "name", count(*)::int AS "contacted", count(*) FILTER (WHERE l."lastInboundAt" IS NOT NULL)::int AS "replied",
        count(*) FILTER (WHERE l."readyAt" IS NOT NULL)::int AS "ready", count(*) FILTER (WHERE l."onboardedAt" IS NOT NULL)::int AS "onboarded"
      FROM "sa_leads" l WHERE l."simulated" = false AND (l."lastOutboundAt" IS NOT NULL OR l."lastInboundAt" IS NOT NULL) AND l."createdAt" >= ${since}
      GROUP BY 1 HAVING ${by} IS NOT NULL ORDER BY 2 DESC LIMIT 30`);
  }
  async analytics(days: number) {
    const since = new Date(Date.now() - days * 86_400_000);
    const [
      city,
      segment,
      language,
      source,
      variant,
      objections,
      stages,
      reasons,
      outcomes,
      hours,
      employees,
    ] = await Promise.all([
      this.groups(Prisma.sql`l."city"`, days),
      this.groups(Prisma.sql`l."segment"`, days),
      this.groups(Prisma.sql`l."language"`, days),
      this.groups(Prisma.sql`l."source"`, days),
      this.groups(Prisma.sql`l."variant"`, days),
      this.prisma.$queryRaw<
        Array<{ key: string; raised: number; settled: number; lost: number }>
      >(Prisma.sql`
        SELECT o."key", count(*)::int AS "raised", count(*) FILTER (WHERE o."status" = 'RESOLVED')::int AS "settled", count(*) FILTER (WHERE l."status" IN ('REJECTED', 'LOST', 'OPTED_OUT'))::int AS "lost"
        FROM "sa_objections" o JOIN "sa_leads" l ON l."id" = o."leadId" WHERE l."simulated" = false AND o."createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 40`),
      this.prisma.saLead.groupBy({
        by: ['stage'],
        where: {
          simulated: false,
          lastInboundAt: { not: null },
          status: { in: ['REJECTED', 'LOST', 'IN_CONVERSATION'] },
          createdAt: { gte: since },
        },
        _count: true,
      }),
      this.prisma.saLead.groupBy({
        by: ['status', 'statusReason'],
        where: {
          simulated: false,
          status: { in: ['REJECTED', 'LOST', 'OPTED_OUT', 'INVALID_CONTACT'] },
          createdAt: { gte: since },
          NOT: { statusReason: { startsWith: 'Wrote:' } },
        },
        _count: true,
        orderBy: { _count: { status: 'desc' } },
        take: 20,
      }),
      this.prisma.saLead.groupBy({
        by: ['outcome'],
        where: {
          simulated: false,
          outcome: { not: null },
          createdAt: { gte: since },
        },
        _count: true,
      }),
      this.prisma.$queryRaw<
        Array<{ hour: number; sent: number; answered: number }>
      >(Prisma.sql`
        SELECT extract(hour FROM m."sentAt" AT TIME ZONE 'Asia/Kolkata')::int AS "hour", count(*)::int AS "sent",
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "sa_messages" r WHERE r."leadId" = m."leadId" AND r."direction" = 'IN' AND r."createdAt" > m."sentAt" AND r."createdAt" < m."sentAt" + interval '24 hours'))::int AS "answered"
        FROM "sa_messages" m WHERE m."direction" = 'OUT' AND m."purpose" IN ('FIRST', 'FOLLOW_UP') AND m."sentAt" >= ${since} GROUP BY 1 ORDER BY 1`),
      this.prisma.$queryRaw<
        Array<{
          name: string;
          leads: number;
          accepted: number;
          done: number;
          onboarded: number;
        }>
      >(Prisma.sql`
        SELECT e."fullName" AS "name", count(*)::int AS "leads", count(l."acceptedAt")::int AS "accepted", count(l."outcome")::int AS "done", count(l."onboardedAt")::int AS "onboarded"
        FROM "sa_leads" l JOIN "employee_profiles" e ON e."id" = l."assignedEmployeeId" WHERE l."simulated" = false AND l."createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 50`),
    ]);
    const { settings } = await this.config.state();
    const { content } = await this.config.playbook();
    const data = {
      days,
      city,
      segment,
      language,
      source,
      variant,
      objections,
      stages: stages.map((r) => ({ stage: r.stage, count: r._count })),
      reasons: reasons.map((r) => ({
        status: r.status,
        reason: r.statusReason,
        count: r._count,
      })),
      outcomes: outcomes.map((r) => ({ outcome: r.outcome, count: r._count })),
      hours,
      employees,
      enough: ENOUGH,
    };
    return {
      ...data,
      advice: settings.features.optimization ? advice(data, content) : [],
    };
  }

  async health() {
    const state = await this.config.state();
    const w = this.channels.whatsappProblem();
    const phone =
      !w && this.channels.wa!.name === 'meta'
        ? await this.channels.wa!.phone(this.channels.creds()).catch(() => null)
        : null;
    const [dead, pending, failed, last] = await Promise.all([
      this.jobs.dead(),
      this.prisma.saJob.count({ where: { status: 'PENDING' } }),
      this.prisma.saMessage.count({
        where: {
          status: 'FAILED',
          createdAt: { gte: new Date(Date.now() - 86_400_000) },
        },
      }),
      this.prisma.saMessage.findFirst({
        where: {
          direction: 'IN',
          channel: 'WHATSAPP',
          lead: { simulated: false },
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);
    return {
      channels: this.channels.health(),
      whatsapp: {
        quality: phone?.quality ?? null,
        name: phone?.verifiedName ?? null,
        lastMessageAt: last?.createdAt ?? null,
      },
      model: this.llm.health(),
      checks: await this.config.goLive(w),
      mode: state.mode,
      jobs: { pending, dead },
      failedToday: failed,
    };
  }
  events = (type?: string) =>
    this.prisma.saEvent.findMany({
      where: type ? { type } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
}

const share = (a: number, b: number) => Math.round((100 * a) / Math.max(1, b));
/**
 * Suggestions for a person to read. Each names its numbers; groups under 20 are ignored, and nothing
 * is ever changed by itself: a new wording goes through draft, practice test, approval and release.
 */
export function advice(
  d: {
    city: Group[];
    segment: Group[];
    language: Group[];
    variant: Group[];
    objections: Array<{
      key: string;
      raised: number;
      settled: number;
      lost: number;
    }>;
    hours: Array<{ hour: number; sent: number; answered: number }>;
    enough: number;
  },
  pb: SalesPlaybook,
): Array<{ area: string; text: string }> {
  const out: Array<{ area: string; text: string }> = [];
  const compare = (
    area: string,
    rows: Group[],
    tip: (best: Group, worst: Group) => string,
  ) => {
    const big = rows
      .filter((r) => r.contacted >= d.enough)
      .sort((a, b) => b.replied / b.contacted - a.replied / a.contacted);
    const [best, worst] = [big[0], big[big.length - 1]];
    // At least 10 points apart, otherwise it is most likely chance.
    if (
      big.length > 1 &&
      share(best.replied, best.contacted) -
        share(worst.replied, worst.contacted) >=
        10
    )
      out.push({
        area,
        text: `${tip(best, worst)} (${share(best.replied, best.contacted)}% of ${best.contacted} answered, against ${share(worst.replied, worst.contacted)}% of ${worst.contacted}).`,
      });
  };
  compare(
    'First message',
    d.variant,
    (a, b) => `"${a.name}" gets more answers than "${b.name}"`,
  );
  compare(
    'City',
    d.city,
    (a, b) => `${a.name} answers more often than ${b.name}`,
  );
  compare(
    'Kind of salon',
    d.segment,
    (a, b) => `${a.name} answers more often than ${b.name}`,
  );
  compare(
    'Language',
    d.language,
    (a, b) => `${a.name} gets more answers than ${b.name}`,
  );
  for (const o of d.objections
    .filter((x) => x.raised >= d.enough && share(x.settled, x.raised) < 30)
    .slice(0, 3))
    out.push({
      area: 'Objection',
      text: `"${pb.objections.find((x) => x.key === o.key)?.concern ?? o.key}" came up ${o.raised} times and was settled in ${share(o.settled, o.raised)}%. Its answer in the playbook could be better.`,
    });
  const h = d.hours
    .filter((x) => x.sent >= d.enough)
    .sort((a, b) => b.answered / b.sent - a.answered / a.sent);
  if (
    h.length > 1 &&
    share(h[0].answered, h[0].sent) -
      share(h[h.length - 1].answered, h[h.length - 1].sent) >=
      10
  )
    out.push({
      area: 'Time',
      text: `Messages at ${h[0].hour}:00 are answered most often (${share(h[0].answered, h[0].sent)}% of ${h[0].sent}).`,
    });
  return out;
}
