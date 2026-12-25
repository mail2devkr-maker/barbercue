import { Language } from './enums';
import { toHinglish } from './i18n/hinglish';

/** The shop owner gets the day's report at this hour of the shop's own clock. */
export const MORNING_REPORT_HOUR = 8;
/** A server that was down then may still send it up to this hour; later the day has moved on. */
export const MORNING_REPORT_UNTIL_HOUR = 11;
/** Fewer photos than this and the shop page looks empty. */
export const MORNING_REPORT_MIN_PHOTOS = 3;

/** What an owner can do today, the most pressing first. */
export const MORNING_TASKS = ['visit_checks', 'location', 'unpaid', 'win_back', 'photos', 'offer', 'share'] as const;
export type MorningTask = (typeof MORNING_TASKS)[number];

export interface MorningTaskDto {
  task: MorningTask;
  /** How many visits, invoices or customers it is about; 0 where a number says nothing. */
  count: number;
}

export interface MorningReportDto {
  salonId: string;
  salonName: string;
  currency: string | null;
  /** The shop's calendar day, YYYY-MM-DD. */
  date: string;
  today: { bookings: number; firstAt: string | null; timezone: string };
  yesterday: {
    customers: number;
    /** Payments the shop recorded, less refunds; null when it has never recorded any. */
    earnings: number | null;
  };
  tasks: MorningTaskDto[];
}

/** "₹1,250" for a message written on the server or shown on a card. */
export function reportMoney(amount: number, currency: string | null): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency ?? 'INR', maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency ?? ''} ${Math.round(amount)}`.trim();
  }
}

const WORDS: Record<MorningTask, { en: (n: number) => string; hi: (n: number) => string }> = {
  visit_checks: {
    en: (n) => (n === 1 ? 'Close 1 past booking' : `Close ${n} past bookings`),
    hi: (n) => `${n} पुरानी बुकिंग बंद करें`,
  },
  location: { en: () => 'Set your shop location', hi: () => 'दुकान की लोकेशन सेट करें' },
  unpaid: {
    en: (n) => (n === 1 ? 'Collect 1 unpaid bill' : `Collect ${n} unpaid bills`),
    hi: (n) => `${n} बाकी बिल के पैसे लें`,
  },
  win_back: {
    en: (n) => (n === 1 ? 'Call back 1 old customer' : `Call back ${n} old customers`),
    hi: (n) => (n === 1 ? '1 पुराने ग्राहक को वापस बुलाएँ' : `${n} पुराने ग्राहकों को वापस बुलाएँ`),
  },
  photos: { en: () => 'Add photos of your shop', hi: () => 'दुकान की फ़ोटो लगाएँ' },
  offer: { en: () => 'Start an offer', hi: () => 'एक ऑफ़र शुरू करें' },
  share: { en: () => 'Share your booking link', hi: () => 'अपना बुकिंग लिंक शेयर करें' },
};

/** "Call back 6 old customers", in the reader's language. */
export function morningTaskText(language: Language | `${Language}` | null | undefined, { task, count }: MorningTaskDto): string {
  const words = WORDS[task];
  if (language === Language.HI) return words.hi(count);
  return language === Language.HINGLISH ? toHinglish(words.hi(count)) : words.en(count);
}

/** The two sentences on the dashboard card. `nextTime` is already on the shop's clock. */
export function morningLines(
  language: Language | `${Language}` | null | undefined,
  report: Pick<MorningReportDto, 'today' | 'yesterday' | 'currency'>,
  nextTime: string | null,
): { title: string; today: string; yesterday: string } {
  const { bookings } = report.today;
  const { customers, earnings } = report.yesterday;
  const money = earnings ? reportMoney(earnings, report.currency) : null;
  if (language === Language.HI || language === Language.HINGLISH) {
    const say = (text: string) => (language === Language.HI ? text : toHinglish(text));
    const past = [customers > 0 && `${customers} ग्राहक`, money].filter(Boolean).join(', ');
    return {
      title: say('आज आपकी दुकान'),
      today: say(bookings > 0 ? `आज ${bookings} बुकिंग${nextTime ? `, अगली ${nextTime} पर` : ''}।` : 'आज अभी कोई बुकिंग नहीं है।'),
      yesterday: say(past ? `कल: ${past}।` : 'कल कोई विज़िट दर्ज नहीं हुई।'),
    };
  }
  const past = [customers > 0 && `${customers} customer${customers === 1 ? '' : 's'}`, money].filter(Boolean).join(', ');
  return {
    title: 'Your shop today',
    today: bookings > 0 ? `${bookings} booking${bookings === 1 ? '' : 's'} today${nextTime ? `, next at ${nextTime}` : ''}.` : 'No bookings today yet.',
    yesterday: past ? `Yesterday: ${past}.` : 'Yesterday: no visits recorded.',
  };
}

/** The dashboard already asks about past visits and the shop's location in cards of their own; `alsoShown`: what else it lists. */
export const cardTasks = (report: MorningReportDto, alsoShown: MorningTask[] = []): MorningTaskDto[] =>
  report.tasks.filter(({ task }) => task !== 'visit_checks' && task !== 'location' && !alsoShown.includes(task)).slice(0, 3);
