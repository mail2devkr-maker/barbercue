import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { SaLead } from '@prisma/client';
import {
  SALES_CLOSED,
  type LeadNeed,
  type SalesChannel,
  type SalesLanguage,
  type SalesSegment,
  type SalesStatus,
} from '@barbercue/shared';
import { transcriberFromEnv } from '../assistant/assistant-transcriber';
import { PrismaService } from '../prisma/prisma.service';
import {
  converse,
  newMemory,
  type Effect,
  type SalesMemory,
  type Turn,
  type TurnContext,
} from './engine/converse';
import { safeRewording, unsafeClaims } from './engine/guard';
import { understand, type Understanding } from './engine/understand';
import { SaChannelsService, testLock } from './sa-channels.service';
import { SaConfigService, type SaState } from './sa-config.service';
import { SaHandoverService, memoryOf } from './sa-handover.service';
import { SaJobsService } from './sa-jobs.service';
import { SaLeadsService } from './sa-leads.service';
import { SaLlmService, type Reading } from './sa-llm.service';
import { SaOutboxService } from './sa-outbox.service';
import { assetPayload, replyPayload } from './sa-render';
import {
  clean,
  isMobile,
  json,
  sameText,
  saFail,
  saNotFound,
  salesOn,
  signedBy,
} from './sa-support';

/* The parts of Meta's webhook we read. All of it is outside data. */
interface WaMessage {
  id?: string;
  from?: string;
  type?: string;
  timestamp?: string;
  text?: { body?: string };
  interactive?: {
    button_reply?: { title?: string };
    list_reply?: { title?: string };
  };
  button?: { text?: string };
  image?: { id?: string; caption?: string };
  video?: { caption?: string };
  document?: { caption?: string };
  audio?: { id?: string };
}
interface WaStatus {
  id?: string;
  status?: string;
  timestamp?: string;
  errors?: { code?: number }[];
  pricing?: { billable?: boolean };
}
interface WaValue {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: WaMessage[];
  statuses?: WaStatus[];
}
const PHOTO = '[Photo]';
const VOICE = '[Voice note]';

