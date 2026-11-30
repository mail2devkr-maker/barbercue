import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { type ConnectConversation, type ConnectMessage } from '@prisma/client';
import {
  extractShiftSuggestion,
  recruitEmploymentTermsSchema,
  recruitShiftTermsSchema,
  termsLine,
  type RecruitTerms,
} from '@barbercue/shared';
import { DbDeadlineSchedulerService } from '../../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { ConnectViewer } from '../connect-access.service';
import {
  ConnectConfigService,
  connectFlag,
  connectNotFound,
} from '../connect-config';
import { ConnectMessagesService } from '../connect-messages.service';
import { ConnectRecruitmentService } from './recruitment.service';

const terms = (kind: string, raw: unknown): RecruitTerms =>
  kind === 'SHIFT'
    ? recruitShiftTermsSchema.parse(raw)
    : recruitEmploymentTermsSchema.parse(raw);

/**
 * Background work and read models for Connect Recruitment: offer expiry, reminders (claimed
 * first so each is sent once), action-extraction suggestions, the terms summary and analytics.
 * Analytics count real rows and events only.
 */
@Injectable()
export class ConnectRecruitmentOpsService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ConnectRecruitmentOpsService.name);
  private unregister: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: ConnectRecruitmentService,
    private readonly messages: ConnectMessagesService,
    private readonly config: ConnectConfigService,
    @Optional() private readonly deadlines?: DbDeadlineSchedulerService,
  ) {}

  onModuleInit() {
    this.messages.onRecruitmentMessage((conv, msg) => this.extract(conv, msg));
    this.unregister =
      this.deadlines?.register({
        name: 'connect-recruitment',
        domain: 'booking',
        nextDueAt: async () => {
          if (!connectFlag('CONNECT_RECRUITMENT_ENABLED')) return null;
          return this.nextDueAt();
        },
        runDue: async () => {
          await this.runDue();
        },
      }) ?? null;
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  private async nextDueAt(): Promise<Date | null> {
    const cfg = (await this.config.get()).recruitment;
    const h = (n: number) => n * 3_600_000;
    const [offer, shift, interview, pay] = await Promise.all([
      this.prisma.connectOffer.findFirst({
        where: { status: { in: ['OPEN', 'AGREED'] }, expiresAt: { not: null } },
        orderBy: { expiresAt: 'asc' },
        select: { expiresAt: true },
      }),
      this.prisma.connectAgreement.findFirst({
        where: {
          status: 'CONFIRMED',
          reminderSentAt: null,
          startsAt: { not: null },
        },
        orderBy: { startsAt: 'asc' },
        select: { startsAt: true },
      }),
      this.prisma.connectInterview.findFirst({
        where: { status: 'CONFIRMED', reminderSentAt: null },
        orderBy: { startsAt: 'asc' },
        select: { startsAt: true },
      }),
      this.prisma.connectAgreement.findFirst({
        where: {
          status: 'COMPLETED',
          paymentConfirmedAt: null,
          paymentReminderSentAt: null,
        },
        orderBy: { completedAt: 'asc' },
        select: { completedAt: true },
      }),
    ]);
    const due = [
      offer?.expiresAt,
      shift?.startsAt
        ? new Date(shift.startsAt.getTime() - h(cfg.shiftReminderHours))
        : null,
      interview?.startsAt
        ? new Date(interview.startsAt.getTime() - h(cfg.interviewReminderHours))
        : null,
      pay?.completedAt
        ? new Date(pay.completedAt.getTime() + h(cfg.paymentReminderHours))
        : null,
    ].filter((d): d is Date => !!d);
    return due.length
      ? new Date(Math.min(...due.map((d) => d.getTime())))
      : null;
  }

  /** Expire offers and send due reminders. Safe to run concurrently: each row is claimed first. */
  async runDue(
    now = new Date(),
  ): Promise<{ expired: number; reminders: number }> {
    const cfg = (await this.config.get()).recruitment;
    let expired = 0;
    let reminders = 0;
    const stale = await this.prisma.connectOffer.findMany({
      where: { status: { in: ['OPEN', 'AGREED'] }, expiresAt: { lte: now } },
      select: { id: true, conversationId: true },
    });
    for (const o of stale) {
      const c = await this.prisma.connectOffer.updateMany({
        where: { id: o.id, status: { in: ['OPEN', 'AGREED'] } },
        data: { status: 'EXPIRED', decidedAt: now },
      });
      if (!c.count) continue;
      expired++;
      await this.core.system(
        { id: o.conversationId },
        'This offer expired without being confirmed.',
        { type: 'SHIFT_OFFER', id: o.id },
        'BOTH',
      );
    }
    const shiftDue = await this.prisma.connectAgreement.findMany({
      where: {
        status: 'CONFIRMED',
        reminderSentAt: null,
        startsAt: {
          gt: now,
          lte: new Date(now.getTime() + cfg.shiftReminderHours * 3_600_000),
        },
      },
    });
    for (const a of shiftDue) {
      const c = await this.prisma.connectAgreement.updateMany({
        where: { id: a.id, reminderSentAt: null },
        data: { reminderSentAt: now },
      });
      if (!c.count) continue;
      reminders++;
      const t = terms(a.kind, a.terms);
      const report =
        t.kind === 'SHIFT' && t.reportingTime
          ? ` Please report by ${t.reportingTime}.`
          : '';
      await this.core.system(
        { id: a.conversationId },
        `Reminder: upcoming shift — ${termsLine(t)}.${report}`,
        { type: 'AGREEMENT', id: a.id, systemType: 'SHIFT_REMINDER' },
        'BOTH',
      );
    }
    const ivDue = await this.prisma.connectInterview.findMany({
      where: {
        status: 'CONFIRMED',
        reminderSentAt: null,
        startsAt: {
          gt: now,
          lte: new Date(now.getTime() + cfg.interviewReminderHours * 3_600_000),
        },
      },
    });
    for (const i of ivDue) {
      const c = await this.prisma.connectInterview.updateMany({
        where: { id: i.id, reminderSentAt: null },
        data: { reminderSentAt: now },
      });
      if (!c.count) continue;
      reminders++;
      await this.core.system(
        { id: i.conversationId },
        `Reminder: interview at ${i.startsAt.toLocaleString('en-IN', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}.`,
        { type: 'INTERVIEW', id: i.id, systemType: 'INTERVIEW_REMINDER' },
        'BOTH',
      );
    }
    const payDue = await this.prisma.connectAgreement.findMany({
      where: {
        status: 'COMPLETED',
        paymentConfirmedAt: null,
        paymentReminderSentAt: null,
        completedAt: {
          lte: new Date(now.getTime() - cfg.paymentReminderHours * 3_600_000),
        },
      },
    });
    for (const a of payDue) {
      const c = await this.prisma.connectAgreement.updateMany({
        where: { id: a.id, paymentReminderSentAt: null },
        data: { paymentReminderSentAt: now },
      });
      if (!c.count) continue;
      reminders++;
      await this.core.system(
        { id: a.conversationId },
        a.paymentMarkedAt
          ? 'Reminder: please confirm whether you received the payment.'
          : 'Reminder: payment for this completed shift has not been marked as paid.',
        { type: 'AGREEMENT', id: a.id, systemType: 'PAYMENT_REMINDER' },
        a.paymentMarkedAt ? 'CUSTOMER' : 'SALON',
      );
    }
    return { expired, reminders };
  }

  // ---------- Action extraction (rules) ----------

  /** A message that reads like a shift proposal becomes a suggestion for the salon side. Nothing is offered. */
  async extract(conv: ConnectConversation, msg: ConnectMessage) {
    if (!connectFlag('CONNECT_AI_ENABLED') || !msg.body) return;
    const s = extractShiftSuggestion(msg.body);
    if (!s) return;
    await this.prisma.connectAiSuggestion.create({
      data: {
        conversationId: conv.id,
        messageId: msg.id,
        forUserSide: 'SALON',
        kind: 'SHIFT_PROPOSAL',
        source: 'RULES',
        payload: s,
      },
    });
  }

  async suggestions(v: ConnectViewer) {
    if (v.side !== 'SALON') return [];
    const rows = await this.prisma.connectAiSuggestion.findMany({
      where: {
        conversationId: v.conv.id,
        status: 'SUGGESTED',
        forUserSide: 'SALON',
      },
      orderBy: { createdAt: 'desc' },
      take: 3,
    });
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      source: r.source,
      payload: r.payload,
      createdAt: r.createdAt.toISOString(),
      note: 'Suggested from the message text by rules. Review and send it as an offer to commit anything.',
    }));
  }

  async dismissSuggestion(v: ConnectViewer, id: string) {
    const r = await this.prisma.connectAiSuggestion.updateMany({
      where: { id, conversationId: v.conv.id, status: 'SUGGESTED' },
      data: {
        status: 'DISMISSED',
        decidedById: v.userId,
        decidedAt: new Date(),
      },
    });
    if (!r.count) throw connectNotFound();
    return { ok: true };
  }

  // ---------- Terms summary ----------

  /** Proposed versus confirmed terms, built from the recorded offers and agreements (not AI text). */
  async summary(v: ConnectViewer) {
    const [offers, interviews] = await Promise.all([
      this.prisma.connectOffer.findMany({
        where: { conversationId: v.conv.id },
        include: {
          revisions: { orderBy: { version: 'desc' }, take: 1 },
          agreement: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.connectInterview.findMany({
        where: { conversationId: v.conv.id },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const confirmed = offers
      .filter((o) => o.agreement && o.agreement.status !== 'CANCELLED')
      .map((o) => ({
        offerId: o.id,
        agreementId: o.agreement!.id,
        version: o.agreement!.version,
        status: o.agreement!.status,
        line: termsLine(terms(o.kind, o.agreement!.terms)),
      }));
    const proposed = offers
      .filter(
        (o) =>
          (o.status === 'OPEN' || o.status === 'AGREED') &&
          (!o.expiresAt || o.expiresAt > new Date()),
      )
      .map((o) => ({
        offerId: o.id,
        version: o.currentVersion,
        status: o.status,
        proposedBy: o.revisions[0]?.proposedBySide ?? null,
        line: o.revisions[0]
          ? termsLine(terms(o.kind, o.revisions[0].terms))
          : '',
      }));
    const closed = offers
      .filter(
        (o) =>
          ['DECLINED', 'WITHDRAWN', 'EXPIRED'].includes(o.status) ||
          (o.expiresAt &&
            o.expiresAt <= new Date() &&
            o.status !== 'CONFIRMED'),
      )
      .map((o) => ({
        offerId: o.id,
        status:
          o.status === 'OPEN' || o.status === 'AGREED' ? 'EXPIRED' : o.status,
      }));
    return {
      confirmed,
      proposed,
      closed,
      interviews: interviews.map((i) => ({
        id: i.id,
        status: i.status,
        startsAt: i.startsAt.toISOString(),
        mode: i.mode,
      })),
      source: 'RECORDS',
      note: 'Built from the offers, agreements and interviews recorded in this conversation. Only "confirmed" items are agreed by both sides.',
    };
  }

  // ---------- Analytics ----------

  async salonAnalytics(salonId: string, userId: string, from: Date, to: Date) {
    await this.core.salonRole(userId, salonId);
    const range = { gte: from, lt: to };
    const conv = { salonId, kind: 'RECRUITMENT' as const };
    const [
      conversations,
      unanswered,
      requests,
      contacted,
      interviews,
      offersSent,
      offersAccepted,
      confirmedShifts,
      hires,
      perPro,
      response,
    ] = await Promise.all([
      this.prisma.connectConversation.count({
        where: { ...conv, createdAt: range },
      }),
      this.prisma.connectConversation.count({
        where: { ...conv, awaiting: 'SALON' },
      }),
      this.prisma.connectConnectionRequest.groupBy({
        by: ['status'],
        where: { salonId, createdAt: range },
        _count: { _all: true },
      }),
      this.prisma.connectConversation.count({
        where: { ...conv, firstSalonReplyAt: range },
      }),
      this.prisma.connectInterview.count({
        where: { salonId, createdAt: range },
      }),
      this.prisma.connectOffer.count({ where: { salonId, createdAt: range } }),
      this.prisma.connectOffer.count({
        where: { salonId, createdAt: range, status: 'CONFIRMED' },
      }),
      this.prisma.connectAgreement.count({
        where: {
          salonId,
          kind: 'SHIFT',
          createdAt: range,
          status: { not: 'CANCELLED' },
        },
      }),
      this.prisma.connectAgreement.count({
        where: {
          salonId,
          kind: 'EMPLOYMENT',
          createdAt: range,
          status: { not: 'CANCELLED' },
        },
      }),
      this.prisma.connectAgreement.groupBy({
        by: ['professionalId'],
        where: { salonId, status: { in: ['CONFIRMED', 'COMPLETED'] } },
        _count: { _all: true },
      }),
      this.prisma.connectConversation.findMany({
        where: {
          ...conv,
          firstCustomerMsgAt: { not: null },
          firstSalonReplyAt: range,
        },
        select: { firstCustomerMsgAt: true, firstSalonReplyAt: true },
      }),
    ]);
    const secs = response
      .map(
        (r) =>
          (r.firstSalonReplyAt!.getTime() - r.firstCustomerMsgAt!.getTime()) /
          1000,
      )
      .filter((s) => s >= 0);
    const req = Object.fromEntries(
      requests.map((r) => [
        r.status === 'IGNORED' ? 'PENDING' : r.status,
        r._count._all,
      ]),
    );
    const hired = perPro.length;
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      conversations,
      connectionRequests: {
        total: requests.reduce((n, r) => n + r._count._all, 0),
        byStatus: req,
      },
      unanswered,
      averageResponseSeconds: secs.length
        ? Math.round(secs.reduce((a, b) => a + b, 0) / secs.length)
        : null,
      professionalsContacted: contacted,
      interviews,
      offersSent,
      offersAccepted,
      confirmedShifts,
      hires,
      conversionRate: offersSent
        ? Math.round((offersAccepted / offersSent) * 1000) / 10
        : null,
      repeatHireRate: hired
        ? Math.round(
            (perPro.filter((p) => p._count._all >= 2).length / hired) * 1000,
          ) / 10
        : null,
    };
  }

  async proAnalytics(userId: string) {
    const [
      views,
      invitations,
      connections,
      pendingOffers,
      confirmed,
      completed,
      upcomingInterviews,
    ] = await Promise.all([
      this.prisma.connectAnalyticsEvent.count({
        where: {
          type: 'REC_PROFILE_VIEW',
          meta: { path: ['professionalId'], equals: userId },
        },
      }),
      this.prisma.connectConnectionRequest.count({
        where: { professionalId: userId },
      }),
      this.prisma.connectConversation.count({
        where: { kind: 'RECRUITMENT', customerId: userId },
      }),
      this.prisma.connectOffer.count({
        where: {
          professionalId: userId,
          status: { in: ['OPEN', 'AGREED'] },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
      }),
      this.prisma.connectAgreement.count({
        where: { professionalId: userId, status: 'CONFIRMED' },
      }),
      this.prisma.connectAgreement.count({
        where: { professionalId: userId, status: 'COMPLETED' },
      }),
      this.prisma.connectInterview.count({
        where: {
          professionalId: userId,
          status: { in: ['PROPOSED', 'CONFIRMED'] },
          startsAt: { gt: new Date() },
        },
      }),
    ]);
    return {
      profileViews: views,
      invitations,
      connections,
      pendingOffers,
      confirmed,
      completed,
      upcomingInterviews,
    };
  }

  async adminOverview(from: Date, to: Date) {
    const range = { gte: from, lt: to };
    const [
      conversations,
      active,
      requests,
      reports,
      flags,
      offers,
      agreements,
      notifications,
    ] = await Promise.all([
      this.prisma.connectConversation.count({
        where: { kind: 'RECRUITMENT', createdAt: range },
      }),
      this.prisma.connectConversation.count({
        where: {
          kind: 'RECRUITMENT',
          lastMessageAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
        },
      }),
      this.prisma.connectConnectionRequest.groupBy({
        by: ['status'],
        where: { createdAt: range },
        _count: { _all: true },
      }),
      this.prisma.connectReport.groupBy({
        by: ['status'],
        where: { createdAt: range, conversation: { kind: 'RECRUITMENT' } },
        _count: { _all: true },
      }),
      this.prisma.connectReport.groupBy({
        by: ['reason'],
        where: { createdAt: range, reporterUserId: 'SYSTEM_RULES' },
        _count: { _all: true },
      }),
      this.prisma.connectOffer.groupBy({
        by: ['status'],
        where: { createdAt: range },
        _count: { _all: true },
      }),
      this.prisma.connectAgreement.groupBy({
        by: ['status'],
        where: { createdAt: range },
        _count: { _all: true },
      }),
      this.prisma.notificationDelivery.groupBy({
        by: ['status'],
        where: { createdAt: range, type: { startsWith: 'connect.' } },
        _count: { _all: true },
      }),
    ]);
    const map = (rows: { _count: { _all: number } }[], key: string) =>
      Object.fromEntries(
        rows.map((r) => [
          (r as unknown as Record<string, string>)[key],
          r._count._all,
        ]),
      );
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      recruitmentConversations: conversations,
      activeLast7Days: active,
      connectionRequests: map(requests, 'status'),
      reports: map(reports, 'status'),
      ruleFlags: map(flags, 'reason'),
      offers: map(offers, 'status'),
      agreements: map(agreements, 'status'),
      notificationDelivery: map(notifications, 'status'),
      flags: {
        recruitment: connectFlag('CONNECT_RECRUITMENT_ENABLED'),
        aiSuggestions: connectFlag('CONNECT_AI_ENABLED'),
        translation: connectFlag('CONNECT_TRANSLATION_ENABLED'),
        location: connectFlag('CONNECT_LOCATION_SHARING_ENABLED'),
        videoInterviews: false,
      },
    };
  }
}
