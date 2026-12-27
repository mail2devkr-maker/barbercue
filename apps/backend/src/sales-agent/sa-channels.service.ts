import { Injectable, Logger } from '@nestjs/common';
import type { SalesChannel } from '@barbercue/shared';
import { PermanentJobError } from '../concierge/concierge-jobs.service';
import {
  FakeWaProvider,
  MetaWaProvider,
  WaError,
  type WaCreds,
  type WaPayload,
  type WaProvider,
} from '../concierge/whatsapp/wa-provider';

/**
 * Every way the sales agent can reach somebody, one adapter each. An adapter without its own
 * credentials is simply "not set up": it makes no call and needs nothing. WhatsApp uses Meta's
 * official Cloud API with its own number, never a salon's receptionist number.
 *
 *   SALES_WA_PROVIDER = none | meta | fake     (fake: tests only, refused in production)
 *   SALES_WA_PHONE_NUMBER_ID, SALES_WA_WABA_ID, SALES_WA_TOKEN, SALES_WA_APP_SECRET, SALES_WA_VERIFY_TOKEN
 *   SALES_EMAIL_FROM (with RESEND_API_KEY), SALES_EMAIL_UNSUBSCRIBE
 *   SALES_SMS_URL, SALES_SMS_TOKEN, SALES_SMS_SENDER, SALES_SMS_DLT_ENTITY_ID
 *   SALES_EXOTEL_SID, SALES_EXOTEL_KEY, SALES_EXOTEL_TOKEN, SALES_EXOTEL_SUBDOMAIN, SALES_EXOTEL_CALLER_ID, SALES_EXOTEL_APP_URL
 *   SALES_IG_ACCOUNT_ID, SALES_IG_TOKEN
 *   SALES_TEST_PHONES = up to 5 numbers with country code: only these can be messaged, on any channel.
 *                       Real WhatsApp outside production refuses everybody while it is empty.
 */
export interface OutMessage {
  leadId: string;
  to: { phone: string | null; email: string | null; instagram: string | null };
  text: string;
  payload: WaPayload | null;
  template: string | null;
  /** Seconds, for calls. */
  maxSeconds?: number;
}
export interface ChannelHealth {
  channel: SalesChannel;
  configured: boolean;
  missing: string[];
  note: string;
}
const env = (k: string) => process.env[k]?.trim() ?? '';
const missing = (keys: string[]) => keys.filter((k) => !env(k));

/** Null: no test lock. A list, also an empty one, is the lock. A number that cannot be read is left out. */
export function testPhones(): string[] | null {
  const raw = env('SALES_TEST_PHONES');
  if (
    !raw &&
    (process.env.NODE_ENV === 'production' ||
      env('SALES_WA_PROVIDER') !== 'meta')
  )
    return null;
  return raw
    .split(',')
    .map((x) => x.replace(/\D/g, ''))
    .filter((x) => /^\d{11,15}$/.test(x))
    .slice(0, 5);
}
/** Why the test lock forbids this contact, or null. */
export function testLock(phone: string | null): string | null {
  const only = testPhones();
  if (!only || (phone && only.includes(phone.replace(/\D/g, '')))) return null;
  return 'Test lock: this phone is not in SALES_TEST_PHONES';
}

@Injectable()
export class SaChannelsService {
  private readonly logger = new Logger('SalesAgentChannels');
  readonly wa: WaProvider | null;
  /** Tests replace this; adapters for email, SMS, calls and Instagram use it. */
  http: typeof fetch = fetch;

  constructor() {
    const want = env('SALES_WA_PROVIDER');
    if (want === 'fake' && process.env.NODE_ENV === 'production')
      this.logger.error(
        'SALES_WA_PROVIDER=fake is not allowed in production; WhatsApp stays off.',
      );
    this.wa =
      want === 'meta'
        ? new MetaWaProvider()
        : want === 'fake' && process.env.NODE_ENV !== 'production'
          ? new FakeWaProvider()
          : null;
  }

