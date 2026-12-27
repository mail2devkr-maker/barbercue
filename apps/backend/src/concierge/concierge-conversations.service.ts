import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CgConversation, CgMessage, Prisma } from '@prisma/client';
import {
  CONCIERGE_DEFAULT_SETTINGS,
  NotificationCategory,
  type ConciergeAction,
  type ConciergeCard,
  type ConciergeChatDto,
  type ConciergeInboxItemDto,
  type ConciergeLanguage,
  type ConciergeMessageDto,
  type ConciergeState,
} from '@barbercue/shared';
import { randomBytes, randomUUID } from 'crypto';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { ConciergeAgentService, type Turn } from './concierge-agent.service';
import {
  cgError,
  cgNotFound,
  conciergeFlag,
  ConciergeConfigService,
} from './concierge-config.service';
import { ConciergeJobsService } from './concierge-jobs.service';
import { ConciergeToolsService } from './concierge-tools.service';
import {
  type Actor,
  type Ctx,
  maskPhone,
  monthStart,
  type Pending,
  type Reply,
  reply,
  sha,
} from './concierge-support';
import { detectLanguage, say, understand } from './concierge-understand';

const LOCK_MS = 90_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface Inbound extends Turn {
  externalId: string;
  imageKey?: string;
}

/** Conversations, who owns them, and the one path every customer message takes on either channel. */
@Injectable()
export class ConciergeConversationsService {
  private readonly logger = new Logger(ConciergeConversationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConciergeConfigService,
    private readonly agent: ConciergeAgentService,
    private readonly tools: ConciergeToolsService,
    private readonly jobs: ConciergeJobsService,
    private readonly realtime: RealtimeGateway,
    private readonly notify: NotificationDeliveryService,
  ) {}

  // ---------- website ----------

  async available(salonId?: string) {
    const cfg = await this.config.config();
    let settings = CONCIERGE_DEFAULT_SETTINGS;
    let enabled = conciergeFlag('CONCIERGE_WEB_ENABLED');
    if (enabled && salonId) {
      settings = await this.config.settings(salonId);
      enabled = settings.websiteEnabled && (await this.config.salonOn(salonId));
    } else if (enabled) enabled = cfg.rollout.globalChat;
    return {
      enabled,
      assistantName: settings.assistantName,
      images:
        enabled && !!salonId && settings.features.images && cfg.features.images,
    };
  }

  async start(
    input: { salonId?: string; language?: ConciergeLanguage },
    userId: string | null,
  ): Promise<ConciergeChatDto> {
    if (!(await this.available(input.salonId)).enabled) throw cgNotFound();
    const token = randomBytes(32).toString('base64url');
    const conv = await this.prisma.cgConversation.create({
      data: {
        channel: 'WEB',
        scope: input.salonId ? 'SALON' : 'GLOBAL',
        salonId: input.salonId,
        customerId: userId,
        tokenHash: sha(token),
        language: input.language,
      },
    });
    await this.save(
      conv.id,
      'AI',
      await this.agent.greeting(await this.actor(conv)),
    );
    return { ...(await this.chat(conv.id, 0)), token };
  }

  /** The chat's own key, and once a person has signed in to it, that person's session as well. */
  async open(
    id: string,
    token: string | undefined,
    userId: string | null,
  ): Promise<CgConversation> {
    if (!conciergeFlag('CONCIERGE_WEB_ENABLED')) throw cgNotFound();
    const conv = await this.prisma.cgConversation.findUnique({ where: { id } });
    if (
      !conv ||
      conv.channel !== 'WEB' ||
      !token ||
      conv.tokenHash !== sha(token)
    )
      throw cgNotFound();
    if (conv.customerId && conv.customerId !== userId) throw cgNotFound();
    if (!conv.customerId && userId) {
      const r = await this.prisma.cgConversation.updateMany({
        where: { id, customerId: null },
        data: { customerId: userId },
      });
      if (!r.count) throw cgNotFound();
      return { ...conv, customerId: userId };
    }
    return conv;
  }

