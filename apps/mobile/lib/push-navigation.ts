interface OwnerBookingPushBase {
  salonId: string;
  bookingId: string;
}
// A discriminated union (not one interface with a union-typed `type`), so checking
// `payload.type === 'booking.arrival_check'` narrows the whole payload at every call site.
export type OwnerBookingPushData =
  | (OwnerBookingPushBase & { type: 'booking.created' })
  | (OwnerBookingPushBase & { type: 'booking.rescheduled' })
  | (OwnerBookingPushBase & { type: 'booking.cancelled' })
  | (OwnerBookingPushBase & { type: 'booking.arrival_check' })
  | (OwnerBookingPushBase & { type: 'booking.visit_check' })
  /** "Good morning": about the shop, not one booking; opens that shop's dashboard. */
  | { type: 'shop.morning_report'; salonId: string };
type OwnerBookingPushListener = (payload: OwnerBookingPushData) => boolean;

export type CustomerBookingPushData = {
  type: 'booking.reminder';
  salonId: string;
  bookingId: string;
  /** The button tapped under the reminder; without one the visit just opens. */
  wish?: VisitWish;
};
export type VisitWish = 'coming' | 'time';
type CustomerBookingPushListener = (payload: CustomerBookingPushData) => boolean;

/** A new chat message for the customer (never the salon side): only the conversation's id is used. */
export type CustomerChatPushData = { type: 'connect.message'; conversationId: string };
type CustomerChatPushListener = (payload: CustomerChatPushData) => boolean;
let pendingCustomerChatPush: CustomerChatPushData | null = null;
const customerChatPushListeners = new Set<CustomerChatPushListener>();

export function parseCustomerChatPushData(value: unknown): CustomerChatPushData | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (data.type !== 'connect.message') return null;
  if (typeof data.conversationId !== 'string' || !/^[\w-]{8,64}$/.test(data.conversationId)) return null;
  // The same person can own a salon too: a salon-side message links to the dashboard, not to /account.
  if (typeof data.deepLink !== 'string' || !data.deepLink.startsWith('/account/')) return null;
  return { type: 'connect.message', conversationId: data.conversationId };
}

export function requestCustomerChatPushNavigation(payload: CustomerChatPushData): void {
  pendingCustomerChatPush = payload;
  replayPendingCustomerChatPushNavigation();
}

export function subscribeToCustomerChatPushNavigation(listener: CustomerChatPushListener): () => void {
  customerChatPushListeners.add(listener);
  replayPendingCustomerChatPushNavigation();
  return () => customerChatPushListeners.delete(listener);
}

export function replayPendingCustomerChatPushNavigation(): void {
  if (!pendingCustomerChatPush) return;
  for (const listener of customerChatPushListeners) {
    if (listener(pendingCustomerChatPush)) {
      pendingCustomerChatPush = null;
      return;
    }
  }
}

let pendingOwnerBookingPush: OwnerBookingPushData | null = null;
const ownerBookingPushListeners = new Set<OwnerBookingPushListener>();
let pendingCustomerBookingPush: CustomerBookingPushData | null = null;
const customerBookingPushListeners = new Set<CustomerBookingPushListener>();

/**
 * Narrowly accepts the IDs-only booking payload the backend emits. Notification data is an
 * untrusted transport boundary, so it must never become a navigation target without shape
 * validation first.
 */
export function parseOwnerBookingPushData(value: unknown): OwnerBookingPushData | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (data.type === 'shop.morning_report')
    return typeof data.salonId === 'string' && data.salonId ? { type: data.type, salonId: data.salonId } : null;
  if (
    data.type !== 'booking.created' &&
    data.type !== 'booking.rescheduled' &&
    data.type !== 'booking.cancelled' &&
    data.type !== 'booking.arrival_check' &&
    data.type !== 'booking.visit_check'
  ) return null;
  if (typeof data.salonId !== 'string' || data.salonId.length === 0) return null;
  if (typeof data.bookingId !== 'string' || data.bookingId.length === 0) return null;
  return { type: data.type, salonId: data.salonId, bookingId: data.bookingId };
}

/** An offer, "time for your next visit", or a time that opened: opens that shop's booking page. */
export type ShopMessagePushData = { path: string };
type ShopMessagePushListener = (payload: ShopMessagePushData) => boolean;
let pendingShopMessagePush: ShopMessagePushData | null = null;
const shopMessagePushListeners = new Set<ShopMessagePushListener>();

export function parseShopMessagePushData(value: unknown): ShopMessagePushData | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (data.type !== 'shop.win_back' && data.type !== 'shop.offer' && data.type !== 'booking.time_open') return null;
  // Only a booking page of this app, never another address.
  return typeof data.path === 'string' && /^book\/[\w-]+(\?[\w=&%-]*)?$/.test(data.path) ? { path: `/${data.path}` } : null;
}

export function requestShopMessagePushNavigation(payload: ShopMessagePushData): void {
  pendingShopMessagePush = payload;
  replayPendingShopMessagePushNavigation();
}

export function subscribeToShopMessagePushNavigation(listener: ShopMessagePushListener): () => void {
  shopMessagePushListeners.add(listener);
  replayPendingShopMessagePushNavigation();
  return () => shopMessagePushListeners.delete(listener);
}

export function replayPendingShopMessagePushNavigation(): void {
  if (!pendingShopMessagePush) return;
  for (const listener of shopMessagePushListeners) {
    if (listener(pendingShopMessagePush)) {
      pendingShopMessagePush = null;
      return;
    }
  }
}

export function requestOwnerBookingPushNavigation(payload: OwnerBookingPushData): void {
  pendingOwnerBookingPush = payload;
  replayPendingOwnerBookingPushNavigation();
}

export function parseCustomerBookingPushData(value: unknown): CustomerBookingPushData | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (data.type !== 'booking.reminder') return null;
  if (typeof data.salonId !== 'string' || data.salonId.length === 0) return null;
  if (typeof data.bookingId !== 'string' || data.bookingId.length === 0) return null;
  return { type: 'booking.reminder', salonId: data.salonId, bookingId: data.bookingId };
}

export function requestCustomerBookingPushNavigation(payload: CustomerBookingPushData): void {
  pendingCustomerBookingPush = payload;
  replayPendingCustomerBookingPushNavigation();
}

export function subscribeToCustomerBookingPushNavigation(listener: CustomerBookingPushListener): () => void {
  customerBookingPushListeners.add(listener);
  replayPendingCustomerBookingPushNavigation();
  return () => customerBookingPushListeners.delete(listener);
}

export function replayPendingCustomerBookingPushNavigation(): void {
  if (!pendingCustomerBookingPush) return;
  for (const listener of customerBookingPushListeners) {
    if (listener(pendingCustomerBookingPush)) {
      pendingCustomerBookingPush = null;
      return;
    }
  }
}

/**
 * Returns a disposer. The listener returns true only after it has safely selected a salon and
 * navigated; until then the payload remains queued for cold starts and auth restoration.
 */
export function subscribeToOwnerBookingPushNavigation(listener: OwnerBookingPushListener): () => void {
  ownerBookingPushListeners.add(listener);
  replayPendingOwnerBookingPushNavigation();
  return () => ownerBookingPushListeners.delete(listener);
}

export function replayPendingOwnerBookingPushNavigation(): void {
  if (!pendingOwnerBookingPush) return;
  for (const listener of ownerBookingPushListeners) {
    if (listener(pendingOwnerBookingPush)) {
      pendingOwnerBookingPush = null;
      return;
    }
  }
}
