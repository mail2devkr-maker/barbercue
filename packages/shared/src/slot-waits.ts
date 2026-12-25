import { z } from 'zod';

/**
 * "Tell me when a time opens": a customer who found no suitable time on a day is told when a booking of that day
 * is cancelled or moved. No time is held for anybody: the first to book gets it.
 */
export const SLOT_WAITS_PATH = 'slot-waits';
/** Days one person can wait for at the same time, over all shops. */
export const SLOT_WAITS_PER_PERSON = 5;
/** How many people hear about one opened time, in the order they asked. */
export const SLOT_WAIT_TELL_AT_ONCE = 5;
/** Nobody gets more messages than this for one day at one shop. */
export const SLOT_WAIT_MESSAGES = 3;

export const slotWaitSchema = z
  .object({
    salonId: z.string().uuid(),
    /** The shop's calendar day. */
    date: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
    serviceIds: z.array(z.string().uuid()).min(1).max(20),
    /** Only with this barber; left out = anyone. */
    staffId: z.string().uuid().optional(),
  })
  .strict();
export type SlotWaitInput = z.infer<typeof slotWaitSchema>;

export interface SlotWaitDto {
  id: string;
  date: string;
  serviceIds: string[];
  staffId: string | null;
}
