import { z } from 'zod';
import { CONTACT_NAME_MAX_LENGTH } from './contact';

/**
 * Issue DropBox #11: a shop's own list of the customers it already had before FastQue. It is used only to show that shop
 * which FastQue customers are existing ones and which are new. It is never matched across shops, never tells the owner
 * whether a number has a FastQue account, and FastQue contacts nobody on it: the shop may send an invitation itself,
 * from its own WhatsApp.
 */
export const KNOWN_CUSTOMERS_MAX_PER_REQUEST = 250;
export const KNOWN_CUSTOMERS_MAX_PER_SALON = 10_000;

/** EXISTING = on the shop's own list. NEW = came through FastQue and is not on that list. */
export const CUSTOMER_RELATIONS = ['existing', 'new'] as const;
export type CustomerRelation = (typeof CUSTOMER_RELATIONS)[number];

export const knownCustomersImportSchema = z
  .object({
    contacts: z
      .array(
        z
          .object({
            phone: z.string().trim().min(1).max(32),
            name: z.string().trim().max(CONTACT_NAME_MAX_LENGTH).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(KNOWN_CUSTOMERS_MAX_PER_REQUEST),
    /** false: only count what would happen. true: save. */
    save: z.boolean().default(false),
  })
  .strict();
export type KnownCustomersImportInput = z.infer<typeof knownCustomersImportSchema>;

export const knownCustomersQuerySchema = z.object({
  q: z.string().trim().min(1).max(60).optional(),
  offset: z.coerce.number().int().min(0).max(KNOWN_CUSTOMERS_MAX_PER_SALON).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type KnownCustomersQuery = z.infer<typeof knownCustomersQuerySchema>;

export interface KnownCustomersImportResultDto {
  saved: boolean;
  total: number;
  /** Added now when `saved`, otherwise the number that would be added. */
  added: number;
  alreadyOnList: number;
  repeatedInList: number;
  /** Positions (from 0) of the entries that are not a valid phone number. They are never saved. */
  invalid: number[];
}

export interface KnownCustomerDto {
  id: string;
  phone: string;
  name: string | null;
  /** When the shop last opened a WhatsApp invitation for this person. */
  invitedAt: string | null;
}

export interface KnownCustomersPageDto {
  total: number;
  items: KnownCustomerDto[];
  nextOffset: number | null;
}

/** One person per line: the phone number, then optionally a comma and the name. Blank lines are skipped. */
export function parseKnownCustomerLines(text: string): KnownCustomersImportInput['contacts'] {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      const cut = line.search(/[,;\t]/);
      const phone = (cut < 0 ? line : line.slice(0, cut)).trim().slice(0, 32) || '?';
      const name = cut < 0 ? '' : line.slice(cut + 1).replace(/[,;\t\s]+/g, ' ').trim().slice(0, CONTACT_NAME_MAX_LENGTH).trim();
      return name ? { phone, name } : { phone };
    });
}