  creds(): WaCreds {
    return {
      phoneNumberId: env('SALES_WA_PHONE_NUMBER_ID'),
      wabaId: env('SALES_WA_WABA_ID'),
      token: env('SALES_WA_TOKEN'),
    };
  }
  /** Null when WhatsApp can be used. */
  whatsappProblem(): string | null {
    const m = missing([
      'SALES_WA_PHONE_NUMBER_ID',
      'SALES_WA_WABA_ID',
      'SALES_WA_TOKEN',
      'SALES_WA_APP_SECRET',
      'SALES_WA_VERIFY_TOKEN',
    ]);
    if (!this.wa)
      return 'The sales WhatsApp number is not connected (SALES_WA_PROVIDER)';
    if (this.wa.name === 'meta' && !env('CONCIERGE_META_GRAPH_VERSION'))
      m.push('CONCIERGE_META_GRAPH_VERSION');
    return m.length
      ? `The sales WhatsApp number is not connected (missing ${m.join(', ')})`
      : null;
  }

  health(): ChannelHealth[] {
    const row = (
      channel: SalesChannel,
      keys: string[],
      note: string,
    ): ChannelHealth => {
      const m = missing(keys);
      return { channel, configured: !m.length, missing: m, note };
    };
    const w = this.whatsappProblem();
    const lock = testPhones();
    return [
      {
        channel: 'WHATSAPP',
        configured: !w,
        missing: w ? [w] : [],
        note:
          this.wa?.name === 'fake'
            ? 'Test provider: nothing leaves this server'
            : `Official Meta Cloud API, FastQue sales number${lock ? `. Test lock: only ${lock.length} listed phones can be messaged` : ''}`,
      },
      row(
        'VOICE',
        [
          'SALES_EXOTEL_SID',
          'SALES_EXOTEL_KEY',
          'SALES_EXOTEL_TOKEN',
          'SALES_EXOTEL_SUBDOMAIN',
          'SALES_EXOTEL_CALLER_ID',
          'SALES_EXOTEL_APP_URL',
          'SALES_VOICE_SECRET',
        ],
        'Exotel call to an approved flow; needs TRAI/DND clearance',
      ),
      row(
        'EMAIL',
        ['RESEND_API_KEY', 'SALES_EMAIL_FROM', 'SALES_EMAIL_UNSUBSCRIBE'],
        'Resend',
      ),
      row(
        'SMS',
        [
          'SALES_SMS_URL',
          'SALES_SMS_TOKEN',
          'SALES_SMS_SENDER',
          'SALES_SMS_DLT_ENTITY_ID',
        ],
        'DLT-registered sender and templates only',
      ),
      row(
        'INSTAGRAM',
        ['SALES_IG_ACCOUNT_ID', 'SALES_IG_TOKEN'],
        'Replies only, within 24 hours after the owner writes',
      ),
    ];
  }

  async send(channel: SalesChannel, m: OutMessage): Promise<string> {
    const h = this.health().find((x) => x.channel === channel)!;
    if (!h.configured) throw new PermanentJobError(`${channel} is not set up`);
    // Checked here again, at the last step before the provider.
    const phoneChannel = channel !== 'EMAIL' && channel !== 'INSTAGRAM';
    const locked = testLock(phoneChannel ? m.to.phone : null);
    if (locked) throw new PermanentJobError(locked);
    if (channel === 'WHATSAPP')
      return this.wa!.send(
        this.creds(),
        (m.to.phone ?? '').replace(/\D/g, ''),
        m.payload ?? {
          type: 'text',
          text: { body: m.text, preview_url: true },
        },
      );
    if (channel === 'EMAIL') return this.email(m);
    if (channel === 'SMS') return this.sms(m);
    if (channel === 'VOICE') return this.call(m);
    return this.instagram(m);
  }

