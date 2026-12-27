import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { CONCIERGE_DEFAULT_SETTINGS } from '@barbercue/shared';
import OwnerConciergeScreen from '../OwnerConciergeScreen';
import OwnerConciergeChatScreen from '../OwnerConciergeChatScreen';

let mockIds = 0;
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: () => `test-key-${++mockIds}` }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: (f: () => void) => jest.requireActual<typeof React>('react').useEffect(f, [f]) }));
jest.mock('../../../lib/salon-context', () => ({ useSalon: () => ({ selectedSalonId: 'salon-1' }), useOptionalSalon: () => ({ selectedSalonId: 'salon-1' }) }));
jest.mock('../../../lib/network-status', () => ({ useOnlineStatus: () => true }));
jest.mock('../../../lib/realtime', () => ({ getRealtimeSocket: () => ({ on: jest.fn(), off: jest.fn() }), onReconnect: () => () => undefined }));
jest.mock('../../../lib/api', () => ({
  apiFetch: jest.fn(), getApiBaseUrl: () => 'https://api.test/api/v1', getAccessToken: () => 't',
  ApiError: class extends Error {},
}));
const api = jest.requireMock('../../../lib/api') as { apiFetch: jest.Mock };
const calls = (end: string, method: string) => api.apiFetch.mock.calls.filter(([p, o]) => p === `concierge/salons/salon-1${end}` && o?.method === method);
let thread: Record<string, unknown>;
let failReply = false;

beforeEach(() => {
  jest.clearAllMocks();
  failReply = false;
  thread = { conversationId: 'c1', state: 'AI', assistantName: 'Asha Bot', salon: null, signedIn: false, channel: 'WEB', reason: null, windowOpen: true, messages: [{ id: 'm1', seq: 1, author: 'CUSTOMER', text: 'Is 5 PM free?', cards: [], actions: [], hasImage: false, status: 'SENT', at: '2026-12-23T08:00:00.000Z' }] };
  api.apiFetch.mockImplementation(async (path: string, o?: RequestInit) => {
    if (path.endsWith('/reply') && failReply) throw new Error('offline');
    if (path === 'concierge/salons/salon-1') return { settings: { ...CONCIERGE_DEFAULT_SETTINGS, enabled: true }, inRollout: true, flags: { CONCIERGE_PROACTIVE_ENABLED: false }, whatsapp: { setup: { ready: true }, accounts: [] } };
    if (path.includes('/insights')) return { conversations: 3, bookings: 1, queueJoins: 0, conversionPercent: 33.3, bookedValuePaise: 25000, completedValuePaise: 0, receivedPaise: 0, waitingNow: 1, rating: null, month: { replies: 9, replyLimit: 1000, totalPaise: 0, whatsappUnpriced: 2 } };
    if (path.endsWith('/inbox/c1') && !o?.body) return thread;
    if (path.includes('/inbox')) return { items: [{ id: 'c1', channel: 'WEB', state: 'HUMAN', who: 'Asha', lastText: 'Is 5 PM free?', lastAt: '2026-12-23T08:00:00.000Z', needsHuman: true, reason: null, windowOpen: true }], nextCursor: null };
    return {};
  });
});

it('lists chats, opens one, and saves the pause switch', async () => {
  const navigate = jest.fn();
  const r = await render(<OwnerConciergeScreen navigation={{ navigate } as never} route={{} as never} />);
  await waitFor(() => expect(r.getByText('Needs you')).toBeTruthy());
  await fireEvent.press(r.getByLabelText('Open chat with Asha'));
  expect(navigate).toHaveBeenCalledWith('OwnerConciergeChat', { conversationId: 'c1', title: 'Asha' });
  await fireEvent.press(r.getByLabelText('Pause'));
  await waitFor(() => expect(calls('/settings', 'PATCH')).toHaveLength(1));
  expect(JSON.parse(calls('/settings', 'PATCH')[0][1].body)).toEqual({ paused: true });
});

const chat = () => render(<OwnerConciergeChatScreen navigation={{} as never} route={{ params: { conversationId: 'c1' } } as never} />);
it('takes over, and repeats a failed reply with the same id', async () => {
  const r = await chat();
  await waitFor(() => expect(r.getByText('Is 5 PM free?')).toBeTruthy());
  await fireEvent.press(r.getByLabelText('Take over'));
  await waitFor(() => expect(calls('/inbox/c1/state', 'POST')).toHaveLength(1));
  failReply = true;
  await fireEvent.changeText(r.getByLabelText('Your reply'), 'Yes, come at 5.');
  await fireEvent.press(r.getByLabelText('Send'));
  await waitFor(() => expect(calls('/inbox/c1/reply', 'POST')).toHaveLength(1));
  await waitFor(() => expect(r.getByLabelText('Your reply').props.value).toBe('Yes, come at 5.'));
  failReply = false;
  await fireEvent.press(r.getByLabelText('Send'));
  await waitFor(() => expect(calls('/inbox/c1/reply', 'POST')).toHaveLength(2));
  const ids = calls('/inbox/c1/reply', 'POST').map((c) => (JSON.parse(c[1].body) as { clientMessageId: string }).clientMessageId);
  expect(ids[0]).toBe(ids[1]);
});
it('does not offer a reply after the WhatsApp window has closed', async () => {
  thread = { ...thread, channel: 'WHATSAPP', windowOpen: false };
  const r = await chat();
  await waitFor(() => expect(r.getByText(/within 24 hours/)).toBeTruthy());
  expect(r.queryByLabelText('Send')).toBeNull();
});
