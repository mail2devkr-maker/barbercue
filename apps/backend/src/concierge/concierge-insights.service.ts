import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { normalizeText } from '../assistant/assistant-parser';
import { PrismaService } from '../prisma/prisma.service';
import { ConciergeAgentService } from './concierge-agent.service';
import {
  cgNotFound,
  conciergeFlags,
  ConciergeConfigService,
} from './concierge-config.service';
import { ConciergeConversationsService } from './concierge-conversations.service';
import { ConciergeJobsService } from './concierge-jobs.service';

/** Numbers for the salon and for FastQue. Booked value, completed value and money received are never mixed. */
@Injectable()
export class ConciergeInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConciergeConfigService,
    private readonly chats: ConciergeConversationsService,
    private readonly agent: ConciergeAgentService,
    private readonly jobs: ConciergeJobsService,
  ) {}

  private async core(salonId: string | null, days: number) {
    const from = new Date(Date.now() - days * 86_400_000);
    const since = { ...(salonId ? { salonId } : {}), createdAt: { gte: from } };
    // Someone who only opened the window has not asked anything.
    const talked: Prisma.CgConversationWhereInput = {
      ...since,
      messages: { some: { author: 'CUSTOMER' } },
    };
    const [
      byChannel,
      people,
      made,
      rejected,
      refused,
      tools,
      ratings,
      unanswered,
      waits,
      failedSends,
    ] = await Promise.all([
      this.prisma.cgConversation.groupBy({
        by: ['channel'],
        where: talked,
        _count: true,
      }),
      this.prisma.cgConversation.count({
        where: {
          ...talked,
          OR: [{ stateById: { not: null } }, { humanReason: { not: null } }],
        },
      }),
      this.prisma.cgBooking.findMany({
        where: since,
        select: {
          bookingId: true,
          queueEntryId: true,
          conversationId: true,
          channel: true,
          valuePaise: true,
          upsellPaise: true,
        },
      }),
      this.prisma.cgAudit.count({
        where: { ...since, type: 'REPLY_REJECTED' },
      }),
      this.prisma.cgToolCall.groupBy({
        by: ['outcome'],
        where: { ...since, tool: { startsWith: 'commit_' }, ok: false },
        _count: true,
      }),
      this.prisma.cgToolCall.count({
        where: { ...since, tool: 'propose_booking', ok: true },
      }),
      this.prisma.cgFeedback.aggregate({
        where: since,
        _avg: { rating: true },
        _count: true,
      }),
      this.prisma.cgConversation.count({
        where: { ...since, needsHuman: true },
      }),
      this.prisma.cgWait.count({ where: since }),
      this.prisma.cgMessage.count({
        where: {
          status: 'FAILED',
          createdAt: { gte: from },
          ...(salonId ? { conversation: { salonId } } : {}),
        },
      }),
    ]);
    const ids = made.flatMap((m) => m.bookingId ?? []);
    const [status, services, invoices, online] = await Promise.all([
      this.prisma.booking.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true },
      }),
      this.prisma.bookingService.groupBy({
        by: ['serviceName'],
        where: { bookingId: { in: ids } },
        _count: { _all: true },
        orderBy: { _count: { serviceName: 'desc' } },
        take: 5,
      }),
      this.prisma.invoicePayment.findMany({
        where: { invoice: { bookingId: { in: ids }, status: 'ISSUED' } },
        select: { kind: true, amount: true },
      }),
      this.prisma.payment.aggregate({
        where: { bookingId: { in: ids }, status: 'SUCCESS' },
        _sum: { amount: true },
      }),
    ]);
    const st = new Map(status.map((s) => [s.id, s.status]));
    const sum = (
      ok: (s: string | undefined) => boolean,
      f: 'valuePaise' | 'upsellPaise' = 'valuePaise',
    ) =>
      made
        .filter((m) => m.bookingId && ok(st.get(m.bookingId)))
        .reduce((n, m) => n + m[f], 0);
    const live = (s?: string) => ['CONFIRMED', 'COMPLETED'].includes(s ?? '');
    const done = (s?: string) => s === 'COMPLETED';
    const total = byChannel.reduce((n, c) => n + c._count, 0);
    const converted = new Set(made.map((m) => m.conversationId)).size;
    return {
      days,
      conversations: total,
      byChannel: Object.fromEntries(
        byChannel.map((c) => [c.channel, c._count]),
      ),
      handedOver: people,
      waitingNow: unanswered,
      bookings: ids.length,
      queueJoins: made.filter((m) => m.queueEntryId).length,
      conversionPercent: total
        ? Math.round((converted / total) * 1000) / 10
        : null,
      bookedValuePaise: sum(live),
      completedValuePaise: sum(done),
      upsellCompletedPaise: sum(done, 'upsellPaise'),
      // Money the salon recorded or that came through FastQue Pay for these bookings.
      receivedPaise:
        Math.round(
          invoices.reduce(
            (n, p) =>
              n +
              (String(p.kind).includes('REFUND') ? -1 : 1) * Number(p.amount),
            0,
          ) * 100,
        ) || Math.round(Number(online._sum.amount ?? 0) * 100),
      cancelled: made.filter(
        (m) =>
          m.bookingId &&
          ['CANCELLED', 'EXPIRED'].includes(st.get(m.bookingId) ?? ''),
      ).length,
      missed: {
        offeredNotBooked: Math.max(0, tools - ids.length),
        waitingForATime: waits,
      },
      popularServices: services.map((s) => ({
        name: s.serviceName,
        count: s._count._all,
      })),
      rating: ratings._avg.rating
        ? Math.round(ratings._avg.rating * 10) / 10
        : null,
      ratings: ratings._count,
      safety: {
        repliesBlocked: rejected,
        failedChanges: refused.map((r) => ({
          reason: r.outcome,
          count: r._count,
        })),
        failedSends,
      },
    };
  }

  async owner(salonId: string, days: number) {
    const min = (await this.config.config()).minPopularityCustomers;
    const [core, month, styles] = await Promise.all([
      this.core(salonId, days),
      this.chats.month(salonId),
      this.agent.styleCounts(salonId, min),
    ]);
    return {
      ...core,
      month,
      trendingStyles: [...styles]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, customers]) => ({ name, customers })),
      minStyleCustomers: min,
    };
  }

  async admin(days: number) {
    const from = new Date(Date.now() - days * 86_400_000);
    const [
      core,
      enabled,
      accounts,
      usage,
      wa,
      unpriced,
      bySalon,
      dead,
      replies,
      dup,
    ] = await Promise.all([
      this.core(null, days),
      this.prisma.cgSalonSettings.count({ where: { enabled: true } }),
      this.prisma.cgWaAccount.groupBy({ by: ['status'], _count: true }),
      this.prisma.cgUsage.groupBy({
        by: ['provider', 'model'],
        where: { kind: 'MODEL', createdAt: { gte: from } },
        _count: true,
        _sum: { inputTokens: true, outputTokens: true, costMicroUsd: true },
      }),
      this.prisma.cgUsage.aggregate({
        where: { kind: 'WHATSAPP', createdAt: { gte: from } },
        _sum: { costPaise: true },
        _count: true,
      }),
      this.prisma.cgUsage.count({
        where: { kind: 'WHATSAPP', costPaise: null, createdAt: { gte: from } },
      }),
      this.prisma.cgConversation.groupBy({
        by: ['salonId'],
        where: {
          createdAt: { gte: from },
          salonId: { not: null },
          messages: { some: { author: 'CUSTOMER' } },
        },
        _count: { _all: true },
        orderBy: { _count: { salonId: 'desc' } },
        take: 20,
      }),
      this.jobs.dead(),
      this.prisma.cgUsage.count({
        where: { kind: 'REPLY', createdAt: { gte: from } },
      }),
      this.prisma.cgAudit.groupBy({
        by: ['type'],
        where: { createdAt: { gte: from } },
        _count: true,
      }),
    ]);
    const cfg = await this.config.config();
    const salons = await this.prisma.salon.findMany({
      where: { id: { in: bySalon.flatMap((s) => s.salonId ?? []) } },
      select: { id: true, name: true, city: { select: { name: true } } },
    });
    const modelPaise = usage.reduce(
      (n, u) =>
        n + (Number(u._sum.costMicroUsd ?? 0) / 1e6) * cfg.usdToInr * 100,
      0,
    );
    const waPaise = Number(wa._sum.costPaise ?? 0);
    const rows = bySalon.map((s) => {
      const x = salons.find((y) => y.id === s.salonId);
      return {
        salonId: s.salonId,
        name: x?.name ?? '?',
        city: x?.city.name ?? '?',
        conversations: s._count._all,
      };
    });
    const cities = new Map<string, number>();
    for (const r of rows)
      cities.set(r.city, (cities.get(r.city) ?? 0) + r.conversations);
    return {
      ...core,
      flags: conciergeFlags(),
      config: cfg,
      salonsOn: enabled,
      whatsapp: Object.fromEntries(accounts.map((a) => [a.status, a._count])),
      replies,
      models: usage.map((u) => ({
        provider: u.provider,
        model: u.model,
        calls: u._count,
        inputTokens: u._sum.inputTokens ?? 0,
        outputTokens: u._sum.outputTokens ?? 0,
        usd: Number(u._sum.costMicroUsd ?? 0) / 1e6,
      })),
      cost: {
        modelPaise: Math.round(modelPaise),
        whatsappPaise: Math.round(waPaise),
        whatsappMessages: wa._count,
        whatsappUnpriced: unpriced,
        perBookingPaise: core.bookings
          ? Math.round((modelPaise + waPaise) / core.bookings)
          : null,
      },
      topSalons: rows,
      cities: [...cities].map(([name, conversations]) => ({
        name,
        conversations,
      })),
      deadJobs: dead,
      events: Object.fromEntries(dup.map((d) => [d.type, d._count])),
    };
  }

  /**
   * What customers asked in the last 30 days and the assistant could not answer, once per question.
   * The owner's answer is used from the next message on; a question that now has one drops out.
   */
  async unanswered(salonId: string) {
    const rows = await this.prisma.cgAudit.findMany({
      where: {
        salonId,
        type: 'UNANSWERED',
        createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const messages = await this.prisma.cgMessage.findMany({
      where: {
        id: {
          in: rows.map((r) => (r.detail as { messageId: string }).messageId),
        },
        conversation: { salonId },
      },
      select: { id: true, text: true },
      orderBy: { createdAt: 'desc' },
    });
    const seen = new Map<
      string,
      { id: string; question: string; times: number }
    >();
    for (const m of messages) {
      const key = normalizeText(m.text);
      // Too short to be a question, or carrying somebody's number or address.
      if (key.length < 6 || /\d{6,}|@/.test(m.text)) continue;
      const at = seen.get(key);
      if (at) at.times += 1;
      else
        seen.set(key, { id: m.id, question: m.text.slice(0, 200), times: 1 });
    }
    const answered = new Set(
      (
        await this.prisma.cgFaq.findMany({
          where: { salonId },
          select: { question: true },
        })
      ).map((f) => normalizeText(f.question)),
    );
    return [...seen]
      .filter(([k]) => !answered.has(k))
      .map(([, v]) => v)
      .sort((x, y) => y.times - x.times)
      .slice(0, 20);
  }

  async dropUnanswered(salonId: string, messageId: string) {
    const m = await this.prisma.cgMessage.findFirst({
      where: { id: messageId, conversation: { salonId } },
      select: { text: true },
    });
    if (!m) throw cgNotFound();
    const key = normalizeText(m.text);
    const rows = await this.prisma.cgAudit.findMany({
      where: { salonId, type: 'UNANSWERED' },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const idOf = (r: (typeof rows)[number]) =>
      (r.detail as { messageId: string }).messageId;
    const same = new Set(
      (
        await this.prisma.cgMessage.findMany({
          where: { id: { in: rows.map(idOf) } },
          select: { id: true, text: true },
        })
      )
        .filter((x) => normalizeText(x.text) === key)
        .map((x) => x.id),
    );
    await this.prisma.cgAudit.deleteMany({
      where: {
        id: { in: rows.filter((r) => same.has(idOf(r))).map((r) => r.id) },
      },
    });
    return { ok: true };
  }
}