  async chat(id: string, after: number): Promise<ConciergeChatDto> {
    const conv = await this.prisma.cgConversation.findUniqueOrThrow({
      where: { id },
    });
    const [rows, settings, salon] = await Promise.all([
      this.prisma.cgMessage.findMany({
        where: { conversationId: id, seq: { gt: after } },
        orderBy: { seq: 'desc' },
        take: 60,
      }),
      conv.salonId
        ? this.config.settings(conv.salonId)
        : CONCIERGE_DEFAULT_SETTINGS,
      conv.salonId
        ? this.prisma.salon.findUnique({
            where: { id: conv.salonId },
            select: { id: true, name: true },
          })
        : null,
    ]);
    return {
      conversationId: id,
      state: conv.state as ConciergeState,
      assistantName: settings.assistantName,
      salon,
      signedIn: !!conv.customerId,
      messages: rows.reverse().map(toDto),
    };
  }

  // ---------- the turn ----------

  private async actor(
    conv: CgConversation,
    language?: ConciergeLanguage,
  ): Promise<Actor> {
    const settings = conv.salonId
      ? await this.config.settings(conv.salonId)
      : CONCIERGE_DEFAULT_SETTINGS;
    return {
      conversationId: conv.id,
      channel: conv.channel as Actor['channel'],
      scope: conv.scope as Actor['scope'],
      salonId: conv.salonId,
      customerId: conv.customerId,
      contactKey: conv.contactKey,
      contactPhone: conv.contactPhone,
      contactName: conv.contactName,
      language:
        settings.language !== 'AUTO'
          ? settings.language
          : (language ?? (conv.language as ConciergeLanguage | null) ?? 'en'),
      settings,
    };
  }

  /**
   * Stores the message once, waits its turn in this conversation, and answers it if the AI owns the
   * chat. Returns the reply, or null when a person is answering or the message was already handled.
   */
  async receive(convId: string, m: Inbound): Promise<CgMessage | null> {
    let mine = await this.prisma.cgMessage.findUnique({
      where: {
        conversationId_externalId: {
          conversationId: convId,
          externalId: m.externalId,
        },
      },
    });
    if (!mine) {
      mine = await this.append(
        convId,
        {
          author: 'CUSTOMER',
          text:
            m.text ??
            (m.location
              ? '📍'
              : m.image
                ? '📷'
                : await this.labelOf(convId, m.action ?? '')),
          actionId: m.action,
          imageKey: m.imageKey,
          externalId: m.externalId,
        },
        { lastInboundAt: new Date() },
      );
      if (!mine) return null; // the same message arrived twice at the same moment
    }
    const lock = await this.lock(convId);
    try {
      if (
        await this.prisma.cgMessage.findFirst({
          where: { conversationId: convId, replyToSeq: mine.seq },
          select: { id: true },
        })
      )
        return null;
      const conv = await this.prisma.cgConversation.findUniqueOrThrow({
        where: { id: convId },
      });
      this.pulse(conv);
      if (conv.state === 'CLOSED') {
        await this.prisma.cgConversation.update({
          where: { id: convId },
          data: { state: 'AI', needsHuman: false },
        });
        conv.state = 'AI';
      }
      // Nobody answered for a day: the customer is not left talking to an empty room.
      if (
        conv.state === 'HUMAN' &&
        conv.stateAt &&
        Date.now() - conv.stateAt.getTime() > 86_400_000
      ) {
        await this.prisma.cgConversation.update({
          where: { id: convId },
          data: { state: 'AI', stateAt: new Date() },
        });
        conv.state = 'AI';
      }
      const off = conv.salonId
        ? !(await this.config.salonOn(conv.salonId))
        : false;
      const settings = conv.salonId
        ? await this.config.settings(conv.salonId)
        : null;
      if (conv.state !== 'AI' || off || settings?.paused) {
        await this.tellOwner(conv, 'WAITING');
        return null;
      }
      return await this.answer(conv, mine, m);
    } finally {
      await this.prisma.cgConversation.updateMany({
        where: { id: convId, lockToken: lock },
        data: { lockToken: null, lockUntil: null },
      });
    }
  }

