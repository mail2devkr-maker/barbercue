import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CgConversation, CgWaAccount, Prisma } from '@prisma/client';
import {
  CONCIERGE_LIMITS,
  type ConciergeAction,
  type ConciergeCard,
  type ConciergeLanguage,
} from '@barbercue/shared';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import sharp from 'sharp';
import { transcriberFromEnv } from '../../assistant/assistant-transcriber';
import { PrismaService } from '../../prisma/prisma.service';
import { PrivateObjectStorageService } from '../../storage/private-object-storage.service';
import {
  cgError,
  cgNotFound,
  conciergeFlag,
  ConciergeConfigService,
} from '../concierge-config.service';
import {
  ConciergeConversationsService,
  windowOpen,
  type Inbound,
} from '../concierge-conversations.service';
import {
  ConciergeJobsService,
  PermanentJobError,
} from '../concierge-jobs.service';
import { ConciergeToolsService } from '../concierge-tools.service';
import { reply, sha } from '../concierge-support';
import { say } from '../concierge-understand';
import { WaAccountsService } from './wa-accounts.service';
import { WaError, WaProviderHolder, type WaPayload } from './wa-provider';
import { renderWa, templatePayload } from './wa-render';

/* The parts of Meta's webhook we read. Everything is optional: it is outside data. */
interface WaMessage {
  id?: string;
  from?: string;
  from_user_id?: string;
  to?: string;
  type?: string;
  timestamp?: string;
  text?: { body?: string };
  interactive?: {
    button_reply?: { id?: string };
    list_reply?: { id?: string };
  };
  button?: { payload?: string; text?: string };
  image?: { id?: string; caption?: string };
  audio?: { id?: string };
  location?: { latitude?: number; longitude?: number };
}
interface WaStatus {
  id?: string;
  status?: string;
  errors?: { code?: number }[];
  pricing?: { billable?: boolean; category?: string; type?: string };
}
interface WaValue {
  metadata?: { phone_number_id?: string };
  contacts?: {
    wa_id?: string;
    user_id?: string;
    profile?: { name?: string };
  }[];
  messages?: WaMessage[];
  statuses?: WaStatus[];
  message_echoes?: WaMessage[];
  event?: string;
}
interface InJob {
  phoneNumberId: string;
  message: WaMessage;
  name: string | null;
}

const RANK: Record<string, number> = {
  QUEUED: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
};

@Injectable()
export class WaChannelService implements OnModuleInit {
  private readonly logger = new Logger(WaChannelService.name);
  private readonly transcriber = transcriberFromEnv();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: ConciergeJobsService,
    private readonly accounts: WaAccountsService,
    private readonly holder: WaProviderHolder,
    private readonly chats: ConciergeConversationsService,
    private readonly config: ConciergeConfigService,
    private readonly tools: ConciergeToolsService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  onModuleInit() {
    this.jobs.on<InJob>('WA_IN', (p) => this.inbound(p));
    this.jobs.on<InJob>('WA_ECHO', (p) => this.echo(p));
    this.jobs.on<{ messageId: string }>('WA_SEND', (p) =>
      this.send(p.messageId),
    );
    this.jobs.on<{ status: WaStatus }>('WA_STATUS', (p) =>
      this.status(p.status),
    );
  }

  // ---------- webhook ----------

  challenge(q: Record<string, unknown>): string {
    const want = process.env.CONCIERGE_META_VERIFY_TOKEN;
    const got = q['hub.verify_token'];
    const challenge = q['hub.challenge'];
    if (
      !conciergeFlag('CONCIERGE_WHATSAPP_ENABLED') ||
      !want ||
      typeof got !== 'string' ||
      typeof challenge !== 'string' ||
      !same(got, want) ||
      !/^[\w-]{1,200}$/.test(challenge)
    )
      throw cgNotFound();
    return challenge;
  }

