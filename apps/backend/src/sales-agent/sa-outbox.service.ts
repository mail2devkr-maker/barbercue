import { Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma, type SaLead, type SaMessage } from '@prisma/client';
import {
  SALES_CHANNEL_FEATURE,
  SALES_CLOSED,
  type SalesChannel,
  type SalesStatus,
} from '@barbercue/shared';
import { PermanentJobError } from '../concierge/concierge-jobs.service';
import { WaError, type WaPayload } from '../concierge/whatsapp/wa-provider';
import { indiaDay, indiaDayStart } from '../growth/growth-support';
import { PrismaService } from '../prisma/prisma.service';
import { SaChannelsService, testLock } from './sa-channels.service';
import { SaConfigService, type SaState } from './sa-config.service';
import { RunLaterError, SaJobsService } from './sa-jobs.service';
import { SaLeadsService } from './sa-leads.service';
import { isMobile, json, nextOpen, saFail } from './sa-support';

export type Purpose = 'FIRST' | 'FOLLOW_UP' | 'REPLY';
export interface NewMessage {
  channel: SalesChannel;
  purpose: Purpose;
  text: string;
  author?: 'AI' | 'HUMAN';
  authorUserId?: string | null;
  payload?: WaPayload | null;
  kind?: string;
  template?: string | null;
  campaignId?: string | null;
  act?: string | null;
  usedModel?: boolean;
}
/** `at`: possible again then. Without it the message is dropped for good. */
export interface Block {
  code: string;
  reason: string;
  at?: Date;
}
const DAY = 86_400_000;
const micro = (usd: number | null) => Math.round((usd ?? 0) * 1e6);

/**
 * The one door out. Every message, whoever wrote it, is stored first and checked again at the moment of
 * sending: stop button, switches, mode, stop requests, permission or open 24-hour window, hours,
 * limits, money. A switch turned off therefore also stops what is already waiting.
 */