  private async answer(
    conv: CgConversation,
    mine: CgMessage,
    m: Inbound,
  ): Promise<CgMessage | null> {
    const heard = m.text ? detectLanguage(m.text) : null;
    const a = await this.actor(conv, heard ?? undefined);
    const cfg = await this.config.config();
    const today = await this.prisma.cgMessage.count({
      where: {
        conversationId: conv.id,
        author: 'CUSTOMER',
        createdAt: { gte: new Date(Date.now() - 86_400_000) },
      },
    });
    if (today > cfg.limits.messagesPerConversationPerDay) {
      if (today > cfg.limits.messagesPerConversationPerDay + 1) return null; // said once, then quiet
      return this.finish(
        conv,
        mine,
        reply(
          say(
            a.language,
            'That is a lot of messages for one day. Please call the salon or write again tomorrow.',
            'एक दिन के लिए बहुत संदेश हो गए। कृपया सैलून को कॉल करें या कल लिखें।',
            'Ek din ke liye bahut messages ho gaye. Salon ko call karein ya kal likhein.',
          ),
        ),
        a,
      );
    }
    const allowance = conv.salonId
      ? await this.allowance(conv.salonId)
      : { replies: true, model: true };
    if (!allowance.replies)
      return this.finish(
        conv,
        mine,
        reply(
          say(
            a.language,
            'The automated assistant has reached its limit for this month. The salon will read your message here.',
            'इस महीने ऑटोमेटेड असिस्टेंट की सीमा पूरी हो गई है। सैलून आपका संदेश यहीं पढ़ेगा।',
            'Is mahine automated assistant ki limit poori ho gayi hai. Salon aapka message yahin padhega.',
          ),
          { handover: 'LIMIT_REACHED' },
        ),
        a,
      );

    const u = m.text ? understand(m.text, 2026).intent : null;
    if ((u === 'STOP' || u === 'START') && conv.salonId) {
      await this.setMarketing(conv, u === 'START', 'CUSTOMER_MESSAGE');
      return this.finish(
        conv,
        mine,
        u === 'STOP'
          ? reply(
              say(
                a.language,
                'Done. You will get no offers or reminders to return from this salon. You can still write here.',
                'हो गया। इस सैलून से आपको ऑफर या याद दिलाने वाले संदेश नहीं मिलेंगे। आप यहाँ लिख सकते हैं।',
                'Done. Is salon se aapko offers ya yaad dilane wale messages nahi milenge. Aap yahan likh sakte hain.',
              ),
            )
          : reply(
              say(
                a.language,
                'Thank you. The salon may send you an offer now and then. Write STOP to end it.',
                'धन्यवाद। सैलून कभी-कभी आपको ऑफर भेज सकता है। बंद करने के लिए STOP लिखें।',
                'Thank you. Salon kabhi kabhi offer bhej sakta hai. Band karne ke liye STOP likhein.',
              ),
            ),
        a,
      );
    }
    if (m.action?.startsWith('rate:'))
      return this.finish(
        conv,
        mine,
        await this.rated(conv, a, Number(m.action.slice(5))),
        a,
      );

    const modelCalls = await this.prisma.cgUsage.count({
      where: {
        conversationId: conv.id,
        kind: 'MODEL',
        createdAt: { gte: new Date(Date.now() - 86_400_000) },
      },
    });
    const ctx = conv.context as unknown as Ctx;
    let r: Reply;
    try {
      r = await this.agent.handle(a, m, {
        ctx: { ...ctx },
        pendingId: conv.pendingId,
        pending: conv.pending as unknown as Pending | null,
        // A yes is honoured only while the AI still owns the chat, and only once.
        claim: async (id) =>
          (
            await this.prisma.cgConversation.updateMany({
              where: { id: conv.id, pendingId: id, state: 'AI' },
              data: { pendingId: null, pending: Prisma.DbNull },
            })
          ).count === 1,
        mayUseModel:
          allowance.model &&
          modelCalls < cfg.limits.modelCallsPerConversationPerDay,
      });
    } catch (err) {
      this.logger.error(
        `Concierge turn failed in ${conv.id}: ${err instanceof Error ? err.message : 'error'}`,
      );
      r = reply(
        say(
          a.language,
          'Sorry, I could not check that just now. Please try again, or ask for a person.',
          'माफ़ कीजिए, मैं अभी यह नहीं देख सका। कृपया फिर कोशिश करें या किसी व्यक्ति से पूछें।',
          'Sorry, main abhi yeh check nahi kar saka. Phir try karein, ya kisi person se poochein.',
        ),
        {
          actions: [
            {
              id: 'human',
              label: say(
                a.language,
                'Talk to a person',
                'व्यक्ति से बात करें',
                'Kisi se baat karein',
              ),
            },
          ],
        },
      );
    }
    return this.finish(conv, mine, r, a, heard);
  }