/** Incoming messages: check, store, understand, answer. The same path serves WhatsApp, calls and practice. */
@Injectable()
export class SaConversationService implements OnModuleInit {
  private readonly logger = new Logger('SalesAgentConversation');
  private readonly transcriber = transcriberFromEnv();
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: SaConfigService,
    private readonly jobs: SaJobsService,
    private readonly leads: SaLeadsService,
    private readonly channels: SaChannelsService,
    private readonly outbox: SaOutboxService,
    private readonly handover: SaHandoverService,
    private readonly llm: SaLlmService,
  ) {}
  onModuleInit() {
    this.jobs.on<{ message: WaMessage; name: string | null }>('IN', (p) =>
      this.inbound(p.message, p.name),
    );
    this.jobs.on<{ status: WaStatus }>('STATUS', ({ status: s }) =>
      this.outbox.status({
        id: s.id!,
        status: s.status!,
        at: when(s.timestamp),
        code: s.errors?.[0]?.code ?? null,
        billable: s.pricing?.billable ?? null,
      }),
    );
  }

  // ---------- Webhook ----------

  challenge(q: Record<string, unknown>): string {
    const want = process.env.SALES_WA_VERIFY_TOKEN;
    const token = q['hub.verify_token'];
    const challenge = q['hub.challenge'];
    if (
      !salesOn() ||
      !want ||
      typeof token !== 'string' ||
      typeof challenge !== 'string' ||
      !sameText(token, want) ||
      !/^[\w-]{1,200}$/.test(challenge)
    )
      throw saNotFound();
    return challenge;
  }
  /** Checks Meta's signature over the exact bytes, stores the work and answers at once. */
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    if (!salesOn()) throw saNotFound();
    if (!signedBy(process.env.SALES_WA_APP_SECRET, raw, signature))
      throw saFail('BAD_SIGNATURE', 'Not accepted.', 401);
    let body: {
      object?: string;
      entry?: { changes?: { field?: string; value?: WaValue }[] }[];
    };
    try {
      body = JSON.parse(raw!.toString('utf8')) as typeof body;
    } catch {
      throw saFail('BAD_BODY', 'Not accepted.');
    }
    if (body.object !== 'whatsapp_business_account') return { ok: true };
    for (const v of (body.entry ?? [])
      .flatMap((e) => e.changes ?? [])
      .flatMap((c) => (c.value ? [c.value] : []))) {
      // Messages to a salon's receptionist number can never be read here.
      if (v.metadata?.phone_number_id !== process.env.SALES_WA_PHONE_NUMBER_ID)
        continue;
      for (const s of v.statuses ?? [])
        if (s.id && s.status)
          await this.jobs.add({
            kind: 'STATUS',
            key: `st:${s.id}:${s.status}`,
            payload: { status: s },
          });
      for (const m of v.messages ?? []) {
        if (!m.id || !m.from || !/^\d{8,15}$/.test(m.from)) continue;
        if (testLock(m.from)) continue; // during a test, strangers are not even stored
        await this.jobs.add({
          kind: 'IN',
          key: `in:${m.id}`,
          order: `in:${m.from}`,
          payload: {
            message: m,
            name:
              v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ??
              null,
          },
        });
      }
    }
    return { ok: true };
  }

  // ---------- One incoming WhatsApp message ----------

  private async inbound(m: WaMessage, name: string | null) {
    const phone = `+${m.from}`;
    if (!isMobile(phone)) return;
    const lead = await this.leads.fromMessage(phone, name);
    const { settings: s } = await this.config.state();
    let text =
      clean(
        m.text?.body ??
          m.interactive?.button_reply?.title ??
          m.interactive?.list_reply?.title ??
          m.button?.text ??
          m.image?.caption ??
          m.video?.caption ??
          m.document?.caption,
        2000,
      ) ?? '';
    let kind = 'text';
    if (m.type === 'audio') {
      kind = 'audio';
      text =
        (s.features.voiceNotesIn &&
          (await this.listen(m.audio?.id, lead.language))) ||
        '';
    } else if (
      m.type &&
      [
        'image',
        'video',
        'document',
        'sticker',
        'location',
        'contacts',
      ].includes(m.type)
    )
      kind = m.type.slice(0, 10);
    const at = when(m.timestamp);
    const saved = await this.prisma.saMessage.createMany({
      data: [
        {
          leadId: lead.id,
          channel: 'WHATSAPP',
          direction: 'IN',
          author: 'OWNER',
          purpose: 'REPLY',
          kind,
          text:
            text || (kind === 'audio' ? VOICE : kind === 'text' ? '' : PHOTO),
          status: 'RECEIVED',
          externalId: m.id,
          createdAt: at,
        },
      ],
      skipDuplicates: true,
    });
    if (
      !saved.count &&
      (await this.prisma.saMessage.findFirst({
        where: { leadId: lead.id, direction: 'OUT', createdAt: { gt: at } },
        select: { id: true },
      }))
    )
      return; // answered before a restart
    await this.prisma.saLead.update({
      where: { id: lead.id },
      data: { lastInboundAt: at, nextFollowUpAt: null },
    });
    if (!text) {
      // A photo or an unclear voice note: a person looks at it, the agent does not guess.
      await this.handover.notify(
        lead,
        kind === 'audio'
          ? 'Sent a voice note that could not be understood'
          : 'Sent a photo or file',
      );
      await this.prisma.saLead.update({
        where: { id: lead.id },
        data: { waitingForPerson: true },
      });
      return;
    }
    const msg = await this.prisma.saMessage.findUnique({
      where: { externalId: m.id },
      select: { id: true },
    });
    await this.respond(
      await this.leads.one(lead.id),
      text,
      'WHATSAPP',
      msg?.id,
    );
  }
  private async listen(
    mediaId: string | undefined,
    language: string,
  ): Promise<string | null> {
    if (!mediaId || !this.transcriber.available || !this.channels.wa)
      return null;
    try {
      const { body, mime } = await this.channels.wa.media(
        this.channels.creds(),
        mediaId,
        3_000_000,
      );
      const r = await this.transcriber.transcribe(
        body,
        mime,
        language === 'en' ? 'en' : 'hi',
      );
      return clean(r.text, 1500);
    } catch (e) {
      this.logger.warn(
        `Voice note not understood: ${e instanceof Error ? e.name : 'error'}`,
      );
      return null;
    }
  }

  // ---------- Understand and answer ----------

  /** Returns what was said, or null when the agent keeps quiet. */
  async respond(
    lead: SaLead,
    text: string,
    channel: SalesChannel,
    messageId?: string,
  ): Promise<Turn | null> {
    const state = await this.config.state();
    const { content: playbook } = await this.config.playbook();
    const f = state.settings.features;
    const now = new Date();
    const m = f.memory
      ? memoryOf(lead)
      : { ...newMemory(null), ...recent(lead, now) };
    let u = understand(text, playbook, now, m.pending === 'NEED');

    // A stop request is obeyed whatever the switches, the mode or the person in charge.
    if (u.optOut) {
      const t = converse(
        m,
        u,
        text,
        this.context(lead, state, playbook, await this.config.plans(), now),
      );
      await this.leads.optOut(lead, `Wrote: ${text}`.slice(0, 200), null);
      if (!state.stopped && t.text)
        await this.outbox.queue(await this.leads.one(lead.id), {
          channel,
          purpose: 'REPLY',
          text: t.text,
          act: 'STOP',
        });
      return t;
    }
    const customer = ['ALREADY_ONBOARDED', 'CONVERTED', 'ACTIVATED'].includes(
      lead.status,
    );
    if (
      state.stopped ||
      !f.master ||
      lead.humanControl ||
      lead.status === 'OPTED_OUT' ||
      customer
    ) {
      // Somebody already on FastQue, or who comes back after a stop request, is answered by a person.
      if (!lead.simulated) await this.handover.notify(lead, 'The owner wrote');
      if (!lead.humanControl)
        await this.prisma.saLead.update({
          where: { id: lead.id },
          data: { waitingForPerson: true },
        });
      return null;
    }
    const ref = { id: lead.id, channel, campaignId: lead.campaignId };
    if (
      u.unclear ||
      (u.objections.length === 0 && !u.faq && text.split(/\s+/).length > 14)
    ) {
      const last = await this.prisma.saMessage.findFirst({
        where: { leadId: lead.id, direction: 'OUT' },
        orderBy: { createdAt: 'desc' },
        select: { text: true },
      });
      const r = await this.llm.read(
        text,
        last?.text ?? '',
        playbook.objections.map((o) => o.key),
        ref,
      );
      if (r) u = merge(u, r);
    }
    const language = f.multilingual
      ? (u.language ?? (lead.language as SalesLanguage))
      : 'en';
    const c = {
      ...this.context(lead, state, playbook, await this.config.plans(), now),
      language,
    };
    const t = converse(m, u, text, c);
    if (unsafeClaims(t.text).length) t.text = '';
    let usedModel = false;
    if (t.text && !['ASK_CONFIRM', 'STOP', 'DONE', 'LINK'].includes(t.act)) {
      const v = await this.llm.reword(t.text, text, language, ref);
      if (v && safeRewording(v, t.text, [lead.name])) {
        t.text = v;
        usedModel = true;
      }
    }
    if (t.effects.some((e) => e.type === 'JOIN_LINK'))
      t.text += lead.simulated
        ? '\n(practice link)'
        : `\n${await this.leads.joinLink(lead)}`;
    await this.save(lead, t, language, channel, messageId, usedModel, now);
    for (const e of t.effects) await this.effect(lead.id, e, state, now);
    return t;
  }
  private context(
    lead: SaLead,
    state: SaState,
    playbook: TurnContext['playbook'],
    plans: TurnContext['plans'],
    now: Date,
  ): TurnContext {
    const s = state.settings;
    return {
      playbook,
      salon: lead.name,
      segment: lead.segment as SalesSegment,
      language: lead.language as SalesLanguage,
      city: lead.city,
      plans,
      trialDays: this.config.trialDays,
      features: s.features,
      visitHours: [s.visitStartHour, s.visitEndHour],
      now,
    };
  }

  private async save(
    lead: SaLead,
    t: Turn,
    language: SalesLanguage,
    channel: SalesChannel,
    messageId: string | undefined,
    usedModel: boolean,
    now: Date,
  ) {
    const m = t.memory;
    // An owner who said no and writes again opens the talk again; a finished one stays as it is.
    const talking =
      !['ONBOARDING', 'MEETING_SCHEDULED', 'SALES_READY'].includes(
        lead.status,
      ) &&
      (!SALES_CLOSED.includes(lead.status as SalesStatus) || !m.closed);
    await this.prisma.saLead.update({
      where: { id: lead.id },
      data: {
        memory: json(m),
        language,
        stage: t.stage,
        summary: summary(m),
        sentiment:
          m.declines || m.openObjection
            ? 'WORRIED'
            : m.interested
              ? 'POSITIVE'
              : 'NEUTRAL',
        ...(talking ? { status: 'IN_CONVERSATION', statusReason: null } : {}),
        ...(m.confirmedAt ? { meetingAt: new Date(m.confirmedAt) } : {}),
        ...(m.address && !lead.addressLine
          ? { addressLine: m.address.slice(0, 400) }
          : {}),
      },
    });
    for (const o of t.objections)
      await this.prisma.saObjection.upsert({
        where: { leadId_key: { leadId: lead.id, key: o.key } },
        create: { leadId: lead.id, key: o.key, quote: o.quote },
        update: { status: 'OPEN', quote: o.quote },
      });
    if (t.resolved.length)
      await this.prisma.saObjection.updateMany({
        where: { leadId: lead.id, key: { in: t.resolved } },
        data: { status: 'RESOLVED' },
      });
    await this.leads.prove(lead.id, t.proofs, { messageId });
    if (!t.text) return;
    const r =
      channel === 'WHATSAPP'
        ? replyPayload(t.text, t.buttons)
        : { kind: 'text', payload: null };
    await this.outbox.queue(await this.leads.one(lead.id), {
      channel,
      purpose: 'REPLY',
      text: t.text,
      payload: r.payload,
      kind: r.kind,
      act: t.act,
      usedModel,
    });
    // The owner may simply forget to answer an open question: remind once, by the normal follow-up rules.
    if (m.pending && talking) {
      const state = await this.config.state();
      await this.prisma.saLead.update({
        where: { id: lead.id },
        data: {
          nextFollowUpAt: this.outbox.nextFollowUp(
            state,
            Math.max(1, lead.attempts),
            now,
          ),
        },
      });
    }
  }

  private async effect(leadId: string, e: Effect, state: SaState, now: Date) {
    const lead = await this.leads.one(leadId);
    const set = (status: SalesStatus, reason: string) =>
      this.prisma.saLead.update({
        where: { id: leadId },
        data: { status, statusReason: reason, nextFollowUpAt: null },
      });
    switch (e.type) {
      case 'REJECT':
        await set('REJECTED', 'The owner said no');
        return void (await this.config.event('REJECTED', 'The owner said no', {
          leadId,
        }));
      case 'INVALID_CONTACT':
        await set('INVALID_CONTACT', 'Wrong number');
        return void (await this.config.event(
          'INVALID_CONTACT',
          'Wrong number',
          { leadId },
        ));
      case 'OWNER_UNAVAILABLE':
        return void (await this.prisma.saLead.update({
          where: { id: leadId },
          data: {
            status: 'OWNER_UNAVAILABLE',
            statusReason: 'Somebody else answers this number',
          },
        }));
      case 'LATER': {
        const day = e.day
          ? new Date(`${e.day}T05:30:00Z`)
          : new Date(now.getTime() + 14 * 86_400_000);
        return void (await this.prisma.saLead.update({
          where: { id: leadId },
          data: {
            nextFollowUpAt:
              state.settings.features.followUps &&
              lead.attempts < state.settings.maxAttempts
                ? day
                : null,
          },
        }));
      }
      case 'HANDOVER':
        return this.handover.toPerson(lead, e.reason);
      case 'READY':
        return void (await this.handover.ready(leadId));
      case 'ASSET': {
        const a = (await this.config.playbook()).content.assets.find(
          (x) => x.key === e.key,
        );
        if (a)
          await this.outbox.queue(lead, {
            channel: 'WHATSAPP',
            purpose: 'REPLY',
            text: `${a.title} ${a.url}`,
            act: 'ASSET',
            ...assetPayload(a),
          });
        return;
      }
      default:
        return;
    }
  }

  // ---------- Practice on the screen ----------

  /** Talk to the agent as an owner. The lead is marked as practice for good and can never be messaged. */
  async practise(x: {
    text: string;
    leadId?: string;
    segment: SalesSegment;
    language: SalesLanguage;
  }) {
    const lead = x.leadId
      ? await this.leads.one(x.leadId)
      : await this.prisma.saLead.create({
          data: {
            simulated: true,
            name: 'Practice Salon',
            category: 'UNISEX_SALON',
            segment: x.segment,
            language: x.language,
            source: 'PRACTICE',
            status: 'IN_CONVERSATION',
          },
        });
    if (!lead.simulated)
      throw saFail('NOT_PRACTICE', 'Only a practice lead can be used here.');
    const at = new Date();
    const m = await this.prisma.saMessage.create({
      data: {
        leadId: lead.id,
        channel: 'WHATSAPP',
        direction: 'IN',
        author: 'OWNER',
        purpose: 'REPLY',
        text: x.text,
        status: 'RECEIVED',
      },
    });
    await this.prisma.saLead.update({
      where: { id: lead.id },
      data: { lastInboundAt: at },
    });
    await this.respond(await this.leads.one(lead.id), x.text, 'WHATSAPP', m.id);
    return this.leads.detail(lead.id);
  }

  // ---------- Voice worker ----------

  /** One spoken sentence in, one sentence out. Only calls that this server started are answered. */
  async voiceTurn(raw: Buffer | undefined, signature: string | undefined) {
    if (!salesOn()) throw saNotFound();
    if (!signedBy(process.env.SALES_VOICE_SECRET, raw, signature))
      throw saFail('BAD_SIGNATURE', 'Not accepted.', 401);
    let b: { callId?: unknown; turn?: unknown; text?: unknown; at?: unknown };
    try {
      b = JSON.parse(raw!.toString('utf8')) as typeof b;
    } catch {
      throw saFail('BAD_BODY', 'Not accepted.');
    }
    const text = typeof b.text === 'string' ? clean(b.text, 1000) : null;
    if (
      typeof b.callId !== 'string' ||
      typeof b.turn !== 'number' ||
      !text ||
      typeof b.at !== 'number' ||
      Math.abs(Date.now() - b.at) > 120_000
    )
      throw saFail('BAD_BODY', 'Not accepted.');
    const { settings: s, stopped } = await this.config.state();
    const call = await this.prisma.saMessage.findUnique({
      where: { externalId: b.callId },
      include: { lead: true },
    });
    if (!call || call.channel !== 'VOICE' || stopped || !s.features.voiceCalls)
      throw saNotFound('Call');
    const id = `${b.callId}:${b.turn}`;
    const saved = await this.prisma.saMessage.createMany({
      data: [
        {
          leadId: call.leadId,
          channel: 'VOICE',
          direction: 'IN',
          author: 'OWNER',
          purpose: 'REPLY',
          kind: 'audio',
          text,
          status: 'RECEIVED',
          externalId: id,
        },
      ],
      skipDuplicates: true,
    });
    if (!saved.count)
      throw saFail('REPEATED', 'This sentence was already answered.', 409);
    await this.prisma.saLead.update({
      where: { id: call.leadId },
      data: { lastInboundAt: new Date() },
    });
    const t = await this.respond(
      await this.leads.one(call.leadId),
      text,
      'VOICE',
    );
    return {
      say: t?.text ?? '',
      end:
        !t ||
        [
          'STOP',
          'REJECT',
          'WRONG',
          'DONE',
          'HANDOVER',
          'CLOSE',
          'OWNER_AWAY',
        ].includes(t.act),
    };
  }
}