  /** Checks Meta's signature over the exact bytes, stores the work, and answers at once. */
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    if (!conciergeFlag('CONCIERGE_WHATSAPP_ENABLED')) throw cgNotFound();
    const secret = process.env.CONCIERGE_META_APP_SECRET;
    if (
      !secret ||
      !raw ||
      !signature ||
      !same(
        signature,
        `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`,
      )
    )
      throw cgError(
        'CONCIERGE_BAD_SIGNATURE',
        'Not accepted.',
        HttpStatus.UNAUTHORIZED,
      );
    let body: {
      object?: string;
      entry?: {
        id?: string;
        changes?: { field?: string; value?: WaValue }[];
      }[];
    };
    try {
      body = JSON.parse(raw.toString('utf8')) as typeof body;
    } catch {
      throw cgError('CONCIERGE_BAD_BODY', 'Not accepted.');
    }
    if (body.object !== 'whatsapp_business_account') return { ok: true };
    for (const entry of body.entry ?? [])
      for (const ch of entry.changes ?? [])
        await this.store(entry.id ?? '', ch.field ?? '', ch.value ?? {});
    return { ok: true };
  }

  async store(wabaId: string, field: string, v: WaValue) {
    if (field === 'account_update') {
      if (v.event === 'PARTNER_REMOVED' || v.event === 'ACCOUNT_DELETED')
        await this.prisma.cgWaAccount.updateMany({
          where: { wabaId },
          data: {
            status: 'DISCONNECTED',
            tokenCipher: null,
            pinCipher: null,
            lastError: 'Disconnected in WhatsApp',
          },
        });
      return;
    }
    const phoneNumberId = v.metadata?.phone_number_id;
    // The salon is found only from the verified number id, never from anything a customer writes.
    const account = phoneNumberId
      ? await this.prisma.cgWaAccount.findUnique({ where: { phoneNumberId } })
      : null;
    if (!account || !phoneNumberId || account.wabaId !== wabaId) return;
    if (
      !account.lastWebhookAt ||
      Date.now() - account.lastWebhookAt.getTime() > 60_000
    )
      await this.prisma.cgWaAccount.update({
        where: { id: account.id },
        data: { lastWebhookAt: new Date() },
      });
    for (const s of v.statuses ?? [])
      if (s.id && s.status)
        await this.jobs.add({
          kind: 'WA_STATUS',
          dedupeKey: `st:${s.id}:${s.status}`,
          payload: { status: s },
        });
    if (account.status === 'DISCONNECTED') return;
    for (const m of v.messages ?? []) {
      const who = m.from_user_id ?? m.from;
      if (!m.id || !who) continue;
      const c =
        v.contacts?.find(
          (x) => x.user_id === m.from_user_id || x.wa_id === m.from,
        ) ?? v.contacts?.[0];
      await this.jobs.add({
        kind: 'WA_IN',
        dedupeKey: `in:${m.id}`,
        orderKey: `in:${phoneNumberId}:${m.from ?? who}`,
        payload: { phoneNumberId, message: m, name: c?.profile?.name ?? null },
      });
    }
    if (field === 'smb_message_echoes')
      for (const m of v.message_echoes ?? [])
        if (m.id && m.to)
          await this.jobs.add({
            kind: 'WA_ECHO',
            dedupeKey: `echo:${m.id}`,
            payload: { phoneNumberId, message: m, name: null },
          });
  }

  // ---------- customer -> salon ----------

  /** One chat per person and number, whether Meta sends the phone, its own user id, or both. */
  private async conversation(
    a: CgWaAccount,
    m: { phone?: string; userId?: string },
    name: string | null,
  ): Promise<CgConversation> {
    const phone = m.phone && /^\d{8,15}$/.test(m.phone) ? m.phone : null;
    const key = m.userId ?? phone;
    if (!key) throw new PermanentJobError('No sender');
    const rows = await this.prisma.cgConversation.findMany({
      where: {
        waAccountId: a.id,
        contactKey: { in: [m.userId, phone].flatMap((x) => x ?? []) },
      },
    });
    let conv = rows.find((r) => r.contactKey === m.userId) ?? rows[0];
    if (conv && m.userId && conv.contactKey !== m.userId) {
      // First time Meta sends its lasting id for this phone: keep the person's history under it.
      const from = conv.contactKey!;
      const to = m.userId;
      await this.prisma.$transaction([
        this.prisma.cgConversation.update({
          where: { id: conv.id },
          data: { contactKey: to },
        }),
        this.prisma.cgWaLink.updateMany({
          where: { waAccountId: a.id, contactKey: from },
          data: { contactKey: to },
        }),
        this.prisma.cgBooking.updateMany({
          where: { conversationId: conv.id, contactKey: from },
          data: { contactKey: to },
        }),
        this.prisma.cgFollowUp.updateMany({
          where: { conversationId: conv.id, contactKey: from },
          data: { contactKey: to },
        }),
        this.prisma
          .$executeRaw`UPDATE "cg_consents" SET "contactKey" = ${to} WHERE "contactKey" = ${from} AND "salonId" = ${conv.salonId ?? a.salonId}
          AND NOT EXISTS (SELECT 1 FROM "cg_consents" x WHERE x."salonId" = ${conv.salonId ?? a.salonId} AND x."contactKey" = ${to})`,
      ]);
    }
    const seen = {
      ...(phone ? { contactPhone: phone } : {}),
      ...(name
        ? {
            contactName:
              name
                // eslint-disable-next-line no-control-regex -- stripping control characters is the point
                .replace(/[\u0000-\u001f<>]/g, ' ')
                .trim()
                .slice(0, 60) || null,
          }
        : {}),
    };
    if (conv)
      return this.prisma.cgConversation.update({
        where: { id: conv.id },
        data: seen,
      });
    const link = await this.prisma.cgWaLink.findUnique({
      where: { waAccountId_contactKey: { waAccountId: a.id, contactKey: key } },
    });
    conv = await this.prisma.cgConversation.upsert({
      where: { waAccountId_contactKey: { waAccountId: a.id, contactKey: key } },
      create: {
        channel: 'WHATSAPP',
        scope: 'SALON',
        salonId: a.salonId,
        waAccountId: a.id,
        contactKey: key,
        customerId: link?.userId ?? null,
        ...seen,
      },
      update: {},
    });
    return conv;
  }

  private async inbound({ phoneNumberId, message: m, name }: InJob) {
    const a = await this.prisma.cgWaAccount.findUnique({
      where: { phoneNumberId },
    });
    if (!a || a.status === 'DISCONNECTED') return;
    const conv = await this.conversation(
      a,
      { phone: m.from, userId: m.from_user_id },
      name,
    );
    const l = (conv.language as ConciergeLanguage | null) ?? 'en';
    void this.holder.provider
      .typing(this.accounts.creds(a), m.id!)
      .catch(() => undefined);

    const text = m.text?.body?.slice(0, CONCIERGE_LIMITS.maxText);
    if (text && (await this.tryLink(a, conv, text))) return;

    const action =
      m.interactive?.button_reply?.id ??
      m.interactive?.list_reply?.id ??
      m.button?.payload;
    if (
      a.branchSalonIds.length &&
      (await this.branch(a, conv, action, m.id!, l))
    )
      return;

    const inb: Inbound = { externalId: m.id! };
    const cannot = async (msg: string) => {
      if (
        await this.prisma.cgMessage.findUnique({
          where: {
            conversationId_externalId: {
              conversationId: conv.id,
              externalId: `note:${m.id}`,
            },
          },
        })
      )
        return;
      await this.prisma.cgConversation.update({
        where: { id: conv.id },
        data: { lastInboundAt: new Date() },
      });
      if (conv.state === 'AI') await this.chats.say(conv, reply(msg));
    };
    switch (m.type) {
      case 'text':
        inb.text = text;
        break;
      case 'interactive':
      case 'button':
        inb.action = action?.slice(0, 200);
        break;
      case 'location':
        if (
          m.location?.latitude !== undefined &&
          m.location.longitude !== undefined
        )
          inb.location = {
            lat: m.location.latitude,
            lng: m.location.longitude,
          };
        break;
      case 'image': {
        if (!(await this.config.feature(conv.salonId, 'images')))
          return cannot(
            say(
              l,
              'I cannot open photos here. Please describe what you want.',
              'मैं यहाँ फ़ोटो नहीं देख सकता। कृपया लिखकर बताएँ।',
              'Main yahan photo nahi dekh sakta. Likh kar batayein.',
            ),
          );
        const file = await this.holder.provider.media(
          this.accounts.creds(a),
          m.image?.id ?? '',
          CONCIERGE_LIMITS.maxImageBytes,
        );
        const saved = await this.savePhoto(conv.id, file.body);
        if (!saved)
          return cannot(
            say(
              l,
              'I could not open that photo. Please send a JPG or PNG.',
              'यह फ़ोटो नहीं खुली। कृपया JPG या PNG भेजें।',
              'Yeh photo nahi khuli. JPG ya PNG bhejein.',
            ),
          );
        Object.assign(inb, saved, m.image?.caption ? { text: undefined } : {});
        break;
      }
      case 'audio': {
        if (
          !this.transcriber.available ||
          !(await this.config.feature(conv.salonId, 'voice'))
        )
          return cannot(
            say(
              l,
              'I cannot listen to voice notes yet. Please type your message.',
              'मैं अभी वॉइस नोट नहीं सुन सकता। कृपया लिखकर भेजें।',
              'Main abhi voice note nahi sun sakta. Type karke bhejein.',
            ),
          );
        const file = await this.holder.provider.media(
          this.accounts.creds(a),
          m.audio?.id ?? '',
          2 * 1024 * 1024,
        );
        const heard = (
          await this.transcriber.transcribe(
            file.body,
            file.mime,
            l === 'en' ? 'en' : 'hi',
          )
        ).text?.trim();
        if (!heard)
          return cannot(
            say(
              l,
              'I could not understand that voice note. Please type it.',
              'मैं वह वॉइस नोट समझ नहीं पाया। कृपया लिखें।',
              'Main woh voice note samajh nahi paya. Type karein.',
            ),
          );
        inb.text = heard.slice(0, CONCIERGE_LIMITS.maxText);
        break;
      }
      default:
    }
    if (!inb.text && !inb.action && !inb.location && !inb.image)
      return cannot(
        say(
          l,
          'I can read text, photos and buttons here. Please type your message.',
          'मैं यहाँ टेक्स्ट, फ़ोटो और बटन समझता हूँ। कृपया लिखकर भेजें।',
          'Main yahan text, photo aur button samajhta hoon. Type karke bhejein.',
        ),
      );
    await this.chats.receive(conv.id, inb);
  }

  /** Re-encoding drops location data and anything hidden in the file. */
  async savePhoto(
    convId: string,
    body: Buffer,
  ): Promise<{ image: Buffer; imageKey?: string } | null> {
    const image = await sharp(body, {
      failOn: 'error',
      limitInputPixels: 40_000_000,
    })
      .rotate()
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer()
      .catch(() => null);
    if (!image) return null;
    if (!this.storage.isConfigured) return { image };
    const imageKey = `concierge/${convId}/${randomUUID()}.jpg`;
    await this.storage.put(imageKey, image, 'image/jpeg');
    return { image, imageKey };
  }

  /** A number shared by several branches asks which one first; the choice sticks to the chat. */
  private async branch(
    a: CgWaAccount,
    conv: CgConversation,
    action: string | undefined,
    id: string,
    l: ConciergeLanguage,
  ): Promise<boolean> {
    const ctx = conv.context as { branch?: boolean };
    const allowed = [a.salonId, ...a.branchSalonIds];
    const pick = action?.startsWith('branch:') ? action.slice(7) : null;
    if (pick && allowed.includes(pick)) {
      const next = await this.prisma.cgConversation.update({
        where: { id: conv.id },
        data: {
          salonId: pick,
          context: { branch: true },
          pending: Prisma.DbNull,
          pendingId: null,
        },
      });
      await this.chats.receive(next.id, { externalId: id, text: 'hi' });
      return true;
    }
    if (ctx.branch || conv.state !== 'AI') return false;
    const rows = await this.prisma.salon.findMany({
      where: { id: { in: allowed }, status: 'ACTIVE' },
      select: { id: true, name: true, addressLine: true },
    });
    if (rows.length < 2) return false;
    await this.prisma.cgConversation.update({
      where: { id: conv.id },
      data: { lastInboundAt: new Date() },
    });
    await this.chats.say(
      conv,
      reply(say(l, 'Which branch?', 'कौन सी शाखा?', 'Kaunsi branch?'), {
        actions: rows.map((r) => ({
          id: `branch:${r.id}`,
          label: r.name,
          hint: r.addressLine,
        })),
      }),
    );
    return true;
  }

  private async echo({ phoneNumberId, message: m }: InJob) {
    const a = await this.prisma.cgWaAccount.findUnique({
      where: { phoneNumberId },
    });
    if (
      !a ||
      (await this.prisma.cgMessage.findFirst({ where: { externalId: m.id } }))
    )
      return;
    await this.chats.echoed(
      await this.conversation(a, { phone: m.to }, null),
      m.id!,
      m.text?.body ?? '',
    );
  }

  // ---------- joining a FastQue account ----------

  /**
   * The code is made on the signed-in website and sent from the person's own WhatsApp, so it proves
   * both sides. A matching phone number alone never joins anything.
   */
  private async tryLink(
    a: CgWaAccount,
    conv: CgConversation,
    text: string,
  ): Promise<boolean> {
    const code = /^\s*LINK[- ]?([A-Z2-9]{10})\s*$/i
      .exec(text)?.[1]
      ?.toUpperCase();
    if (!code) return false;
    const l = (conv.language as ConciergeLanguage | null) ?? 'en';
    await this.prisma.cgConversation.update({
      where: { id: conv.id },
      data: { lastInboundAt: new Date() },
    });
    const tries = await this.prisma.cgAudit.count({
      where: {
        type: 'LINK_FAILED',
        createdAt: { gte: new Date(Date.now() - 86_400_000) },
        detail: { path: ['conversationId'], equals: conv.id },
      },
    });
    const row =
      tries < 5
        ? await this.prisma.cgLinkCode.findUnique({
            where: { codeHash: sha(code) },
          })
        : null;
    const used =
      row &&
      (
        await this.prisma.cgLinkCode.updateMany({
          where: {
            codeHash: row.codeHash,
            usedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: { usedAt: new Date() },
        })
      ).count === 1;
    if (!row || !used) {
      await this.prisma.cgAudit.create({
        data: {
          salonId: conv.salonId,
          type: 'LINK_FAILED',
          detail: { conversationId: conv.id },
        },
      });
      await this.chats.say(
        conv,
        reply(
          say(
            l,
            'That code did not work. Please make a new one on FastQue.',
            'यह कोड नहीं चला। कृपया FastQue पर नया कोड बनाएँ।',
            'Yeh code nahi chala. FastQue par naya code banayein.',
          ),
        ),
      );
      return true;
    }
    await this.prisma.$transaction([
      this.prisma.cgWaLink.upsert({
        where: {
          waAccountId_contactKey: {
            waAccountId: a.id,
            contactKey: conv.contactKey!,
          },
        },
        create: {
          waAccountId: a.id,
          contactKey: conv.contactKey!,
          contactPhone: conv.contactPhone,
          userId: row.userId,
        },
        update: { userId: row.userId, contactPhone: conv.contactPhone },
      }),
      this.prisma.cgConversation.update({
        where: { id: conv.id },
        data: {
          customerId: row.userId,
          context:
            conv.context && (conv.context as { branch?: boolean }).branch
              ? { branch: true }
              : {},
          pending: Prisma.DbNull,
          pendingId: null,
        },
      }),
      this.prisma.cgAudit.create({
        data: {
          salonId: conv.salonId,
          actorUserId: row.userId,
          type: 'LINKED',
          detail: { conversationId: conv.id },
        },
      }),
    ]);
    await this.chats.say(
      conv,
      reply(
        say(
          l,
          'This WhatsApp is now joined to your FastQue account. You can undo it in your account at any time.',
          'यह WhatsApp अब आपके FastQue खाते से जुड़ गया है। आप इसे अपने खाते में कभी भी हटा सकते हैं।',
          'Yeh WhatsApp ab aapke FastQue account se jud gaya hai. Aap ise account mein kabhi bhi hata sakte hain.',
        ),
      ),
    );
    return true;
  }

  // ---------- salon -> customer ----------

  private async send(messageId: string) {
    const m = await this.prisma.cgMessage.findUnique({
      where: { id: messageId },
      include: { conversation: true },
    });
    if (!m || m.externalId || m.status !== 'QUEUED') return; // already sent
    const conv = m.conversation;
    const fail = async (error: string): Promise<never> => {
      await this.prisma.cgMessage.update({
        where: { id: m.id },
        data: { status: 'FAILED', error: error.slice(0, 200) },
      });
      throw new PermanentJobError(error);
    };
    const a = conv.waAccountId
      ? await this.prisma.cgWaAccount.findUnique({
          where: { id: conv.waAccountId },
        })
      : null;
    if (
      !conciergeFlag('CONCIERGE_WHATSAPP_ENABLED') ||
      !a ||
      a.status === 'DISCONNECTED'
    )
      return fail('WhatsApp is disconnected');
    const template = (
      m.evidence as {
        template?: { name: string; language: string; params: string[] };
      } | null
    )?.template;
    const cfg = await this.config.config();
    if (!template && !windowOpen(conv, cfg.windowHours))
      return fail('The 24-hour reply window is closed');
    const l = (conv.language as ConciergeLanguage | null) ?? 'en';
    const payload: WaPayload = template
      ? templatePayload(template)
      : renderWa(
          {
            text: m.text,
            cards: (m.cards ?? []) as unknown as ConciergeCard[],
            actions: (m.actions ?? []) as unknown as ConciergeAction[],
          },
          say(l, 'Choose', 'चुनें', 'Choose karein'),
        );
    // A phone is the safest address; Meta's own id is used when the number is hidden.
    const to = conv.contactPhone ?? conv.contactKey!;
    try {
      const externalId = await this.holder.provider.send(
        this.accounts.creds(a),
        to,
        payload,
      );
      await this.prisma.cgMessage.update({
        where: { id: m.id },
        data: { externalId, status: 'SENT' },
      });
    } catch (e) {
      if (e instanceof WaError && e.code === 190)
        await this.prisma.cgWaAccount.update({
          where: { id: a.id },
          data: {
            status: 'ERROR',
            lastError: 'Meta no longer accepts the access. Connect again.',
          },
        });
      if (e instanceof WaError && !e.retry) return fail(e.message);
      throw e;
    }
  }

  private async status(s: WaStatus) {
    const m = await this.prisma.cgMessage.findFirst({
      where: { externalId: s.id },
      include: {
        conversation: {
          select: { salonId: true, id: true, waAccountId: true },
        },
      },
    });
    if (!m) {
      // A receipt can overtake the saved id of its own message by a moment.
      throw new WaError(
        'Receipt for a message that is not stored yet',
        null,
        true,
      );
    }
    const next = s.status!.toUpperCase();
    if (next === 'FAILED')
      await this.prisma.cgMessage.update({
        where: { id: m.id },
        data: {
          status: 'FAILED',
          error: `WhatsApp code ${s.errors?.[0]?.code ?? 'unknown'}`,
        },
      });
    else if (next in RANK && (RANK[m.status] ?? -1) < RANK[next])
      await this.prisma.cgMessage.update({
        where: { id: m.id },
        data: { status: next },
      });
    if (next === 'DELIVERED' || next === 'READ')
      await this.charge(m.conversation, s);
  }

  /** One usage row per delivered message, priced from the admin's own rate table; unknown stays unknown. */
  private async charge(
    conv: { salonId: string | null; id: string; waAccountId: string | null },
    s: WaStatus,
  ) {
    const { whatsappRates: rates } = await this.config.config();
    const category = (s.pricing?.category ?? 'service').toLowerCase();
    let costPaise: number | null = category.startsWith('marketing')
      ? rates.marketingPaise
      : category === 'utility' || category === 'authentication'
        ? rates.utilityPaise
        : rates.servicePaise;
    if (s.pricing?.billable === false) costPaise = 0;
    await this.prisma.cgUsage.createMany({
      data: [
        {
          salonId: conv.salonId,
          conversationId: conv.id,
          channel: 'WHATSAPP',
          kind: 'WHATSAPP',
          provider: this.holder.provider.name,
          category,
          externalId: s.id,
          costPaise,
        },
      ],
      skipDuplicates: true,
    });
  }
}

const same = (a: string, b: string) => {
  const x = Buffer.from(sha(a));
  return timingSafeEqual(x, Buffer.from(sha(b)));
};