@Injectable()
export class SaOutboxService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: SaConfigService,
    private readonly jobs: SaJobsService,
    private readonly leads: SaLeadsService,
    private readonly channels: SaChannelsService,
  ) {}
  onModuleInit() {
    this.jobs.on<{ id: string }>('SEND', (p) => this.send(p.id));
  }

  /** Stores a message. In simulation, and for practice leads, it is only shown on the screen. */
  async queue(lead: SaLead, m: NewMessage): Promise<SaMessage> {
    const state = await this.config.state();
    const outreach = m.purpose !== 'REPLY';
    const status =
      lead.simulated || state.mode === 'SIMULATION'
        ? 'SIMULATED'
        : outreach && state.mode === 'APPROVAL'
          ? 'WAITING'
          : 'QUEUED';
    const row = await this.prisma.saMessage.create({
      data: {
        leadId: lead.id,
        campaignId: m.campaignId ?? null,
        channel: m.channel,
        direction: 'OUT',
        author: m.author ?? 'AI',
        authorUserId: m.authorUserId ?? null,
        purpose: m.purpose,
        kind: m.kind ?? 'text',
        text: m.text.slice(0, 4000),
        payload: m.payload ? json(m.payload) : undefined,
        template: m.template ?? null,
        act: m.act?.slice(0, 24) ?? null,
        usedModel: m.usedModel ?? false,
        status,
      },
    });
    if (status === 'QUEUED') await this.dispatch(row);
    return row;
  }
  private dispatch(
    m: Pick<SaMessage, 'id' | 'leadId' | 'purpose' | 'authorUserId'>,
  ) {
    // Outreach goes one at a time, so daily limits and budgets can never be passed by a race.
    return this.jobs.add({
      kind: 'SEND',
      key: `send:${m.id}:${m.authorUserId ? 'ok' : 'auto'}`,
      payload: { id: m.id },
      order: m.purpose === 'REPLY' ? `out:${m.leadId}` : 'outreach',
    });
  }

  waiting = () =>
    this.prisma.saMessage.findMany({
      where: { status: 'WAITING' },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        lead: {
          select: {
            id: true,
            name: true,
            city: true,
            score: true,
            status: true,
          },
        },
        campaign: { select: { name: true } },
      },
    });
  async approve(ids: string[], approve: boolean, actorUserId: string) {
    let done = 0;
    for (const id of ids) {
      const r = await this.prisma.saMessage.updateMany({
        where: { id, status: 'WAITING' },
        data: approve
          ? { status: 'QUEUED', authorUserId: actorUserId }
          : { status: 'CANCELLED', error: 'Not approved' },
      });
      if (!r.count) continue;
      done++;
      if (approve)
        await this.dispatch(
          await this.prisma.saMessage.findUniqueOrThrow({ where: { id } }),
        );
    }
    if (done)
      await this.config.event(
        'APPROVAL',
        `${done} messages ${approve ? 'approved' : 'refused'}`,
        { actorUserId, data: { ids } },
      );
    return { done };
  }

  // ---------- The check ----------

  async check(
    lead: SaLead,
    m: Pick<
      SaMessage,
      | 'channel'
      | 'purpose'
      | 'author'
      | 'template'
      | 'campaignId'
      | 'act'
      | 'text'
    >,
    state: SaState,
    now = new Date(),
  ): Promise<Block | null> {
    const s = state.settings;
    const no = (code: string, reason: string, at?: Date): Block => ({
      code,
      reason,
      at,
    });
    const channel = m.channel as SalesChannel;
    const outreach = m.purpose !== 'REPLY';
    if (lead.simulated)
      return no('SIMULATED', 'Practice leads are never messaged');
    if (state.stopped) return no('STOPPED', 'The agent is stopped');
    if (state.mode === 'SIMULATION')
      return no('SIMULATION', 'Simulation: nothing is sent');
    if (!s.features.master && m.author !== 'HUMAN')
      return no('MASTER', 'The AI Sales Agent is switched off');
    if (!s.features[SALES_CHANNEL_FEATURE[channel]])
      return no('CHANNEL', `${channel} is switched off`);
    // One last "we will not write again" may go out; after that, silence.
    const goodbye = m.act === 'STOP' || m.act === 'WRONG' || m.act === 'REJECT';
    if (!goodbye) {
      if (
        lead.status === 'OPTED_OUT' ||
        (await this.leads.suppressed(lead.phone))
      )
        return no('OPTED_OUT', 'The owner asked us to stop');
      if (outreach && SALES_CLOSED.includes(lead.status as SalesStatus))
        return no('CLOSED', `This lead is closed (${lead.status})`);
    }
    if (
      lead.humanControl &&
      m.author === 'AI' &&
      !goodbye &&
      m.act !== 'HANDOVER' &&
      m.act !== 'DONE'
    )
      return no('PERSON', 'A salesperson is talking to this owner');
    if (channel !== 'EMAIL' && channel !== 'INSTAGRAM' && !isMobile(lead.phone))
      return no('CONTACT', 'No Indian mobile number');
    const locked = testLock(
      channel === 'EMAIL' || channel === 'INSTAGRAM' ? null : lead.phone,
    );
    if (locked) return no('TEST_LOCK', locked);
    const limit = s.channels[channel];
    const today = indiaDayStart(indiaDay(now));
    const tomorrow = new Date(today.getTime() + DAY + s.startHour * 3600_000);
    const sentToday = (where: Prisma.SaMessageWhereInput) =>
      this.prisma.saMessage.count({
        where: { direction: 'OUT', sentAt: { gte: today }, ...where },
      });
    if (!outreach) {
      if (channel === 'WHATSAPP' || channel === 'INSTAGRAM') {
        const open =
          lead.lastInboundAt &&
          now.getTime() - lead.lastInboundAt.getTime() < DAY - 60_000;
        if (!open)
          return no(
            'WINDOW',
            'More than 24 hours since the owner wrote: only an approved template may be sent',
          );
      }
      if (
        m.author === 'AI' &&
        (await sentToday({ leadId: lead.id, author: 'AI' })) >=
          s.maxRepliesPerDay
      )
        return no('REPLIES', 'Too many replies to this owner today');
    } else {
      const consent = await this.leads.activeConsent(lead.id, channel, now);
      if (!consent)
        return no('CONSENT', 'No valid permission for this channel');
      const later = nextOpen(now, s.startHour, s.endHour);
      if (later) return no('HOURS', 'Outside working hours', later);
      if (
        s.pausedCities.some((c) => c.toLowerCase() === lead.city?.toLowerCase())
      )
        return no('CITY', 'Outreach is paused in this city');
      if (m.purpose === 'FOLLOW_UP' && !s.features.followUps)
        return no('FOLLOW_UPS', 'Automatic follow-ups are switched off');
      if (lead.attempts >= s.maxAttempts)
        return no('ATTEMPTS', 'The highest number of tries is reached');
      const wait = lead.lastOutboundAt
        ? lead.lastOutboundAt.getTime() + s.minHoursBetween * 3600_000
        : 0;
      if (wait > now.getTime())
        return no(
          'TOO_SOON',
          'Too soon after the last message',
          new Date(wait),
        );
      if (
        m.purpose === 'FOLLOW_UP' &&
        lead.lastInboundAt &&
        now.getTime() - lead.lastInboundAt.getTime() < 12 * 3600_000
      )
        return no('ANSWERED', 'The owner just wrote');
      if (channel === 'WHATSAPP') {
        const t = m.template
          ? await this.prisma.saTemplate.findFirst({
              where: { name: m.template, language: lead.language },
            })
          : null;
        if (!t) return no('TEMPLATE', 'No WhatsApp template in this language');
        if (t.status !== 'APPROVED')
          return no(
            'TEMPLATE',
            `Meta has not approved the template "${t.name}"`,
          );
        if (t.category !== 'MARKETING')
          return no(
            'TEMPLATE',
            `The template "${t.name}" is not a marketing template`,
          );
      }
      if (
        (await sentToday({ purpose: { in: ['FIRST', 'FOLLOW_UP'] } })) >=
        s.dailyFirstMessages
      )
        return no(
          'DAILY',
          "Today's number of outreach messages is reached",
          tomorrow,
        );
      const cost = channel === 'WHATSAPP' ? micro(s.whatsappMarketingUsd) : 0;
      if (channel === 'WHATSAPP' && s.whatsappMarketingUsd === null)
        return no('PRICE', 'The price per marketing message is not entered');
      const money = await this.config.budgetProblem(cost, s);
      if (money) return no('BUDGET', money, tomorrow);
      if (
        (await this.config.spent({ channel }, now)).today + cost >
        limit.dailyBudgetUsd * 1e6
      )
        return no(
          'BUDGET',
          `Today's limit for ${channel} is reached`,
          tomorrow,
        );
      if (m.campaignId) {
        const c = await this.prisma.saCampaign.findUnique({
          where: { id: m.campaignId },
        });
        if (!c || c.status !== 'RUNNING' || c.startsAt > now || c.endsAt <= now)
          return no('CAMPAIGN', 'The campaign is not running');
        if (
          (await sentToday({
            campaignId: c.id,
            purpose: { in: ['FIRST', 'FOLLOW_UP'] },
          })) >= c.dailyLimit
        )
          return no(
            'DAILY',
            "The campaign's daily number is reached",
            tomorrow,
          );
        const total = Number(
          (
            await this.prisma.saUsage.aggregate({
              _sum: { costMicroUsd: true },
              where: { campaignId: c.id },
            })
          )._sum.costMicroUsd ?? 0,
        );
        if (total + cost > c.budgetUsd * 1e6)
          return no('BUDGET', "The campaign's budget is used");
        if (
          (await this.config.spent({ campaignId: c.id }, now)).month + cost >
          c.monthlyBudgetUsd * 1e6
        )
          return no('BUDGET', "The campaign's monthly budget is used");
      } else if (m.author === 'AI' && m.purpose === 'FIRST')
        return no('CAMPAIGN', 'First messages belong to an approved campaign');
      if (
        channel === 'VOICE' &&
        (await sentToday({ channel: 'VOICE' })) >= s.maxDailyCalls
      )
        return no('DAILY', "Today's number of calls is reached", tomorrow);
    }
    if ((await sentToday({ channel })) >= limit.dailyMessages)
      return no(
        'DAILY',
        `Today's number of ${channel} messages is reached`,
        outreach ? tomorrow : undefined,
      );
    return null;
  }

  // ---------- Sending ----------

  async send(id: string) {
    const m = await this.prisma.saMessage.findUnique({
      where: { id },
      include: { lead: true },
    });
    if (!m) return;
    if (m.status === 'SENDING') {
      // The server stopped in the middle. Nobody knows whether it went out, so it is not sent twice.
      await this.prisma.saMessage.update({
        where: { id },
        data: { status: 'FAILED', error: 'Not known whether it was sent' },
      });
      return;
    }
    if (m.status !== 'QUEUED') return;
    const state = await this.config.state();
    if (state.mode === 'APPROVAL' && m.purpose !== 'REPLY' && !m.authorUserId) {
      // Queued while the agent was autonomous: now it waits for a person like the others.
      await this.prisma.saMessage.updateMany({
        where: { id, status: 'QUEUED' },
        data: { status: 'WAITING' },
      });
      return;
    }
    const block = await this.check(m.lead, m, state);
    if (block?.at) throw new RunLaterError(block.at, block.reason);
    if (block) {
      await this.prisma.saMessage.updateMany({
        where: { id, status: 'QUEUED' },
        data: { status: 'BLOCKED', error: block.reason.slice(0, 300) },
      });
      return;
    }
    const mine = await this.prisma.saMessage.updateMany({
      where: { id, status: 'QUEUED' },
      data: { status: 'SENDING' },
    });
    if (!mine.count) return;
    let externalId: string;
    try {
      externalId = await this.channels.send(m.channel as SalesChannel, {
        leadId: m.leadId,
        to: { phone: m.lead.phone, email: m.lead.email, instagram: null },
        text: m.text,
        payload: m.payload as WaPayload | null,
        template: m.template,
        maxSeconds: state.settings.maxCallSeconds,
      });
    } catch (e) {
      // A lost connection may still have delivered it: an advert is never risked twice, an answer is.
      const unsure =
        m.purpose !== 'REPLY' && e instanceof WaError && e.code === null;
      const retry =
        !(e instanceof PermanentJobError) &&
        !(e instanceof WaError && !e.retry) &&
        !unsure;
      const error = e instanceof Error ? e.message.slice(0, 300) : 'error';
      await this.prisma.saMessage.update({
        where: { id },
        data: retry ? { status: 'QUEUED', error } : { status: 'FAILED', error },
      });
      if (retry) throw e;
      await this.failure(m.lead, e instanceof WaError ? e.code : null);
      return;
    }
    const now = new Date();
    const outreach = m.purpose !== 'REPLY';
    await this.prisma.$transaction(async (tx) => {
      await tx.saMessage.update({
        where: { id },
        data: { status: 'SENT', sentAt: now, externalId, error: null },
      });
      await tx.saLead.update({
        where: { id: m.leadId },
        data: {
          lastOutboundAt: now,
          ...(outreach
            ? {
                attempts: { increment: 1 },
                nextFollowUpAt: this.nextFollowUp(
                  state,
                  m.lead.attempts + 1,
                  now,
                ),
              }
            : {}),
        },
      });
      if (outreach && m.channel === 'WHATSAPP')
        await tx.saUsage.create({
          data: {
            leadId: m.leadId,
            campaignId: m.campaignId,
            channel: m.channel,
            kind: 'MESSAGE',
            provider: 'meta',
            costMicroUsd: BigInt(micro(state.settings.whatsappMarketingUsd)),
            actual: false,
            externalId,
          },
        });
    });
  }
  nextFollowUp(state: SaState, attempts: number, now: Date): Date | null {
    const s = state.settings;
    const days = s.followUpDays[attempts - 1];
    return s.features.followUps && attempts < s.maxAttempts && days
      ? new Date(now.getTime() + days * DAY)
      : null;
  }

  /** What Meta's own answer tells about the contact. */
  async failure(lead: SaLead, code: number | null) {
    if (code === 131050)
      await this.leads.optOut(
        lead,
        'Switched off marketing messages in WhatsApp',
        null,
      );
    else if (code === 131026) {
      await this.prisma.saLead.updateMany({
        where: { id: lead.id, status: { notIn: ['OPTED_OUT'] } },
        data: {
          status: 'INVALID_CONTACT',
          statusReason: 'WhatsApp could not deliver to this number',
          nextFollowUpAt: null,
        },
      });
      await this.config.event('INVALID_CONTACT', 'WhatsApp could not deliver', {
        leadId: lead.id,
      });
    }
  }

  private static readonly RANK: Record<string, number> = {
    SENDING: 0,
    SENT: 1,
    DELIVERED: 2,
    READ: 3,
  };
  async status(x: {
    id: string;
    status: string;
    at: Date;
    code: number | null;
    billable: boolean | null;
  }) {
    const m = await this.prisma.saMessage.findUnique({
      where: { externalId: x.id },
      include: { lead: true },
    });
    // Meta can be faster than our own save: try once more shortly.
    if (!m) throw new Error('Message not known yet');
    const to = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ' }[x.status];
    if (x.billable === false || x.status === 'failed')
      await this.prisma.saUsage.updateMany({
        where: { externalId: x.id, kind: 'MESSAGE' },
        data: { costMicroUsd: 0n },
      });
    if (x.status === 'failed') {
      await this.prisma.saMessage.update({
        where: { id: m.id },
        data: {
          status: 'FAILED',
          error: `WhatsApp could not deliver it${x.code ? ` (code ${x.code})` : ''}`,
        },
      });
      return this.failure(m.lead, x.code);
    }
    if (!to) return;
    const lower = Object.keys(SaOutboxService.RANK).filter(
      (k) => SaOutboxService.RANK[k] < SaOutboxService.RANK[to],
    );
    await this.prisma.saMessage.updateMany({
      where: { id: m.id, status: { in: lower } },
      data: {
        status: to,
        ...(to === 'DELIVERED' ? { deliveredAt: x.at } : {}),
        ...(to === 'READ' ? { readAt: x.at } : {}),
      },
    });
  }

  /** A person writes to the owner: same checks, but the agent then keeps quiet. */
  async human(lead: SaLead, text: string, userId: string) {
    const state = await this.config.state();
    const block =
      state.mode === 'SIMULATION'
        ? null
        : await this.check(
            lead,
            {
              channel: 'WHATSAPP',
              purpose: 'REPLY',
              author: 'HUMAN',
              template: null,
              campaignId: null,
              act: null,
              text,
            },
            state,
          );
    if (block) throw saFail(`BLOCKED_${block.code}`, `${block.reason}.`, 409);
    await this.prisma.saLead.update({
      where: { id: lead.id },
      data: {
        humanControl: true,
        waitingForPerson: false,
        nextFollowUpAt: null,
      },
    });
    return this.queue(lead, {
      channel: 'WHATSAPP',
      purpose: 'REPLY',
      text,
      author: 'HUMAN',
      authorUserId: userId,
    });
  }
}
