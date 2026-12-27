import { createHash, createHmac } from 'crypto';
import type {
  ConciergeAction,
  ConciergeCard,
  ConciergeChannel,
  ConciergeLanguage,
  ConciergeSettingsDto,
} from '@barbercue/shared';

export const sha = (v: string) => createHash('sha256').update(v).digest('hex');
export const maskPhone = (p: string | null | undefined) =>
  p ? `${p.slice(0, 4)}••••${p.slice(-3)}` : null;

/** Same keyed hash as the FastQue contact ledger, so a number blocked there is blocked here too. */
export const suppressionHash = (phone: string) => {
  const secret = process.env.CONTACT_LEDGER_HASH_KEY;
  return secret
    ? createHmac('sha256', secret).update(phone).digest('hex')
    : null;
};

export const siteUrl = () =>
  (process.env.WEB_BASE_URL?.trim() || 'https://fastque.com').replace(
    /\/+$/,
    '',
  );

export const rupee = (paise: number) => {
  const v = paise / 100;
  return `₹${v.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/** Who is asking. Built by the server from the session or the verified webhook, never from the message. */
export interface Actor {
  conversationId: string;
  channel: ConciergeChannel;
  scope: 'GLOBAL' | 'SALON';
  /** The salon every tool is limited to; null only in FastQue's own chat before a salon is chosen. */
  salonId: string | null;
  /** A signed-in (website) or verified-linked (WhatsApp) FastQue customer. */
  customerId: string | null;
  contactKey: string | null;
  contactPhone: string | null;
  contactName: string | null;
  language: ConciergeLanguage;
  settings: ConciergeSettingsDto;
}

/** What the conversation is in the middle of. Only ids and times the server itself put there. */
export interface Ctx {
  flow?: 'BOOK' | 'RESCHEDULE' | 'QUEUE' | 'WAIT' | null;
  serviceIds?: string[];
  baseServiceIds?: string[];
  day?: string | null;
  staffId?: string | null;
  slot?: string | null;
  offerId?: string | null;
  people?: number;
  styleName?: string | null;
  useCredits?: boolean;
  bookingId?: string | null;
  guestName?: string | null;
  awaitingName?: boolean;
  wantTime?: string | null;
  city?: string | null;
  lat?: number;
  lng?: number;
  salonId?: string | null;
  upsellShown?: boolean;
  offTopic?: number;
  /** The last answer was the AI's, so a short "yes" or "the second one" belongs to it. */
  aiAsked?: boolean;
  limitNotice?: string;
}

export type Pending =
  | {
      type: 'BOOK';
      salonId: string;
      serviceIds: string[];
      slotStart: string;
      staffId: string | null;
      offerId: string | null;
      people: number;
      guestName: string | null;
      styleName: string | null;
      creditsRupees: number;
      totalPaise: number;
      upsellPaise: number;
      expiresAt: number;
    }
  | {
      type: 'RESCHEDULE';
      salonId: string;
      bookingId: string;
      slotStart: string;
      expiresAt: number;
    }
  | {
      type: 'CANCEL';
      salonId: string;
      bookingId: string;
      chargePaise: number;
      expiresAt: number;
    }
  | {
      type: 'QUEUE';
      salonId: string;
      serviceIds: string[];
      guestName: string | null;
      expiresAt: number;
    }
  | {
      type: 'QUEUE_LEAVE';
      salonId: string;
      queueEntryId: string;
      expiresAt: number;
    };

export interface Evidence {
  tool: string;
  ids: string[];
  at: string;
}

/** One answer. Channel code turns it into website JSON or WhatsApp buttons and lists. */
export interface Reply {
  text: string;
  cards: ConciergeCard[];
  actions: ConciergeAction[];
  evidence: Evidence[];
  /** Set when a person has to take over, with the reason shown to the owner. */
  handover?: string;
  ctx?: Partial<Ctx>;
  /** New change waiting for a yes; null clears it. */
  pending?: Pending | null;
  /** The question goes to the owner's list of things worth answering once. */
  unanswered?: boolean;
}
export const reply = (text: string, extra: Partial<Reply> = {}): Reply => ({
  text,
  cards: [],
  actions: [],
  evidence: [],
  ...extra,
});

/** "17:30" -> "5:30 pm". */
export const clock = (hm: string) => {
  const h = Number(hm.slice(0, 2));
  return `${h % 12 || 12}:${hm.slice(3, 5)} ${h < 12 ? 'am' : 'pm'}`;
};
export const monthStart = () => {
  // Calendar month in India, where every salon is billed.
  const ist = new Date(Date.now() + 5.5 * 3_600_000);
  return new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 5.5 * 3_600_000,
  );
};