  /** Saves the answer unless a person took the chat while it was being prepared. */
  private async finish(
    conv: CgConversation,
    mine: CgMessage,
    r: Reply,
    a: Actor,
    heard?: ConciergeLanguage | null,
  ): Promise<CgMessage | null> {
    const committed = r.evidence.some((e) => e.tool.startsWith('commit_'));
    const live = await this.prisma.cgConversation.findUniqueOrThrow({
      where: { id: conv.id },
    });
    // The result of a booking is always told, even then; ordinary talk is dropped.
    if (live.state !== 'AI' && !committed) return null;
    const proposal = r.evidence.find((e) => e.tool === 'proposal')?.ids[0];
    const ctx = {
      ...(conv.context as object),
      aiAsked: false,
      ...(r.ctx ?? {}),
    };
    r = await this.agent.withCall(a, r);
    const msg = await this.save(conv.id, 'AI', r, mine.seq, {
      context: ctx as Prisma.InputJsonValue,
      ...(heard ? { language: heard } : {}),
      ...(r.pending
        ? {
            pending: r.pending as unknown as Prisma.InputJsonValue,
            pendingId: proposal,
          }
        : r.pending === null
          ? { pending: Prisma.DbNull, pendingId: null }
          : {}),
      ...(r.handover
        ? {
            state: 'HUMAN',
            stateAt: new Date(),
            needsHuman: true,
            humanReason: r.handover,
          }
        : {}),
    });
    if (conv.salonId)
      await this.prisma.cgUsage.create({
        data: {
          salonId: conv.salonId,
          conversationId: conv.id,
          channel: conv.channel,
          kind: 'REPLY',
        },
      });
    // Only the message's id: the words stay in the chat and go when the chat goes.
    if (r.unanswered && conv.salonId && conv.scope === 'SALON')
      await this.prisma.cgAudit.create({
        data: {
          salonId: conv.salonId,
          type: 'UNANSWERED',
          detail: { messageId: mine.id },
        },
      });
    if (r.handover)
      await this.tellOwner({ ...live, state: 'HUMAN' }, r.handover);
    if (msg && conv.channel === 'WHATSAPP') await this.queueSend(conv, msg.id);
    if (
      r.pending?.type === 'BOOK' &&
      proposal &&
      conv.channel === 'WHATSAPP' &&
      a.settings.followUps.ABANDONED
    )
      await this.jobs.add({
        kind: 'FOLLOW',
        dedupeKey: `fu:ABANDONED:${proposal}`,
        runAt: new Date(Date.now() + 45 * 60_000),
        payload: {
          kind: 'ABANDONED',
          conversationId: conv.id,
          proposalId: proposal,
          key: `ABANDONED:${proposal}`,
        },
      });
    this.pulse(conv);
    return msg;
  }

  queueSend = (conv: { id: string }, messageId: string) =>
    this.jobs.add({
      kind: 'WA_SEND',
      dedupeKey: `send:${messageId}`,
      orderKey: `out:${conv.id}`,
      payload: { messageId },
    });

  private save(
    convId: string,
    author: 'AI' | 'HUMAN' | 'SYSTEM',
    r: Reply,
    replyToSeq?: number,
    conv: Prisma.CgConversationUpdateInput = {},
    extra: Partial<Prisma.CgMessageUncheckedCreateInput> = {},
  ) {
    return this.append(
      convId,
      {
        author,
        text: r.text.slice(0, 4000),
        replyToSeq,
        cards: r.cards as unknown as Prisma.InputJsonValue,
        actions: r.actions as unknown as Prisma.InputJsonValue,
        evidence: r.evidence as unknown as Prisma.InputJsonValue,
        ...extra,
      },
      conv,
    );
  }

