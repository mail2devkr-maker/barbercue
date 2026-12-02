// Owner (2 Dec, Issue DropBox #5 follow-up): the app kept saying "You're offline" while online.
jest.mock('expo-file-system/legacy', () => ({ FileSystemUploadType: { MULTIPART: 1 }, uploadAsync: jest.fn() }));
jest.mock('../secure-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  deleteItem: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../current-language', () => ({
  getCurrentUiStrings: jest.fn(() => ({ networkOfflineMessage: 'You appear to be offline.' })),
}));

import { apiFetch } from '../api';
import { isOnline, reportNetworkSuccess } from '../network-status';

function ok(body: unknown): Response {
  return { status: 200, ok: true, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
}

let fetchMock: jest.Mock;
beforeEach(() => {
  jest.useFakeTimers();
  fetchMock = jest.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  reportNetworkSuccess();
});
afterEach(() => {
  reportNetworkSuccess(); // stops any recovery timer
  jest.useRealTimers();
});

async function settle(): Promise<void> {
  // let the retry delay / probe timers elapse
  for (let i = 0; i < 5; i += 1) await jest.advanceTimersByTimeAsync(1000);
}

it('retries a read once after a transient failure and never flags the app offline', async () => {
  fetchMock.mockRejectedValueOnce(new Error('Network request failed')).mockResolvedValueOnce(ok({ items: [1] }));
  const done = expect(apiFetch('salons?')).resolves.toEqual({ items: [1] });
  await settle();
  await done;
  expect(isOnline()).toBe(true);
});

it('does not flag the app offline when one request fails but the backend answers the health probe', async () => {
  fetchMock
    .mockRejectedValueOnce(new Error('Network request failed')) // POST (not retried)
    .mockResolvedValueOnce(ok({ status: 'ok' })); // health probe
  const done = expect(apiFetch('bookings', { method: 'POST', body: '{}' })).rejects.toMatchObject({ code: 'NETWORK_OFFLINE' });
  await settle();
  await done;
  expect(fetchMock.mock.calls[1][0]).toMatch(/\/health$/);
  expect(isOnline()).toBe(true);
});

it('flags offline only when the backend is unreachable, then recovers by itself', async () => {
  fetchMock.mockRejectedValue(new Error('Network request failed'));
  const done = expect(apiFetch('salons?')).rejects.toMatchObject({ code: 'NETWORK_OFFLINE' });
  await settle();
  await done;
  expect(isOnline()).toBe(false);
  // connectivity comes back; no user action needed
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(ok({ status: 'ok' }));
  await jest.advanceTimersByTimeAsync(8000);
  expect(isOnline()).toBe(true);
});
