import { parseCustomerBookingPushData, parseCustomerChatPushData, parseOwnerBookingPushData, parseShopMessagePushData, requestCustomerChatPushNavigation, subscribeToCustomerChatPushNavigation } from '../push-navigation';

describe('owner booking push payload parsing', () => {
  it.each(['booking.created', 'booking.rescheduled', 'booking.cancelled', 'booking.arrival_check', 'booking.visit_check'] as const)('accepts %s', (type) => {
    expect(parseOwnerBookingPushData({ type, salonId: 's1', bookingId: 'b1' })).toEqual({ type, salonId: 's1', bookingId: 'b1' });
  });

  it('rejects unrelated or malformed payloads', () => {
    expect(parseOwnerBookingPushData({ type: 'queue.updated', salonId: 's1', bookingId: 'b1' })).toBeNull();
    expect(parseOwnerBookingPushData({ type: 'booking.cancelled', salonId: '', bookingId: 'b1' })).toBeNull();
  });

  it('accepts only IDs-only customer reminder payloads', () => {
    expect(parseCustomerBookingPushData({ type: 'booking.reminder', salonId: 's1', bookingId: 'b1' })).toEqual({
      type: 'booking.reminder', salonId: 's1', bookingId: 'b1',
    });
    expect(parseCustomerBookingPushData({ type: 'booking.reminder', salonId: '', bookingId: 'b1' })).toBeNull();
    expect(parseCustomerBookingPushData({ type: 'booking.created', salonId: 's1', bookingId: 'b1' })).toBeNull();
  });
});

describe('customer chat push', () => {
  const push = { type: 'connect.message', conversationId: 'c0nversation-1', deepLink: '/account/messages/c0nversation-1' };

  it('keeps only the conversation id, and only for the customer side', () => {
    expect(parseCustomerChatPushData(push)).toEqual({ type: 'connect.message', conversationId: 'c0nversation-1' });
    expect(parseCustomerChatPushData({ ...push, deepLink: '/dashboard/salons/s1/connect' })).toBeNull();
    expect(parseCustomerChatPushData({ ...push, deepLink: undefined })).toBeNull();
    expect(parseCustomerChatPushData({ ...push, conversationId: '../admin' })).toBeNull();
    expect(parseCustomerChatPushData({ ...push, type: 'queue.updated' })).toBeNull();
    expect(parseCustomerChatPushData(null)).toBeNull();
  });

  it('waits until the app can open it, and opens it once', () => {
    const payload = { type: 'connect.message', conversationId: 'c0nversation-1' } as const;
    requestCustomerChatPushNavigation(payload);
    const notReady = jest.fn(() => false);
    const stop = subscribeToCustomerChatPushNavigation(notReady);
    stop();
    const ready = jest.fn(() => true);
    const stopReady = subscribeToCustomerChatPushNavigation(ready);
    stopReady();
    const later = jest.fn(() => true);
    subscribeToCustomerChatPushNavigation(later)();
    expect([notReady.mock.calls.length, ready.mock.calls.length, later.mock.calls.length]).toEqual([1, 1, 0]);
  });
});

describe('the morning report', () => {
  it('needs only the shop', () => {
    expect(parseOwnerBookingPushData({ type: 'shop.morning_report', salonId: 's1' })).toEqual({ type: 'shop.morning_report', salonId: 's1' });
    expect(parseOwnerBookingPushData({ type: 'shop.morning_report' })).toBeNull();
  });
});

describe('a message from a shop', () => {
  it('opens that shop\'s booking page and nothing else', () => {
    const path = 'book/studio-360-a56b04?country=in&city=hajipur&offer=1b2c-3d';
    expect(parseShopMessagePushData({ type: 'shop.offer', path })).toEqual({ path: `/${path}` });
    expect(parseShopMessagePushData({ type: 'shop.win_back', path: 'book/studio-360' })).toEqual({ path: '/book/studio-360' });
    const opened = 'book/studio-360?country=in&city=hajipur&serviceId=a1%2Cb2&staffId=c3&date=2026-12-26';
    expect(parseShopMessagePushData({ type: 'booking.time_open', path: opened })).toEqual({ path: `/${opened}` });
    for (const bad of ['https://example.com', '//example.com', 'dashboard/admin', 'book/../admin', 'book/x#y', '', undefined])
      expect(parseShopMessagePushData({ type: 'shop.win_back', path: bad })).toBeNull();
    expect(parseShopMessagePushData({ type: 'booking.reminder', path })).toBeNull();
  });
});
