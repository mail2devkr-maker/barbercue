// A page left open in a hidden browser tab must not keep the server and its database awake,
// and must still hear about an arriving customer. Real lib/realtime, a fake socket under it.
import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { ArrivalAlertOverlay } from '../../components/bookings/ArrivalAlertOverlay';
import { apiFetch } from '../api';
import { useConversation } from '../connect';
import { useTerms } from '../terms';

const mockSocket = {
  connected: false,
  active: false,
  handlers: {},
  on(name, fn) { (this.handlers[name] ??= new Set()).add(fn); },
  off(name, fn) { this.handlers[name]?.delete(fn); },
  emit: jest.fn(),
  io: { on: jest.fn(), off: jest.fn() },
  connect: jest.fn(),
};
jest.mock('socket.io-client', () => ({ io: () => mockSocket }));
jest.mock('../api', () => ({ apiFetch: jest.fn(), getAccessToken: () => 'token', ApiError: class ApiError extends Error {} }));
jest.mock('../auth-context', () => ({ useAuth: () => ({ user: mockUser }) }));
const mockUser = { id: 'u1', audience: 'STAFF', roles: ['SALON_OWNER'], preferredLanguage: 'EN' };

const MINUTE = 60_000;
let visibility;
let page;
let view;

const receive = (name, payload) => act(async () => { for (const fn of mockSocket.handlers[name] ?? []) fn(payload); });
const wait = (ms) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const show = (state) => act(async () => { visibility = state; page.dispatchEvent(new Event('visibilitychange')); });
function Chat() { useConversation('c1'); return null; }
function Terms() { useTerms(); return null; }

async function open(element) {
  await act(async () => { view = TestRenderer.create(element); });
  await wait(1);
  apiFetch.mockClear();
  mockSocket.connect.mockClear();
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  visibility = 'visible';
  page = new EventTarget();
  Object.defineProperty(page, 'visibilityState', { get: () => visibility });
  global.document = page;
  const events = new EventTarget();
  global.window = Object.assign(events, {
    setInterval: (...a) => setInterval(...a),
    clearInterval: (id) => clearInterval(id),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  mockSocket.handlers = {};
  mockSocket.connect.mockReset().mockImplementation(() => { mockSocket.connected = mockSocket.active = true; });
  apiFetch.mockReset().mockImplementation(async (path) => (path.includes('messages') ? { messages: [], hasMore: false } : []));
});
afterEach(async () => {
  await act(async () => view?.unmount());
  view = undefined;
  mockSocket.connected = mockSocket.active = false;
  delete global.document;
  delete global.window;
  jest.useRealTimers();
});

it.each([
  ['arrival alerts', <ArrivalAlertOverlay key="a" salonId="s1" />],
  ['a chat', <Chat key="c" />],
  ['the terms check', <Terms key="t" />],
])('%s: asks while the tab is visible, not once in a hidden night, and at once on return', async (_name, element) => {
  await open(element);
  await wait(2 * MINUTE);
  expect(apiFetch.mock.calls.length).toBeGreaterThanOrEqual(2);

  await show('hidden');
  apiFetch.mockClear();
  await wait(8 * 60 * MINUTE);
  expect(apiFetch).not.toHaveBeenCalled();

  await show('visible');
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it('a hidden dashboard still hears about an arriving customer at once', async () => {
  await open(<ArrivalAlertOverlay salonId="s1" />);
  await show('hidden');
  await receive('booking.arrival_alert', { salonId: 's1', bookingId: 'b1' });
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining('/arrival-alerts'));
});

it('a hidden dashboard whose socket the server closed keeps asking, connects again, then rests', async () => {
  await open(<ArrivalAlertOverlay salonId="s1" />);
  await show('hidden');
  // The sign-in expired: the first connection is closed again, the next one has the renewed sign-in.
  const order = [];
  apiFetch.mockImplementation(async () => { order.push('ask'); return []; });
  let attempt = 0;
  mockSocket.connect.mockImplementation(() => {
    order.push('connect');
    if (++attempt > 1) mockSocket.connected = mockSocket.active = true;
  });
  mockSocket.connected = mockSocket.active = false;
  await wait(MINUTE);
  expect(order).toEqual(['ask', 'connect', 'ask', 'connect']);
  await wait(60 * MINUTE);
  expect(order).toHaveLength(4);
});

it('a page that was closed does not connect again', async () => {
  await open(<ArrivalAlertOverlay salonId="s1" />);
  mockSocket.connected = mockSocket.active = false;
  let answer;
  apiFetch.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  await wait(30_000);
  await act(async () => view.unmount());
  view = undefined;
  await act(async () => answer([]));
  expect(mockSocket.connect).not.toHaveBeenCalled();
});
