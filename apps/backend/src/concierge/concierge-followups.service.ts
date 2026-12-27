import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { CgConversation, Prisma } from '@prisma/client';
import {
  CONCIERGE_FOLLOW_UPS,
  type ConciergeFollowUpKind,
  type ConciergeLanguage,
  normalizeContactPhone,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { ConciergeAgentService } from './concierge-agent.service';
import {
  conciergeFlag,
  ConciergeConfigService,
} from './concierge-config.service';
import {
  ConciergeConversationsService,
  windowOpen,
} from './concierge-conversations.service';
import { ConciergeJobsService } from './concierge-jobs.service';
import { ConciergeToolsService } from './concierge-tools.service';
import {
  reply,
  type Reply,
  siteUrl,
  suppressionHash,
} from './concierge-support';
import { say } from './concierge-understand';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
interface FollowJob {
  kind: ConciergeFollowUpKind;
  conversationId: string;
  key: string;
  bookingId?: string;
  slotStart?: string;
  proposalId?: string;
}

/**
 * Messages the Concierge starts. Everything is checked at the moment of sending, not when it was
 * planned: the server switch, the owner's own switch for that message, the customer's permission
 * and STOP, FastQue's block list, quiet hours, the monthly cap and budget, that the booking still
 * stands, and Meta's rule that outside the reply window only an approved template may be sent.
 * A salon only ever reaches people who already wrote to that same salon.
 */
@Injectable()
export class ConciergeFollowUpsService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ConciergeFollowUpsService.name);
  private off: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: ConciergeJobsService,
    private readonly chats: ConciergeConversationsService,
    private readonly agent: ConciergeAgentService,
    private readonly tools: ConciergeToolsService,
    private readonly config: ConciergeConfigService,
    private readonly realtime: RealtimeGateway,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  onModuleInit() {
    if (!conciergeFlag('CONCIERGE_ENABLED')) return;
    this.jobs.on<{ bookingId: string }>('PLAN', (p) => this.plan(p.bookingId));
    this.jobs.on<FollowJob>('FOLLOW', (p) =>
      this.follow(p).then(() => undefined),
    );
    this.jobs.on<{ waitId: string }>('WAIT', (p) => this.opened(p.waitId));
    this.jobs.on('DAILY', () => this.daily());
    this.off = this.realtime.onDomainEvent((e) => {
      if (!e.bookingId || !e.type.startsWith('booking.')) return;
      const minute = Math.floor(Date.now() / 60_000);
      if (e.type === 'booking.created' || e.type === 'booking.rescheduled')
        void this.jobs
          .add({
            kind: 'PLAN',
            dedupeKey: `plan:${e.bookingId}:${minute}`,
            payload: { bookingId: e.bookingId },
            runAt: new Date(Date.now() + 30_000),
          })
          .catch(() => undefined);
      if (e.type === 'booking.cancelled' || e.type === 'booking.rescheduled')
        void this.freed(e.salonId, minute).catch(() => undefined);
    });
    void this.planDaily().catch(() => undefined);
  }
  onModuleDestroy() {
    this.off?.();
  }

  // ---------- planning ----------

  /** Finds this booking's own WhatsApp chat, if it has one, and plans its messages. */
  private async plan(bookingId: string) {
    const b = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        salonId: true,
        customerId: true,
        slotStart: true,
        slotEnd: true,
        status: true,
      },
    });
    if (!b || !['CONFIRMED', 'PENDING_PAYMENT'].includes(b.status)) return;
    const own = await this.prisma.cgBooking.findUnique({
      where: { bookingId },
    });
    const conv =
      own?.channel === 'WHATSAPP'
        ? await this.prisma.cgConversation.findUnique({
            where: { id: own.conversationId },
          })
        : b.customerId
          ? await this.prisma.cgConversation.findFirst({
              where: {
                customerId: b.customerId,
                salonId: b.salonId,
                channel: 'WHATSAPP',
              },
            })
          : null;
    if (!conv) return;
    const slotStart = b.slotStart.toISOString();
    const at = (kind: ConciergeFollowUpKind, t: number) =>
      t > Date.now()
        ? this.jobs.add({
            kind: 'FOLLOW',
            dedupeKey: `fu:${kind}:${bookingId}:${slotStart}`,
            runAt: new Date(t),
            payload: {
              kind,
              conversationId: conv.id,
              bookingId,
              slotStart,
              key: `${kind}:${bookingId}:${slotStart}`,
            },
          })
        : null;
    await at('REMINDER_DAY', b.slotStart.getTime() - DAY);
    await at('REMINDER_SOON', b.slotStart.getTime() - 2 * HOUR);
    await at('FEEDBACK', b.slotEnd.getTime() + HOUR);
  }

  private async freed(salonId: string, minute: number) {
    const rows = await this.prisma.cgWait.findMany({
      where: {
        salonId,
        toldAt: null,
        day: { gte: new Date(Date.now() - DAY).toISOString().slice(0, 10) },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    for (const w of rows)
      await this.jobs.add({
        kind: 'WAIT',
        dedupeKey: `wait:${w.id}:${minute}`,
        payload: { waitId: w.id },
      });
  }

  /** Asked for by the customer. Told once; the time still goes to whoever books first. */
  private async opened(waitId: string) {
    const w = await this.prisma.cgWait.findUnique({ where: { id: waitId } });
    const conv =
      w &&
      (await this.prisma.cgConversation.findUnique({
        where: { id: w.conversationId },
      }));
    if (!w || w.toldAt || !conv || conv.state !== 'AI') return;
    const salon = await this.tools.salon(w.salonId);
    const free = await this.tools.slots(salon, w.serviceIds, w.day, w.staffId);
    if (!free.length) return;
    const l = (conv.language as ConciergeLanguage | null) ?? 'en';
    if (conv.channel === 'WHATSAPP') {
      const sent = await this.follow({
        kind: 'SLOT_OPENED',
        conversationId: conv.id,
        key: `SLOT_OPENED:${w.id}:${w.day}`,
      });
      if (!sent) return;
    }
    const claimed = await this.prisma.cgWait.updateMany({
      where: { id: waitId, toldAt: null },
      data: { toldAt: new Date() },
    });
    if (!claimed.count) return;
    await this.prisma.cgConversation.update({
      where: { id: conv.id },
      data: {
        context: {
          ...(conv.context as object),
          flow: 'BOOK',
          serviceIds: w.serviceIds,
          baseServiceIds: w.serviceIds,
          day: w.day,
          staffId: w.staffId,
        },
      },
    });
    if (conv.channel === 'WHATSAPP') return;
    await this.chats.say(conv, this.openedText(l, w.day));
    if (conv.customerId)
      await this.chats.tellCustomer(
        conv.customerId,
        conv,
        `wait:${w.id}`,
        `A time opened at ${salon.name}. Open the chat to book it.`,
      );
  }
  private openedText = (l: ConciergeLanguage, day?: string): Reply =>
    reply(
      say(
        l,
        'A time has opened on the day you wanted. It is not held for you.',
        'जिस दिन आप चाहते थे, उस दिन एक समय खुला है। यह आपके लिए रोका नहीं गया है।',
        'Jis din aap chahte the, us din ek time khula hai. Yeh aapke liye hold nahi hai.',
      ),
      day
        ? {
            actions: [
              {
                id: `day:${day}`,
                label: say(l, 'See times', 'समय देखें', 'Time dekhein'),
                primary: true,
              },
            ],
          }
        : {},
    );

  // ---------- sending ----------

  private async skip(
    j: FollowJob,
    conv: CgConversation,
    reason: string,
  ): Promise<false> {
    await this.prisma.cgFollowUp.createMany({
      data: [
        {
          salonId: conv.salonId!,
          conversationId: conv.id,
          contactKey: conv.contactKey!,
          kind: j.kind,
          category: CONCIERGE_FOLLOW_UPS[j.kind],
          dedupeKey: `skip:${j.key}`.slice(0, 200),
          status: 'SKIPPED',
          reason,
        },
      ],
      skipDuplicates: true,
    });
    return false;
  }

  async follow(j: FollowJob): Promise<boolean> {
    const conv = await this.prisma.cgConversation.findUnique({
      where: { id: j.conversationId },
    });
    if (!conv?.salonId || !conv.contactKey || conv.channel !== 'WHATSAPP')
      return false;
    const salonId = conv.salonId;
    const category = CONCIERGE_FOLLOW_UPS[j.kind];
    const no = (reason: string) => this.skip(j, conv, reason);
    const [cfg, s] = await Promise.all([
      this.config.config(),
      this.config.settings(salonId),
    ]);
    if (
      !conciergeFlag('CONCIERGE_PROACTIVE_ENABLED') ||
      !conciergeFlag('CONCIERGE_WHATSAPP_ENABLED')
    )
      return no('SERVER_OFF');
    if (!s.followUps[j.kind]) return no('OWNER_OFF');
    if (s.paused || !(await this.config.salonOn(salonId))) return no('PAUSED');
    if (conv.state !== 'AI') return no('PERSON_ANSWERING');

    const reminder = j.kind === 'REMINDER_DAY' || j.kind === 'REMINDER_SOON';
    const consent = await this.prisma.cgConsent.findUnique({
      where: { salonId_contactKey: { salonId, contactKey: conv.contactKey } },
    });
    if (consent?.stopped && !reminder && j.kind !== 'SLOT_OPENED')
      return no('STOPPED');
    if (category === 'MARKETING' && !consent?.marketing)
      return no('NO_PERMISSION');
    const phone = normalizeContactPhone(
      conv.contactPhone ? `+${conv.contactPhone}` : null,
    );
    const hash = phone && suppressionHash(phone);
    if (
      hash &&
      (await this.prisma.contactSuppression.findFirst({
        where: { phoneHash: hash },
        select: { phoneHash: true },
      }))
    )
      return no('BLOCKED');
    // With no phone or no key the block list cannot be read, so marketing is not sent.
    if (category === 'MARKETING' && !hash) return no('CANNOT_CHECK_BLOCKLIST');

    const salon = await this.tools.salon(salonId);
    if (!reminder) {
      const hour = Number(
        new Intl.DateTimeFormat('en-GB', {
          hour: '2-digit',
          hourCycle: 'h23',
          timeZone: salon.zone,
        }).format(new Date()),
      );
      if (hour >= cfg.quietHours.from || hour < cfg.quietHours.to) {
        const wait = ((cfg.quietHours.to - hour + 24) % 24 || 24) * HOUR;
        await this.jobs.add({
          kind: 'FOLLOW',
          dedupeKey: `quiet:${j.key}:${new Date().toISOString().slice(0, 10)}`,
          runAt: new Date(Date.now() + wait),
          payload: j,
        });
        return false;
      }
    }
    if (category === 'MARKETING') {
      const sent = await this.prisma.cgFollowUp.count({
        where: {
          salonId,
          contactKey: conv.contactKey,
          category,
          status: 'SENT',
          createdAt: { gte: new Date(Date.now() - 30 * DAY) },
        },
      });
      if (sent >= s.maxMarketingPerMonth) return no('MONTHLY_CAP');
      const m = await this.chats.month(salonId);
      if (m.budgetPaise !== null && m.totalPaise >= m.budgetPaise)
        return no('BUDGET_USED');
    }

    let when = '';
    if (j.bookingId) {
      const b = await this.prisma.booking.findUnique({
        where: { id: j.bookingId },
        select: { status: true, slotStart: true },
      });
      if (!b || b.slotStart.toISOString() !== j.slotStart)
        return no('BOOKING_MOVED');
      if (reminder ? b.status !== 'CONFIRMED' : b.status !== 'COMPLETED')
        return no('BOOKING_STATUS');
      when = this.agent.when(
        j.slotStart,
        salon.zone,
        (conv.language as ConciergeLanguage | null) ?? 'en',
      );
    }
    if (
      j.kind === 'ABANDONED' &&
      (conv.pendingId !== j.proposalId || !conv.pending)
    )
      return no('NO_LONGER_OPEN');

    const l = (conv.language as ConciergeLanguage | null) ?? 'en';
    let template:
      { name: string; language: string; params: string[] } | undefined;
    if (!windowOpen(conv, cfg.windowHours)) {
      const rows = await this.prisma.cgTemplate.findMany({
        where: {
          accountId: conv.waAccountId!,
          kind: j.kind,
          status: 'APPROVED',
        },
      });
      const t =
        rows.find((r) => r.language.startsWith(l === 'hi' ? 'hi' : 'en')) ??
        rows[0];
      if (!t) return no('NO_APPROVED_TEMPLATE');
      template = {
        name: t.name,
        language: t.language,
        params: when ? [salon.name, when] : [salon.name],
      };
    }
    // Claimed before sending: a repeated job can never send the same message twice.
    const claim = await this.prisma.cgFollowUp.createMany({
      data: [
        {
          salonId,
          conversationId: conv.id,
          contactKey: conv.contactKey,
          kind: j.kind,
          category,
          dedupeKey: j.key.slice(0, 200),
          status: 'SENT',
        },
      ],
      skipDuplicates: true,
    });
    if (!claim.count) return false;
    await this.chats.say(
      conv,
      this.text(j, l, salon.name, siteUrl() + salon.path, when),
      template,
    );
    return true;
  }

  private text(
    j: FollowJob,
    l: ConciergeLanguage,
    salon: string,
    url: string,
    when: string,
  ): Reply {
    const stop = say(
      l,
      ' Write STOP to end these.',
      ' बंद करने के लिए STOP लिखें।',
      ' Band karne ke liye STOP likhein.',
    );
    const book = {
      id: 'book',
      label: say(l, 'Book a visit', 'बुक करें', 'Book karein'),
      primary: true,
    };
    const rate = [5, 4, 3, 2, 1].map((n) => ({
      id: `rate:${n}`,
      label: '★'.repeat(n),
    }));
    switch (j.kind) {
      case 'REMINDER_DAY':
      case 'REMINDER_SOON':
        return reply(
          say(
            l,
            `Reminder: your visit at ${salon} is on ${when}.`,
            `याद दिला दें: ${salon} में आपकी विज़िट ${when} को है।`,
            `Reminder: ${salon} mein aapki visit ${when} ko hai.`,
          ),
          {
            actions: [
              {
                id: `move:${j.bookingId}`,
                label: say(l, 'Change time', 'समय बदलें', 'Time badlein'),
              },
              {
                id: `cancel:${j.bookingId}`,
                label: say(
                  l,
                  'Cancel booking',
                  'बुकिंग रद्द करें',
                  'Booking cancel karein',
                ),
              },
            ],
          },
        );
      case 'SLOT_OPENED':
        return { ...this.openedText(l), actions: [book] };
      case 'ABANDONED':
        return reply(
          say(
            l,
            'Your booking is not finished. Would you like to go on?',
            'आपकी बुकिंग पूरी नहीं हुई है। क्या आप आगे बढ़ना चाहेंगे?',
            'Aapki booking poori nahi hui hai. Aage badhna chahenge?',
          ),
          {
            actions: [
              {
                id: 'times',
                label: say(l, 'Continue', 'आगे बढ़ें', 'Continue'),
                primary: true,
              },
              { id: 'no', label: say(l, 'No, thanks', 'नहीं', 'Nahi') },
            ],
          },
        );
      case 'FEEDBACK':
      case 'REVIEW':
        return reply(
          say(
            l,
            `How was your visit at ${salon}?`,
            `${salon} में आपका अनुभव कैसा रहा?`,
            `${salon} mein aapki visit kaisi rahi?`,
          ),
          { actions: rate },
        );
      case 'REPEAT':
        return reply(
          say(
            l,
            `It is about time for your next visit at ${salon}.`,
            `${salon} में आपकी अगली विज़िट का समय हो गया है।`,
            `${salon} mein aapki next visit ka time ho gaya hai.`,
          ) + stop,
          { actions: [book] },
        );
      case 'INACTIVE':
        return reply(
          say(
            l,
            `We have not seen you at ${salon} for a while. You are welcome any time.`,
            `आप काफ़ी समय से ${salon} नहीं आए। आपका हमेशा स्वागत है।`,
            `Aap kaafi time se ${salon} nahi aaye. Aapka hamesha swagat hai.`,
          ) + stop,
          { actions: [book] },
        );
      case 'BIRTHDAY':
        return reply(
          say(
            l,
            `Happy birthday from ${salon}!`,
            `${salon} की ओर से जन्मदिन की शुभकामनाएँ!`,
            `${salon} ki taraf se happy birthday!`,
          ) + stop,
          { actions: [book] },
        );
      case 'ANNIVERSARY':
        return reply(
          say(
            l,
            `Happy anniversary from ${salon}!`,
            `${salon} की ओर से सालगिरह की शुभकामनाएँ!`,
            `${salon} ki taraf se happy anniversary!`,
          ) + stop,
          { actions: [book] },
        );
      case 'REFERRAL':
        return reply(
          say(
            l,
            `If you liked ${salon}, you can share this page with a friend: ${url}`,
            `अगर आपको ${salon} पसंद आया, तो यह पेज दोस्त को भेज सकते हैं: ${url}`,
            `Agar aapko ${salon} pasand aaya, toh yeh page friend ko bhej sakte hain: ${url}`,
          ) + stop,
        );
    }
  }

  // ---------- once a day ----------

  private planDaily() {
    // 10:30 in India: 05:00 UTC.
    const at = new Date();
    at.setUTCHours(5, 0, 0, 0);
    if (at.getTime() < Date.now()) at.setTime(at.getTime() + DAY);
    return this.jobs.add({
      kind: 'DAILY',
      dedupeKey: `daily:${at.toISOString().slice(0, 10)}`,
      payload: {},
      runAt: at,
    });
  }

  async daily() {
    await this.planDaily();
    await this.cleanUp();
    if (!conciergeFlag('CONCIERGE_PROACTIVE_ENABLED')) return;
    const day = new Date().toISOString().slice(0, 10);
    const consents = await this.prisma.cgConsent.findMany({
      where: { marketing: true, stopped: false },
      orderBy: { id: 'asc' },
      take: 5000,
    });
    for (const c of consents) {
      const conv = await this.prisma.cgConversation.findFirst({
        where: {
          salonId: c.salonId,
          contactKey: c.contactKey,
          channel: 'WHATSAPP',
          state: 'AI',
        },
      });
      if (!conv) continue;
      const s = await this.config.settings(c.salonId);
      const add = (kind: ConciergeFollowUpKind, per: string) =>
        s.followUps[kind]
          ? this.jobs.add({
              kind: 'FOLLOW',
              dedupeKey: `fu:${kind}:${conv.id}:${per}`,
              payload: {
                kind,
                conversationId: conv.id,
                key: `${kind}:${conv.id}:${per}`,
              },
            })
          : null;
      const visits = await this.visits(conv);
      const last = visits[0]?.getTime();
      const open = await this.prisma.booking.count({
        where: {
          salonId: c.salonId,
          slotStart: { gt: new Date() },
          status: { in: ['CONFIRMED', 'PENDING_PAYMENT'] },
          OR: await this.whose(conv),
        },
      });
      if (last && !open) {
        const since = Date.now() - last;
        const gaps = visits
          .slice(1)
          .map((v, i) => visits[i].getTime() - v.getTime())
          .sort((a, b) => a - b);
        const usual =
          gaps.length >= 2 ? gaps[Math.floor(gaps.length / 2)] : null; // their own rhythm, never a guess
        if (since > s.inactiveDays * DAY)
          await add('INACTIVE', new Date(last).toISOString().slice(0, 10));
        else if (usual && usual >= 7 * DAY && since >= usual)
          await add('REPEAT', new Date(last).toISOString().slice(0, 10));
      }
      const happy = await this.prisma.cgFeedback.findUnique({
        where: { conversationId: conv.id },
      });
      if (happy && happy.rating >= 4) await add('REFERRAL', day.slice(0, 4));
      const p = conv.customerId
        ? await this.prisma.cgPreference.findUnique({
            where: { userId: conv.customerId },
          })
        : null;
      if (p?.personalization && p.birthday === day.slice(5))
        await add('BIRTHDAY', day);
      if (p?.personalization && p.anniversary === day.slice(5))
        await add('ANNIVERSARY', day);
    }
  }

  private async whose(
    conv: CgConversation,
  ): Promise<Prisma.BookingWhereInput[]> {
    const ids = (
      await this.prisma.cgBooking.findMany({
        where: { conversationId: conv.id, bookingId: { not: null } },
        select: { bookingId: true },
        take: 200,
      })
    ).flatMap((r) => r.bookingId ?? []);
    return [
      { id: { in: ids } },
      ...(conv.customerId ? [{ customerId: conv.customerId }] : []),
    ];
  }
  private async visits(conv: CgConversation) {
    return (
      await this.prisma.booking.findMany({
        where: {
          salonId: conv.salonId!,
          status: 'COMPLETED',
          OR: await this.whose(conv),
        },
        orderBy: { slotStart: 'desc' },
        take: 10,
        select: { slotStart: true },
      })
    ).map((b) => b.slotStart);
  }

  /** Chats and photos are deleted after the time the salon chose; working records after a short while. */
  async cleanUp() {
    const salons = await this.prisma.cgConversation.findMany({
      distinct: ['salonId'],
      select: { salonId: true },
    });
    let n = 0;
    for (const { salonId } of salons) {
      const days = salonId
        ? (await this.config.settings(salonId)).retentionDays
        : 90;
      const old = await this.prisma.cgConversation.findMany({
        where: {
          salonId,
          lastMessageAt: { lt: new Date(Date.now() - days * DAY) },
        },
        select: { id: true },
        take: 500,
      });
      n += await this.erase(old.map((c) => c.id));
    }
    const ago = (d: number) => ({ lt: new Date(Date.now() - d * DAY) });
    await this.prisma.cgJob.deleteMany({
      where: {
        OR: [
          { status: 'DONE', doneAt: ago(14) },
          { status: 'DEAD', createdAt: ago(60) },
        ],
      },
    });
    await this.prisma.cgLinkCode.deleteMany({ where: { createdAt: ago(1) } });
    await this.prisma.cgToolCall.deleteMany({ where: { createdAt: ago(180) } });
    await this.prisma.cgWait.deleteMany({ where: { createdAt: ago(90) } });
    if (n) this.logger.log(`Deleted ${n} old Concierge chats`);
  }

  async erase(ids: string[]): Promise<number> {
    if (!ids.length) return 0;
    const photos = await this.prisma.cgMessage.findMany({
      where: { conversationId: { in: ids }, imageKey: { not: null } },
      select: { imageKey: true },
    });
    for (const p of photos)
      await this.storage.delete(p.imageKey!).catch(() => undefined);
    await this.prisma.cgWait.deleteMany({
      where: { conversationId: { in: ids } },
    });
    return (
      await this.prisma.cgConversation.deleteMany({
        where: { id: { in: ids } },
      })
    ).count;
  }
}