  /** Next number in the conversation; null when this external message is already stored. */
  private async append(
    conversationId: string,
    m: Omit<Prisma.CgMessageUncheckedCreateInput, 'seq' | 'conversationId'>,
    conv: Prisma.CgConversationUpdateInput = {},
  ): Promise<CgMessage | null> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const c = await tx.cgConversation.update({
          where: { id: conversationId },
          data: {
            ...conv,
            lastSeq: { increment: 1 },
            lastMessageAt: new Date(),
          },
          select: { lastSeq: true, channel: true },
        });
        const out =
          c.channel === 'WHATSAPP' &&
          (m.author === 'AI' || m.author === 'HUMAN') &&
          !m.externalId;
        return tx.cgMessage.create({
          data: {
            ...m,
            conversationId,
            seq: c.lastSeq,
            status: out ? 'QUEUED' : 'DONE',
          },
        });
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        return null;
      throw e;
    }
  }

  /** What the customer's button said, for a readable transcript. */
  private async labelOf(
    conversationId: string,
    action: string,
  ): Promise<string> {
    const last = await this.prisma.cgMessage.findFirst({
      where: { conversationId, author: 'AI' },
      orderBy: { seq: 'desc' },
      select: { actions: true, cards: true },
    });
    const acts = [
      ...((last?.actions ?? []) as unknown as ConciergeAction[]),
      ...((last?.cards ?? []) as unknown as ConciergeCard[]).flatMap((c) =>
        c.action ? [{ ...c.action, label: c.title }] : [],
      ),
    ];
    return (
      acts.find((x) => x.id === action)?.label ??
      (action === 'human' ? 'Talk to a person' : '•')
    );
  }

  private async lock(id: string): Promise<string> {
    const token = randomUUID();
    for (let i = 0; i < 60; i++) {
      const r = await this.prisma.cgConversation.updateMany({
        where: {
          id,
          OR: [{ lockUntil: null }, { lockUntil: { lt: new Date() } }],
        },
        data: { lockToken: token, lockUntil: new Date(Date.now() + LOCK_MS) },
      });
      if (r.count) return token;
      await sleep(Math.min(500, 50 * (i + 1)));
    }
    throw cgError(
      'CONCIERGE_BUSY',
      'I am still working on your last message. Please try again.',
      HttpStatus.CONFLICT,
    );
  }

  // ---------- limits and money ----------

  /** This month's use for one salon. Unknown WhatsApp prices are reported as unknown, never as zero. */
  async month(salonId: string) {
    const where = { salonId, createdAt: { gte: monthStart() } };
    const [replies, model, wa, unpriced, cfg, s] = await Promise.all([
      this.prisma.cgUsage.count({ where: { ...where, kind: 'REPLY' } }),
      this.prisma.cgUsage.aggregate({
        where: { ...where, kind: 'MODEL' },
        _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true },
        _count: true,
      }),
      this.prisma.cgUsage.aggregate({
        where: { ...where, kind: 'WHATSAPP' },
        _sum: { costPaise: true },
        _count: true,
      }),
      this.prisma.cgUsage.count({
        where: { ...where, kind: 'WHATSAPP', costPaise: null },
      }),
      this.config.config(),
      this.config.settings(salonId),
    ]);
    const modelPaise =
      (Number(model._sum.costMicroUsd ?? 0) / 1e6) * cfg.usdToInr * 100;
    const waPaise = Number(wa._sum.costPaise ?? 0);
    return {
      replies,
      replyLimit: cfg.limits.repliesPerSalonPerMonth + s.extraReplies,
      modelCalls: model._count,
      tokens: (model._sum.inputTokens ?? 0) + (model._sum.outputTokens ?? 0),
      modelPaise: Math.round(modelPaise * 100) / 100,
      whatsappPaise: waPaise,
      whatsappMessages: wa._count,
      whatsappUnpriced: unpriced,
      totalPaise: Math.round((modelPaise + waPaise) * 100) / 100,
      budgetPaise: s.monthlyBudgetPaise,
    };
  }

  private async allowance(salonId: string) {
    const [m, s] = await Promise.all([
      this.month(salonId),
      this.config.settings(salonId),
    ]);
    const used = Math.max(
      m.replyLimit ? m.replies / m.replyLimit : 1,
      m.budgetPaise ? m.totalPaise / m.budgetPaise : 0,
    );
    if (used * 100 >= s.alertAtPercent) {
      const month = monthStart().toISOString().slice(0, 7);
      const first = await this.prisma.cgSalonSettings.updateMany({
        where: {
          salonId,
          OR: [{ alertedMonth: null }, { alertedMonth: { not: month } }],
        },
        data: { alertedMonth: month },
      });
      if (first.count)
        await this.push(
          salonId,
          `limit:${salonId}:${month}`,
          'AI Concierge',
          `${Math.min(100, Math.floor(used * 100))}% of this month's allowance is used.`,
        );
    }
    const overBudget = m.budgetPaise !== null && m.totalPaise >= m.budgetPaise;
    return { replies: m.replies < m.replyLimit, model: !overBudget };
  }

  // ---------- consent and satisfaction ----------

  contactOf = (c: {
    contactKey: string | null;
    customerId: string | null;
    id: string;
  }) =>
    c.contactKey ?? (c.customerId ? `user:${c.customerId}` : `chat:${c.id}`);
  async setMarketing(
    c: {
      id: string;
      salonId: string | null;
      contactKey: string | null;
      customerId: string | null;
    },
    on: boolean,
    source: string,
  ) {
    const contactKey = this.contactOf(c);
    await this.prisma.cgConsent.upsert({
      where: { salonId_contactKey: { salonId: c.salonId!, contactKey } },
      create: {
        salonId: c.salonId!,
        contactKey,
        marketing: on,
        stopped: !on,
        source,
      },
      update: { marketing: on, stopped: !on, source },
    });
  }

  private async rated(
    conv: CgConversation,
    a: Actor,
    rating: number,
  ): Promise<Reply> {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5)
      return this.agent.greeting(a);
    await this.prisma.cgFeedback.upsert({
      where: { conversationId: conv.id },
      create: { conversationId: conv.id, salonId: conv.salonId, rating },
      update: { rating },
    });
    if (rating <= 2)
      return reply(
        say(
          a.language,
          'I am sorry it was not good. I have told the salon, and a person will reply here.',
          'माफ़ कीजिए, अनुभव अच्छा नहीं रहा। मैंने सैलून को बता दिया है, कोई व्यक्ति यहीं जवाब देगा।',
          'Sorry, experience accha nahi raha. Maine salon ko bata diya hai, koi person yahin reply karega.',
        ),
        { handover: 'LOW_RATING' },
      );
    return reply(
      say(
        a.language,
        'Thank you for telling us.',
        'बताने के लिए धन्यवाद।',
        'Batane ke liye thank you.',
      ),
      rating >= 4 && conv.customerId && a.settings.followUps.REVIEW
        ? {
            actions: [
              {
                id: 'review',
                label: say(
                  a.language,
                  'Write a review',
                  'रिव्यू लिखें',
                  'Review likhein',
                ),
                href: '/account/reviews',
              },
            ],
          }
        : {},
    );
  }

  // ---------- a person takes over ----------

  private async owned(salonId: string, id: string) {
    const c = await this.prisma.cgConversation.findFirst({
      where: { id, salonId, scope: 'SALON' },
    });
    if (!c) throw cgNotFound();
    return c;
  }

  async inbox(
    salonId: string | null,
    filter: { needsHuman?: boolean; cursor?: string },
  ): Promise<{ items: ConciergeInboxItemDto[]; nextCursor: string | null }> {
    const cfg = await this.config.config();
    const rows = await this.prisma.cgConversation.findMany({
      where: {
        ...(salonId ? { salonId, scope: 'SALON' } : { scope: 'GLOBAL' }),
        lastSeq: { gt: 1 },
        ...(filter.needsHuman ? { needsHuman: true } : {}),
        ...(filter.cursor
          ? { lastMessageAt: { lt: new Date(filter.cursor) } }
          : {}),
      },
      orderBy: { lastMessageAt: 'desc' },
      take: 31,
      include: { messages: { orderBy: { seq: 'desc' }, take: 1 } },
    });
    const names = new Map(
      (
        await this.prisma.userProfile.findMany({
          where: { userId: { in: rows.flatMap((r) => r.customerId ?? []) } },
          select: { userId: true, displayName: true },
        })
      ).map((p) => [p.userId, p.displayName]),
    );
    const items = rows.slice(0, 30).map((c): ConciergeInboxItemDto => ({
      id: c.id,
      channel: c.channel as 'WEB',
      state: c.state as ConciergeState,
      who:
        (c.customerId && names.get(c.customerId)) ||
        c.contactName ||
        maskPhone(c.contactPhone) ||
        'Website visitor',
      lastText: c.messages[0]?.text.slice(0, 140) ?? '',
      lastAt: c.lastMessageAt.toISOString(),
      needsHuman: c.needsHuman,
      reason: c.humanReason,
      windowOpen: windowOpen(c, cfg.windowHours),
    }));
    return {
      items,
      nextCursor:
        rows.length > 30 ? rows[29].lastMessageAt.toISOString() : null,
    };
  }

  async thread(salonId: string | null, id: string) {
    const c = salonId
      ? await this.owned(salonId, id)
      : await this.prisma.cgConversation.findFirst({
          where: { id, scope: 'GLOBAL' },
        });
    if (!c) throw cgNotFound();
    const cfg = await this.config.config();
    return {
      ...(await this.chat(id, 0)),
      channel: c.channel,
      needsHuman: c.needsHuman,
      reason: c.humanReason,
      contactPhone: c.contactPhone,
      windowOpen: windowOpen(c, cfg.windowHours),
    };
  }

  /** `salonId` null = FastQue support answering FastQue's own chat. */
  async humanReply(
    salonId: string | null,
    id: string,
    userId: string,
    input: { text: string; clientMessageId: string },
  ) {
    const c = (await this.thread(salonId, id)) as {
      windowOpen: boolean;
      channel: string;
    };
    if (c.channel === 'WHATSAPP' && !c.windowOpen)
      throw cgError(
        'CONCIERGE_WINDOW_CLOSED',
        "WhatsApp allows a free reply only within 24 hours of the customer's last message. Wait for them to write, or call them.",
        HttpStatus.CONFLICT,
      );
    // Taking the chat and writing happen together, so the AI cannot answer at the same moment.
    const msg = await this.append(
      id,
      { author: 'HUMAN', text: input.text, sentByUserId: userId },
      {
        state: 'HUMAN',
        stateById: userId,
        stateAt: new Date(),
        needsHuman: false,
        pending: Prisma.DbNull,
        pendingId: null,
      },
    );
    if (!msg) throw cgNotFound();
    if (c.channel === 'WHATSAPP') await this.queueSend({ id }, msg.id);
    const conv = await this.prisma.cgConversation.findUniqueOrThrow({
      where: { id },
    });
    this.pulse(conv);
    if (conv.channel === 'WEB' && conv.customerId)
      await this.tellCustomer(
        conv.customerId,
        conv,
        `human:${msg.id}`,
        'You have a reply from the salon.',
      );
    return toDto(msg);
  }

  async setState(
    salonId: string | null,
    id: string,
    userId: string,
    state: ConciergeState,
  ) {
    await this.thread(salonId, id);
    const conv = await this.prisma.cgConversation.update({
      where: { id },
      data: {
        state,
        stateById: userId,
        stateAt: new Date(),
        needsHuman: false,
        humanReason: state === 'AI' ? null : undefined,
        pending: Prisma.DbNull,
        pendingId: null,
        ...(state === 'AI' ? { context: {} } : {}),
      },
    });
    await this.prisma.cgAudit.create({
      data: {
        salonId,
        actorUserId: userId,
        type: 'STATE_CHANGED',
        detail: { conversationId: id, state },
      },
    });
    this.pulse(conv);
    return { state };
  }

  /** The owner wrote from the WhatsApp Business app on the phone: the chat is theirs. */
  async echoed(conv: CgConversation, externalId: string, text: string) {
    if (
      await this.append(
        conv.id,
        { author: 'HUMAN', text: text.slice(0, 4000) || '•', externalId },
        {
          state: 'HUMAN',
          stateAt: new Date(),
          needsHuman: false,
          pending: Prisma.DbNull,
          pendingId: null,
        },
      )
    )
      this.pulse(conv);
  }

  /** A message the Concierge starts (reminder, opened time). Never while a person owns the chat. */
  async say(
    conv: CgConversation,
    r: Reply,
    template?: { name: string; language: string; params: string[] },
  ) {
    const msg = await this.save(
      conv.id,
      'AI',
      r,
      undefined,
      {},
      template ? { evidence: { template } } : {},
    );
    if (msg && conv.channel === 'WHATSAPP') await this.queueSend(conv, msg.id);
    this.pulse(conv);
    return msg;
  }

  // ---------- telling people ----------

  private async tellOwner(conv: CgConversation, reason: string) {
    if (!conv.needsHuman)
      await this.prisma.cgConversation.update({
        where: { id: conv.id },
        data: { needsHuman: true, humanReason: conv.humanReason ?? reason },
      });
    if (
      !conv.salonId ||
      !(await this.config.settings(conv.salonId)).notifyEscalations
    )
      return;
    const quarter = Math.floor(Date.now() / 900_000); // at most one alert per chat every 15 minutes
    await this.push(
      conv.salonId,
      `chat:${conv.id}:${quarter}`,
      'A customer needs a person',
      'Open the AI Concierge inbox to reply.',
      conv.id,
    );
  }

  private async push(
    salonId: string,
    key: string,
    title: string,
    body: string,
    conversationId?: string,
  ) {
    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: { ownerUserId: true },
    });
    if (!salon) return;
    await this.notify
      .deliverToUser({
        dedupeKey: `concierge.handover:${key}`,
        userId: salon.ownerUserId,
        type: 'concierge.handover',
        inAppPayload: {
          salonId,
          title,
          body,
          ...(conversationId ? { conversationId } : {}),
        },
        deepLink: `/dashboard/salons/${salonId}/concierge`,
        push: {
          title,
          body,
          data: { type: 'concierge.handover', salonId },
          category: NotificationCategory.BOOKING_UPDATES,
        },
      })
      .catch(() => this.logger.warn('Could not alert the owner'));
  }

  async tellCustomer(
    userId: string,
    conv: CgConversation,
    key: string,
    body: string,
  ) {
    const deepLink = conv.salonId
      ? (await this.tools.salon(conv.salonId)).path
      : '/';
    await this.notify
      .deliverToUser({
        dedupeKey: `concierge.update:${key}`,
        userId,
        type: 'concierge.update',
        inAppPayload: { body },
        deepLink,
        push: {
          title: 'FastQue',
          body,
          data: { type: 'concierge.update' },
          category: NotificationCategory.BOOKING_UPDATES,
        },
      })
      .catch(() => this.logger.warn('Could not alert the customer'));
  }

  private pulse(conv: CgConversation) {
    const data = { conversationId: conv.id, salonId: conv.salonId };
    if (conv.customerId)
      this.realtime.emitToUser(conv.customerId, 'concierge.updated', data);
    if (conv.salonId && conv.scope === 'SALON')
      void this.prisma.salon
        .findUnique({
          where: { id: conv.salonId },
          select: { ownerUserId: true },
        })
        .then(
          (s) =>
            s &&
            this.realtime.emitToUser(s.ownerUserId, 'concierge.updated', data),
        )
        .catch(() => undefined);
  }
}

export const windowOpen = (
  c: { channel: string; lastInboundAt: Date | null },
  hours: number,
) =>
  c.channel === 'WEB' ||
  (!!c.lastInboundAt &&
    Date.now() - c.lastInboundAt.getTime() < hours * 3_600_000);

export const toDto = (m: CgMessage): ConciergeMessageDto => ({
  id: m.id,
  seq: m.seq,
  author: m.author as 'AI',
  text: m.text,
  cards: (m.cards ?? []) as unknown as ConciergeCard[],
  actions: (m.actions ?? []) as unknown as ConciergeAction[],
  hasImage: !!m.imageKey,
  status: m.status,
  at: m.createdAt.toISOString(),
});