  private async post<T>(
    url: string,
    headers: Record<string, string>,
    body: BodyInit,
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.http(url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      });
    } catch {
      throw new WaError('The provider could not be reached', null, true);
    }
    const json = (await res.json().catch(() => ({}))) as T;
    // Only the status is kept: a provider's error text can repeat the phone number or message.
    if (!res.ok)
      throw new WaError(
        `The provider refused the request (${res.status})`,
        null,
        res.status >= 500 || res.status === 429,
      );
    return json;
  }
  private async email(m: OutMessage) {
    if (!m.to.email) throw new PermanentJobError('No email address');
    const [subject, ...rest] = m.text.split('\n');
    const stop = env('SALES_EMAIL_UNSUBSCRIBE');
    const r = await this.post<{ id?: string }>(
      'https://api.resend.com/emails',
      {
        Authorization: `Bearer ${env('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `sales-${m.leadId}-${m.template ?? 'reply'}`,
      },
      JSON.stringify({
        from: env('SALES_EMAIL_FROM'),
        to: [m.to.email],
        subject: subject.slice(0, 150),
        text: `${rest.join('\n').trim() || subject}\n\nStop these emails: ${stop}`,
        headers: { 'List-Unsubscribe': `<${stop}>` },
      }),
    );
    if (!r.id)
      throw new WaError('The email provider returned no id', null, false);
    return r.id;
  }
  /** A generic JSON gateway: the DLT entity and template ids are sent with every message. */
  private async sms(m: OutMessage) {
    if (!m.to.phone || !m.template)
      throw new PermanentJobError(
        'SMS needs a phone number and a registered template',
      );
    const r = await this.post<{ id?: string; request_id?: string }>(
      env('SALES_SMS_URL'),
      {
        Authorization: `Bearer ${env('SALES_SMS_TOKEN')}`,
        'Content-Type': 'application/json',
      },
      JSON.stringify({
        to: m.to.phone,
        sender: env('SALES_SMS_SENDER'),
        entity_id: env('SALES_SMS_DLT_ENTITY_ID'),
        template_id: m.template,
        text: m.text,
      }),
    );
    const id = r.id ?? r.request_id;
    if (!id) throw new WaError('The SMS provider returned no id', null, false);
    return id;
  }
  /** Exotel "connect to flow": the approved flow streams the call to the voice worker (docs/sales-agent/VOICE.md). */
  private async call(m: OutMessage) {
    if (!m.to.phone) throw new PermanentJobError('No phone number');
    if (!/^[a-z0-9.-]+\.exotel\.(com|in)$/.test(env('SALES_EXOTEL_SUBDOMAIN')))
      throw new PermanentJobError(
        'SALES_EXOTEL_SUBDOMAIN is not an Exotel host',
      );
    const form = new URLSearchParams({
      From: m.to.phone,
      CallerId: env('SALES_EXOTEL_CALLER_ID'),
      Url: env('SALES_EXOTEL_APP_URL'),
      TimeLimit: String(m.maxSeconds ?? 300),
      CustomField: m.leadId,
    });
    const r = await this.post<{ Call?: { Sid?: string } }>(
      `https://${env('SALES_EXOTEL_SUBDOMAIN')}/v1/Accounts/${env('SALES_EXOTEL_SID')}/Calls/connect.json`,
      {
        Authorization: `Basic ${Buffer.from(`${env('SALES_EXOTEL_KEY')}:${env('SALES_EXOTEL_TOKEN')}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      form.toString(),
    );
    if (!r.Call?.Sid)
      throw new WaError('Exotel returned no call id', null, false);
    return r.Call.Sid;
  }
  private async instagram(m: OutMessage) {
    if (!m.to.instagram)
      throw new PermanentJobError('No Instagram conversation');
    const version = env('CONCIERGE_META_GRAPH_VERSION');
    if (!/^v\d{2}\.\d$/.test(version))
      throw new PermanentJobError('CONCIERGE_META_GRAPH_VERSION is not set');
    const r = await this.post<{ message_id?: string }>(
      `https://graph.instagram.com/${version}/${env('SALES_IG_ACCOUNT_ID')}/messages`,
      {
        Authorization: `Bearer ${env('SALES_IG_TOKEN')}`,
        'Content-Type': 'application/json',
      },
      JSON.stringify({
        recipient: { id: m.to.instagram },
        message: { text: m.text },
      }),
    );
    if (!r.message_id)
      throw new WaError('Instagram returned no id', null, false);
    return r.message_id;
  }
}
