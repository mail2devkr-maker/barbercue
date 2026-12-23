import { QUEUE_CLOSED_TODAY_MESSAGE, QUEUE_PAUSED_MESSAGE, SHOP_CLOSED_TODAY_MESSAGE } from "@barbercue/shared";
import type { SalonListItemDto } from "@barbercue/shared";

/** Why customers cannot join this shop's live queue right now, or null when they can. The server decides
 * (and refuses the join itself); this only picks the words. */
export function queueClosedMessage(salon: Pick<SalonListItemDto, "isClosedForToday" | "queuePaused" | "queueClosedToday">): string | null {
  if (salon.isClosedForToday) return SHOP_CLOSED_TODAY_MESSAGE;
  if (!salon.queuePaused) return null;
  return salon.queueClosedToday ? QUEUE_CLOSED_TODAY_MESSAGE : QUEUE_PAUSED_MESSAGE;
}
