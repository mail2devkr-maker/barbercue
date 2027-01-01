import { z } from 'zod';
import { Language, Role, SessionAudience } from '../enums';
import { toHinglish } from '../i18n';

/**
 * Terms and policies. This file is small and part of the main package; the wording itself is in the
 * files beside it and is loaded only where it is read (`@barbercue/shared/dist/legal/documents`).
 *
 * Changing the meaning of a text that people accept needs a new version here: everyone is then asked
 * once more. Correcting a spelling mistake does not. The version starts with the day of the change;
 * a second change on the same day adds .2, .3 and so on.
 */
export const LEGAL_VERSION = {
  OWNER_TERMS: '2026-12-25.2',
  CUSTOMER_TERMS: '2026-12-25.2',
} as const;
export type TermsDocument = keyof typeof LEGAL_VERSION;
/** The day of a version, yyyy-mm-dd. */
export const legalDay = (version: string): string => version.slice(0, 10);

export const LEGAL_PATHS = { root: 'legal', terms: 'terms', accept: 'accept' } as const;
/** The page of each text on fastque.com. */
export const TERMS_PAGE: Record<TermsDocument, string> = { OWNER_TERMS: '/business-terms', CUSTOMER_TERMS: '/terms' };

/** What the acceptance page sends. The server decides itself which document the account needs. */
export const acceptTermsSchema = z.object({
  document: z.enum(['OWNER_TERMS', 'CUSTOMER_TERMS']),
  version: z.string().max(20),
  /** The language the person read it in. */
  language: z.nativeEnum(Language),
  channel: z.enum(['WEB', 'ANDROID', 'IOS']),
});
export type AcceptTermsInput = z.infer<typeof acceptTermsSchema>;

export interface TermsStatusDto {
  /** null: this account is not asked to accept anything (staff, FastQue's own team). */
  document: TermsDocument | null;
  version: string | null;
  accepted: boolean;
  acceptedAt: string | null;
}

/** Which terms a signed-in person accepts: shop owners their own, customers theirs, nobody else any. */
export function termsFor(user: { audience?: SessionAudience | string | null; roles?: readonly (Role | string)[] | null } | null | undefined): TermsDocument | null {
  const roles = user?.roles ?? [];
  if (user?.audience === SessionAudience.STAFF && roles.includes(Role.SALON_OWNER)) return 'OWNER_TERMS';
  if (user?.audience === SessionAudience.CUSTOMER && roles.includes(Role.CUSTOMER)) return 'CUSTOMER_TERMS';
  return null;
}

/** English first, then Hindi. Hinglish is made from the Hindi (i18n/hinglish.ts). */
export type LegalText = readonly [english: string, hindi: string];
export type LegalBlock = LegalText | { readonly list: readonly LegalText[] } | { readonly heading: LegalText } | { readonly cookieChoice: true };
export interface LegalSection {
  readonly id: string;
  readonly title: LegalText;
  readonly body: readonly LegalBlock[];
}
export interface LegalDocument {
  readonly path: string;
  /** Day of the last change, yyyy-mm-dd. */
  readonly updated: string;
  readonly title: LegalText;
  readonly lead: LegalText;
  /** The most important points in a few plain sentences. */
  readonly short: readonly LegalText[];
  readonly sections: readonly LegalSection[];
}

export const legalText = ([english, hindi]: LegalText, language: string | null | undefined): string =>
  language === Language.HI ? hindi : language === Language.HINGLISH ? toHinglish(hindi) : english;

/**
 * Who runs FastQue. The consumer rules want the address of the headquarters and of every other office,
 * a phone number and the name of the grievance officer on the website; fill them in here when the company
 * supplies them and every page shows them. Never put a guess here.
 */
export const COMPANY_DETAILS: {
  legalName: string; email: string; website: string;
  address: string | null; office: string | null; phone: string | null; cin: string | null; gstin: string | null;
  grievanceOfficer: { name: string; phone: string } | null;
} = {
  legalName: 'FastQue Digital Technology Private Limited',
  email: 'support@fastque.com',
  website: 'fastque.com',
  address: 'Ground Floor, C/O Devdutta, near Shiv Temple, Barahrup, PO Warishpur, PS Bhagwanpur, Vaishali, Bihar 844114',
  office: 'Shri Krishna Puri Colony, Ward No. 09, near Narayani Sewa Sansthan and Laliteshna ITI College, Adalpur Bagmusha, Hajipur, Vaishali, Bihar 844101',
  phone: '+91 99111 49201',
  cin: 'U62020BR2026PTC089573',
  gstin: '10AAHCF3522A1ZK',
  grievanceOfficer: { name: 'Ashish', phone: '+91 98740 66110' },
};
/** Link that starts a call: digits and the plus sign only. */
export const callLink = (phone: string): string => `tel:${phone.replace(/[^+\d]/g, '')}`;
