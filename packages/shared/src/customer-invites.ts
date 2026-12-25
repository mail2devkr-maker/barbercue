import { z } from 'zod';
import { Language } from './enums';
import { toHinglish } from './i18n';

/**
 * Two ways a shop asks its own customers to come (back): "Call them back" for people whose last visit here is a month
 * or more ago, and an invitation for the people on the shop's own list from before FastQue. FastQue sends only the
 * in-app message, and only to customers with an account who have not turned offers off. WhatsApp messages are opened
 * ready to send on the shop's own phone; the shop sends them, never FastQue.
 */
export const WIN_BACK_AFTER_DAYS = 30;
/** Someone who has not come for a year has moved on; asking again would only be a nuisance. */
export const WIN_BACK_UP_TO_DAYS = 365;
/** One person is not asked again before this many days have passed. */
export const WIN_BACK_AGAIN_DAYS = 30;

export interface WinBackPersonDto {
  /** The customer's account id, or the phone number of someone without an account. */
  key: string;
  name: string | null;
  phone: string | null;
  lastVisitAt: string;
  visits: number;
  lastService: string | null;
  /** Has an account, so FastQue can send the message in the app. */
  inApp: boolean;
  /** When this shop last asked this person; null when it has not asked within WIN_BACK_AGAIN_DAYS. */
  invitedAt: string | null;
}

export interface WinBackDto {
  total: number;
  /** How many would get the in-app message if it were sent now. */
  canNotify: number;
  people: WinBackPersonDto[];
}

export interface WinBackSendResultDto {
  sent: number;
}

export const winBackInvitedSchema = z.object({ key: z.string().trim().min(1).max(64) }).strict();
export type WinBackInvitedInput = z.infer<typeof winBackInvitedSchema>;

interface InviteWords {
  customerName?: string | null;
  shopName: string;
  url: string;
}

const first = (name: string | null | undefined): string => name?.trim().split(/\s+/)[0] ?? '';

type Chosen = Language | `${Language}` | null | undefined;

const inLanguage = (language: Chosen, en: string, hi: string): string =>
  language === Language.HI ? hi : language === Language.HINGLISH ? toHinglish(hi) : en;

/** WhatsApp text for a customer who has not come for a while. The link stands on its own line. */
export function winBackWhatsAppText(language: Chosen, w: InviteWords): string {
  const name = first(w.customerName);
  return `${inLanguage(
    language,
    `Hello${name ? ` ${name}` : ''}! It has been a while since your last visit to ${w.shopName}. Choose a time that suits you:`,
    `नमस्ते${name ? ` ${name}` : ''}! ${w.shopName} में आपको आए काफ़ी दिन हो गए। अपनी पसंद का समय चुनें:`,
  )}\n${w.url}`;
}

/** WhatsApp text with the private link to a sold package; it works without a FastQue account. */
export function packageWhatsAppText(language: Chosen, w: InviteWords & { packageName: string }): string {
  const name = first(w.customerName);
  return `${inLanguage(
    language,
    `Hello${name ? ` ${name}` : ''}! Your package "${w.packageName}" at ${w.shopName}. See here what is left and until when it is valid:`,
    `नमस्ते${name ? ` ${name}` : ''}! ${w.shopName} में आपका पैकेज "${w.packageName}"। कितना बचा है और कब तक चलेगा, यहाँ देखें:`,
  )}\n${w.url}`;
}

/** WhatsApp text for a customer the shop already had: from now on they can book without waiting. */
export function joinWhatsAppText(language: Chosen, w: InviteWords): string {
  const name = first(w.customerName);
  return `${inLanguage(
    language,
    `Hello${name ? ` ${name}` : ''}! You can now book ${w.shopName} from your phone and skip the wait:`,
    `नमस्ते${name ? ` ${name}` : ''}! अब ${w.shopName} में घर बैठे बुकिंग करें और इंतज़ार से बचें:`,
  )}\n${w.url}`;
}
