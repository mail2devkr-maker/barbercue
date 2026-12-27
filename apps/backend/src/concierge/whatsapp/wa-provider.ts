import { Injectable, Logger } from '@nestjs/common';
import { PermanentJobError } from '../concierge-jobs.service';

/**
 * The only code that talks to Meta's official WhatsApp Cloud API (plain HTTPS, no SDK: Meta's
 * JavaScript SDK is an abandoned alpha). `fake` keeps messages in memory for tests and local work and
 * refuses to start in production. Default is `none`: nothing can be sent.
 *
 *   CONCIERGE_WA_PROVIDER = none | meta | fake
 *   CONCIERGE_META_APP_ID, CONCIERGE_META_APP_SECRET, CONCIERGE_META_GRAPH_VERSION (e.g. v27.0)
 */
export interface WaCreds {
  phoneNumberId: string;
  wabaId: string;
  token: string;
}
export type WaPayload = {
  type:
    | 'text'
    | 'interactive'
    | 'template'
    | 'image'
    | 'video'
    | 'document'
    | 'audio';
} & Record<
  string,
  unknown
>;
export interface WaProvider {
  readonly name: 'none' | 'meta' | 'fake';
  send(c: WaCreds, to: string, payload: WaPayload): Promise<string>;
  typing(c: WaCreds, messageId: string): Promise<void>;
  media(
    c: WaCreds,
    mediaId: string,
    maxBytes: number,
  ): Promise<{ body: Buffer; mime: string }>;
  exchangeCode(code: string): Promise<string>;
  subscribe(c: WaCreds): Promise<void>;
  unsubscribe(c: WaCreds): Promise<void>;
  register(c: WaCreds, pin: string): Promise<void>;
  syncBusinessApp(c: WaCreds): Promise<void>;
  phone(c: WaCreds): Promise<{
    id: string;
    displayPhone: string;
    verifiedName: string | null;
    quality: string | null;
  }>;
  /** Proves the number really belongs to the WhatsApp Business Account that was just authorised. */
  phoneIds(c: WaCreds): Promise<string[]>;
  templates(
    c: WaCreds,
  ): Promise<
    { name: string; language: string; category: string; status: string }[]
  >;
}

export class WaError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly retry: boolean,
  ) {
    super(message);
  }
}

const isPhone = (to: string) => /^\d{8,15}$/.test(to);

export class MetaWaProvider implements WaProvider {
  readonly name = 'meta' as const;
  constructor(private readonly http: typeof fetch = fetch) {}
  private get base() {
    const v = process.env.CONCIERGE_META_GRAPH_VERSION ?? '';
    if (!/^v\d{2}\.\d$/.test(v))
      throw new PermanentJobError('CONCIERGE_META_GRAPH_VERSION is not set');
    return `https://graph.facebook.com/${v}`;
  }

  private async call<T>(
    path: string,
    token: string | null,
    init: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.http(`${this.base}/${path}`, {
        method: init.method ?? 'GET',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new WaError('WhatsApp could not be reached', null, true);
    }
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      const code = json.error?.code ?? null;
      // Meta's message can repeat the request, so only its code and status are kept.
      const retry =
        res.status >= 500 ||
        res.status === 429 ||
        [4, 80007, 130429, 131016, 131056].includes(code ?? 0);
      throw new WaError(
        `WhatsApp refused the request (${res.status}${code ? `, code ${code}` : ''})`,
        code,
        retry,
      );
    }
    return json as T;
  }

