import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import OwnerConnectChatScreen from '../OwnerConnectChatScreen';

const mockStore: Record<string, string> = {};
let mockIds = 0;
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: () => `test-key-${++mockIds}` }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../../lib/salon-context', () => ({ useSalon: () => ({ selectedSalonId: 'salon-1' }), useOptionalSalon: () => ({ selectedSalonId: 'salon-1' }) }));
jest.mock('../../../lib/network-status', () => ({ useOnlineStatus: () => true }));
jest.mock('../../../lib/realtime', () => ({ getRealtimeSocket: () => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn() }), onReconnect: () => () => undefined }));
jest.mock('../../../lib/secure-storage', () => ({
  getItem: async (k: string) => mockStore[k] ?? null,
  setItem: async (k: string, v: string) => { mockStore[k] = v; },
  deleteItem: async (k: string) => { delete mockStore[k]; },
}));
jest.mock('../../../lib/api', () => {
  class ApiError extends Error {
    status: number;
    constructor(code: number, body: { error: { message: string } }) {
      super(body.error.message);
      this.status = code;
    }
  }
  return { apiFetch: jest.fn(), apiUploadImage: jest.fn(), getApiBaseUrl: () => 'https://api.test/api/v1', getAccessToken: () => 't', ApiError, NativeUploadError: class extends Error {} };
});
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-location', () => ({ Accuracy: { High: 4 } }));

const api = jest.requireMock('../../../lib/api') as { apiFetch: jest.Mock; ApiError: new (s: number, b: object) => Error };
const detail = {
  id: 'c1', kind: 'BOOKING', side: 'SALON', role: 'OWNER', card: null, lifecycle: { status: 'ACTIVE', writableUntil: null, reason: null }, presence: { online: true, lastActiveAt: null },
  lastMessageSeq: 1, muted: false, archived: false, blockedByMe: false, blockedByOther: false, hasOpenComplaint: false, title: 'Asha', canAssign: true, staff: [],
  flags: { ai: false, actions: false, quotations: false, translation: false, location: false },
};
const message = { id: 'm1', seq: 1, sender: 'CUSTOMER', senderName: 'Asha', mine: false, kind: 'TEXT', body: 'Is 5 PM free?', deleted: false, edited: false, createdAt: '2026-12-23T08:00:00.000Z', status: null, attachments: [], reactions: [], replyTo: null, meta: null, intent: null };
const nav = { setOptions: jest.fn(), goBack: jest.fn() };
const open = () => render(<OwnerConnectChatScreen route={{ key: 'k', name: 'OwnerConnectChat', params: { conversationId: 'c1' } } as never} navigation={nav as never} />);
let postFails: Error | null = null;
const posts = () => api.apiFetch.mock.calls.filter(([p, o]) => p === 'connect/conversations/c1/messages' && o?.method === 'POST');

describe('OwnerConnectChatScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    postFails = null;
    for (const k of Object.keys(mockStore)) delete mockStore[k];
    api.apiFetch.mockImplementation(async (path: string, o?: RequestInit) => {
      if (path === 'connect/conversations/c1') return detail;
      if (path.startsWith('connect/conversations/c1/messages?')) return { messages: [message], hasMore: false };
      if (path === 'connect/conversations/c1/messages' && o?.method === 'POST' && postFails) throw postFails;
      if (/actions|quotations|complaints|saved-replies/.test(path)) return [];
      return {};
    });
  });

  it('shows the chat and sends a reply', async () => {
    const r = await open();
    await waitFor(() => expect(r.getByText('Is 5 PM free?')).toBeTruthy());
    await fireEvent.changeText(r.getByLabelText('Message'), 'Yes, come at 5.');
    await fireEvent.press(r.getByLabelText('Send'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(posts()[0][1].body)).toMatchObject({ body: 'Yes, come at 5.', lastSeenSeq: 1 });
    await waitFor(() => expect(r.getByLabelText('Message').props.value).toBe(''));
  });

  it('keeps an offline message on the phone and retries it with the same id', async () => {
    postFails = new api.ApiError(0, { error: { message: 'offline' } });
    const r = await open();
    await waitFor(() => expect(r.getByText('Is 5 PM free?')).toBeTruthy());
    await fireEvent.changeText(r.getByLabelText('Message'), 'On my way');
    await fireEvent.press(r.getByLabelText('Send'));
    await waitFor(() => expect(r.getByText('Waiting to send…')).toBeTruthy());
    const first = JSON.parse(posts()[0][1].body).clientMessageId;
    expect(mockStore['fq-connect-pending.c1']).toContain(first);
    await r.unmount();
    postFails = null;
    await open();
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(JSON.parse(posts()[1][1].body).clientMessageId).toBe(first);
    await waitFor(() => expect(mockStore['fq-connect-pending.c1']).toBeUndefined());
  });

  it('keeps the typed text when the server refuses it', async () => {
    postFails = new api.ApiError(409, { error: { message: 'A colleague just replied.' } });
    const r = await open();
    await waitFor(() => expect(r.getByText('Is 5 PM free?')).toBeTruthy());
    await fireEvent.changeText(r.getByLabelText('Message'), 'Hello');
    await fireEvent.press(r.getByLabelText('Send'));
    await waitFor(() => expect(r.getByText('A colleague just replied.')).toBeTruthy());
    expect(r.getByLabelText('Message').props.value).toBe('Hello');
  });
});
