import { Platform } from 'react-native';
import { countPhone } from '../count-phone';

const mockSaved = new Map<string, string>();
jest.mock('../api', () => ({ getApiBaseUrl: () => 'https://api.test/api/v1' }));
jest.mock('../secure-storage', () => ({
  getItem: async (k: string) => mockSaved.get(k) ?? null,
  setItem: async (k: string, v: string) => void mockSaved.set(k, v),
}));
const send = jest.fn();
const world = globalThis as unknown as { __DEV__: boolean; fetch: unknown };
const before = world.fetch;

describe('counting phones with the app', () => {
  beforeEach(() => {
    mockSaved.clear();
    send.mockReset().mockResolvedValue({ ok: true });
    world.fetch = send;
    world.__DEV__ = false;
  });
  afterAll(() => {
    world.__DEV__ = true;
    world.fetch = before;
  });

  it('tells the server once, and only the kind of phone, without the sign-in', async () => {
    await countPhone();
    await countPhone();
    expect(send.mock.calls).toEqual([
      [
        'https://api.test/api/v1/site-metrics/app-phones',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ platform: Platform.OS }) },
      ],
    ]);
  });

  it('tries again at the next start when it did not get through', async () => {
    send.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: false });
    await expect(countPhone()).resolves.toBeUndefined();
    await countPhone();
    await countPhone();
    await countPhone();
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('does not count while the app is being developed', async () => {
    world.__DEV__ = true;
    await countPhone();
    expect(send).not.toHaveBeenCalled();
  });
});
