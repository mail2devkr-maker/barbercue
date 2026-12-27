import { SaChannelsService, testLock, testPhones } from './sa-channels.service';

const KEYS = ['SALES_TEST_PHONES', 'SALES_WA_PROVIDER', 'NODE_ENV'] as const;
const before = KEYS.map((k) => [k, process.env[k]] as const);
const set = (list: string, provider: string, nodeEnv = 'development') => {
  process.env.SALES_TEST_PHONES = list;
  process.env.SALES_WA_PROVIDER = provider;
  process.env.NODE_ENV = nodeEnv;
};
afterEach(() => {
  for (const [k, v] of before)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});

describe('sales agent: test lock', () => {
  it('real WhatsApp outside production reaches nobody without a list', () => {
    set('', 'meta');
    expect(testPhones()).toEqual([]);
    expect(testLock('+919999000001')).toMatch(/Test lock/);
    set('not a number', 'meta');
    expect(testLock('+919999000001')).toMatch(/Test lock/);
  });
  it('only listed phones, however they are written, and at most five', () => {
    set('+91 99990 00001, 919999000002', 'meta');
    expect(testLock('919999000001')).toBeNull();
    expect(testLock('+919999000002')).toBeNull();
    expect(testLock('+919999000003')).toMatch(/Test lock/);
    expect(testLock(null)).toMatch(/Test lock/);
    set([1, 2, 3, 4, 5, 6].map((n) => `91999900000${n}`).join(','), 'meta');
    expect(testLock('919999000006')).toMatch(/Test lock/);
  });
  it('a list also locks production; without one production is unchanged', () => {
    set('919999000001', 'meta', 'production');
    expect(testLock('+919999000002')).toMatch(/Test lock/);
    set('', 'meta', 'production');
    expect(testLock('+919999000002')).toBeNull();
  });
  it('stops at the last step, before any request is made', async () => {
    set('919999000001', 'fake');
    const channels = new SaChannelsService();
    jest.spyOn(channels, 'health').mockReturnValue(
      (['WHATSAPP', 'EMAIL'] as const).map((channel) => ({
        channel,
        configured: true,
        missing: [],
        note: '',
      })),
    );
    const send = jest.spyOn(channels.wa!, 'send').mockResolvedValue('id-1');
    channels.http = jest.fn();
    const to = {
      phone: '+919999000002',
      email: 'a@example.test',
      instagram: null,
    };
    const m = { leadId: 'x', to, text: 'Hi', payload: null, template: null };
    await expect(channels.send('WHATSAPP', m)).rejects.toThrow(/Test lock/);
    await expect(channels.send('EMAIL', m)).rejects.toThrow(/Test lock/);
    expect(send).not.toHaveBeenCalled();
    expect(channels.http).not.toHaveBeenCalled();
    await channels.send('WHATSAPP', {
      ...m,
      to: { ...to, phone: '+919999000001' },
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