const when = (unix: string | undefined) => {
  const t = Number(unix) * 1000;
  return Number.isFinite(t) && t > 0 && t <= Date.now() + 60_000
    ? new Date(t)
    : new Date();
};
/** With "Conversation memory" off, only the running conversation (last 24 hours) is remembered. */
const recent = (l: SaLead, now: Date): Partial<SalesMemory> => {
  const last = Math.max(
    l.lastOutboundAt?.getTime() ?? 0,
    l.updatedAt.getTime(),
  );
  return now.getTime() - last < 86_400_000 ? memoryOf(l) : {};
};
export function summary(m: SalesMemory): string {
  const list = (n: LeadNeed[]) => n.join(', ').toLowerCase();
  return [
    m.owner ? 'Owner verified.' : 'Owner not verified yet.',
    m.needs.length ? `Needs: ${list(m.needs)}.` : 'No need known yet.',
    m.unmet.length
      ? `Asked for things FastQue does not have: ${list(m.unmet)}.`
      : '',
    m.interested ? 'Said they are interested.' : '',
    m.objections.length
      ? `Worries: ${m.objections.join(', ').toLowerCase().replace(/_/g, ' ')}.`
      : '',
    m.priceTold.length ? 'Price was told.' : '',
    m.confirmedAt
      ? 'Visit confirmed.'
      : m.agreed
        ? 'Agreed to a visit, time open.'
        : '',
    m.unresolved.length ? `Open questions: ${m.unresolved.join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 1500);
}
/** Adds what the model read. It can never undo what the rules saw, and only quoted claims arrive here. */
function merge(u: Understanding, r: Reading): Understanding {
  const has = (i: Reading['intents'][number]['intent']) =>
    r.intents.some((x) => x.intent === i);
  const no = u.reject || has('NOT_INTERESTED');
  const out: Understanding = {
    ...u,
    reject: no,
    human: u.human || has('WANTS_PERSON'),
    owner: !u.notOwner && (u.owner || (has('OWNER') && !has('NOT_OWNER'))),
    notOwner: u.notOwner || has('NOT_OWNER'),
    interest: !no && (u.interest || has('INTERESTED')),
    demo: !no && (u.demo || has('WANTS_DEMO')),
    register: !no && (u.register || has('WANTS_LINK')),
    price: !no && (u.price || has('ASKS_PRICE')),
    later: u.later || has('LATER'),
    yes: !no && !u.no && (u.yes || (has('YES') && !has('NO'))),
    no: u.no || has('NO'),
    // A model alone never closes a contact for good: it asks for a person instead.
    objections:
      u.objections.length || !r.objection || no ? u.objections : [r.objection],
    needs: no ? [] : [...new Set([...u.needs, ...r.needs.map((n) => n.need)])],
  };
  if (has('STOP') && !u.optOut) out.human = true;
  out.unclear =
    u.unclear &&
    !r.intents.some((i) => i.intent !== 'OTHER' && i.intent !== 'QUESTION') &&
    !out.objections.length &&
    !out.needs.length;
  return out;
}