  async send(c: WaCreds, to: string, payload: WaPayload) {
    const r = await this.call<{ messages?: { id: string }[] }>(
      `${c.phoneNumberId}/messages`,
      c.token,
      {
        method: 'POST',
        body: {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          ...(isPhone(to) ? { to } : { recipient: to }),
          ...payload,
        },
      },
    );
    const id = r.messages?.[0]?.id;
    if (!id) throw new WaError('WhatsApp returned no message id', null, false);
    return id;
  }
  async typing(c: WaCreds, messageId: string) {
    await this.call(`${c.phoneNumberId}/messages`, c.token, {
      method: 'POST',
      body: {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
        typing_indicator: { type: 'text' },
      },
    });
  }
  async media(c: WaCreds, mediaId: string, maxBytes: number) {
    if (!/^\d{5,40}$/.test(mediaId))
      throw new PermanentJobError('Bad media id');
    const m = await this.call<{
      url: string;
      mime_type: string;
      file_size: number;
    }>(`${mediaId}?phone_number_id=${c.phoneNumberId}`, c.token);
    const url = new URL(m.url);
    // The token is only ever sent to Meta's own hosts.
    if (
      url.protocol !== 'https:' ||
      !/(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/.test(
        url.hostname,
      )
    )
      throw new PermanentJobError('Unexpected media address');
    if (m.file_size > maxBytes) throw new PermanentJobError('File too large');
    const res = await this.http(url, {
      headers: { Authorization: `Bearer ${c.token}` },
      signal: AbortSignal.timeout(20_000),
      redirect: 'error',
    });
    if (!res.ok)
      throw new WaError(
        `Media download failed (${res.status})`,
        null,
        res.status >= 500,
      );
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > maxBytes) throw new PermanentJobError('File too large');
    return { body, mime: m.mime_type };
  }
  async exchangeCode(code: string) {
    const id = process.env.CONCIERGE_META_APP_ID;
    const secret = process.env.CONCIERGE_META_APP_SECRET;
    if (!id || !secret)
      throw new WaError('Meta app is not configured', null, false);
    const q = new URLSearchParams({
      client_id: id,
      client_secret: secret,
      code,
    });
    return (
      await this.call<{ access_token: string }>(
        `oauth/access_token?${q.toString()}`,
        null,
      )
    ).access_token;
  }
  subscribe = async (c: WaCreds) =>
    void (await this.call(`${c.wabaId}/subscribed_apps`, c.token, {
      method: 'POST',
    }));
  unsubscribe = async (c: WaCreds) =>
    void (await this.call(`${c.wabaId}/subscribed_apps`, c.token, {
      method: 'DELETE',
    }));
  register = async (c: WaCreds, pin: string) =>
    void (await this.call(`${c.phoneNumberId}/register`, c.token, {
      method: 'POST',
      body: { messaging_product: 'whatsapp', pin },
    }));
  syncBusinessApp = async (c: WaCreds) =>
    void (await this.call(`${c.phoneNumberId}/smb_app_data`, c.token, {
      method: 'POST',
      body: { messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync' },
    }));
  async phone(c: WaCreds) {
    const p = await this.call<{
      id: string;
      display_phone_number: string;
      verified_name?: string;
      quality_rating?: string;
    }>(
      `${c.phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating`,
      c.token,
    );
    return {
      id: p.id,
      displayPhone: p.display_phone_number,
      verifiedName: p.verified_name ?? null,
      quality: p.quality_rating ?? null,
    };
  }
  async phoneIds(c: WaCreds) {
    return (
      await this.call<{ data: { id: string }[] }>(
        `${c.wabaId}/phone_numbers?fields=id&limit=100`,
        c.token,
      )
    ).data.map((p) => p.id);
  }
  async templates(c: WaCreds) {
    return (
      await this.call<{
        data: {
          name: string;
          language: string;
          category: string;
          status: string;
        }[];
      }>(
        `${c.wabaId}/message_templates?fields=name,language,category,status&limit=200`,
        c.token,
      )
    ).data;
  }
}

/** In-memory WhatsApp for tests and the local simulator. Never reaches the network. */
export class FakeWaProvider implements WaProvider {
  readonly name = 'fake' as const;
  readonly outbox: {
    from: string;
    to: string;
    id: string;
    payload: WaPayload;
  }[] = [];
  failNext: Error[] = [];
  templateRows: {
    name: string;
    language: string;
    category: string;
    status: string;
  }[] = [];
  mediaBody: { body: Buffer; mime: string } | null = null;
  private n = 0;
  send(c: WaCreds, to: string, payload: WaPayload) {
    const f = this.failNext.shift();
    if (f) return Promise.reject(f);
    const id = `wamid.fake.${Date.now()}.${++this.n}`;
    this.outbox.push({ from: c.phoneNumberId, to, id, payload });
    if (this.outbox.length > 500) this.outbox.shift();
    return Promise.resolve(id);
  }
  typing = () => Promise.resolve();
  media = () =>
    this.mediaBody
      ? Promise.resolve(this.mediaBody)
      : Promise.reject(new PermanentJobError('no media'));
  exchangeCode = (code: string) =>
    Promise.resolve(`fake-token-${code.slice(0, 4)}`);
  subscribe = () => Promise.resolve();
  unsubscribe = () => Promise.resolve();
  register = () => Promise.resolve();
  syncBusinessApp = () => Promise.resolve();
  phone = (c: WaCreds) =>
    Promise.resolve({
      id: c.phoneNumberId,
      displayPhone: `+91 ${c.phoneNumberId.slice(-10)}`,
      verifiedName: 'Test salon',
      quality: 'GREEN',
    });
  phoneIds = (c: WaCreds) => Promise.resolve([c.phoneNumberId]);
  templates = () => Promise.resolve(this.templateRows);
}

const none = () =>
  Promise.reject(
    new PermanentJobError('WhatsApp is not set up on this server'),
  );
class NoWaProvider implements WaProvider {
  readonly name = 'none' as const;
  send = none;
  typing = none;
  media = none;
  exchangeCode = none;
  subscribe = none;
  unsubscribe = none;
  register = none;
  syncBusinessApp = none;
  phone = none;
  phoneIds = none;
  templates = none;
}

@Injectable()
export class WaProviderHolder {
  readonly provider: WaProvider;
  constructor() {
    const want = process.env.CONCIERGE_WA_PROVIDER;
    if (want === 'fake' && process.env.NODE_ENV === 'production') {
      new Logger('Concierge').error(
        'CONCIERGE_WA_PROVIDER=fake is not allowed in production; WhatsApp stays off.',
      );
      this.provider = new NoWaProvider();
    } else
      this.provider =
        want === 'meta'
          ? new MetaWaProvider()
          : want === 'fake'
            ? new FakeWaProvider()
            : new NoWaProvider();
  }
}
