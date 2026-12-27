/// <reference types="jest" />
import { act } from 'react';
import { AppState, Linking } from 'react-native';
import TestRenderer from 'react-test-renderer';
import TipScreen from '../TipScreen';
import { apiFetch } from '../../../lib/api';
import { offerTip, onTipOffer, openTipNotice, tipsOn } from '../../../lib/tips';
import { openCustomerScreen } from '../../../lib/open-customer-screen';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), apiDownloadFile: jest.fn(), ApiError: class ApiError extends Error { status = 0; code = ''; } }));
jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: 'EN' }) }));
jest.mock('../../../lib/open-customer-screen', () => ({ openCustomerScreen: jest.fn() }));
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: () => 'key-12345678' }));
jest.mock('expo-sharing', () => ({}));
jest.mock('../../../components/ui', () => {
  const { createElement: el } = require('react');
  const { View, Text } = require('react-native');
  return { Screen: ({ children }: any) => el(View, null, children), EmptyState: ({ title }: any) => el(Text, null, title) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const api = apiFetch as jest.Mock;
const visit = { salonId: 's', salonName: 'Test Salon', completedAt: '2026-12-01T10:00:00Z', invoiceNumber: null, people: [{ staffId: 's-1', name: 'Ravi', photoUrl: null, services: ['Haircut'], servicePaise: 30000, canReceive: true, methods: ['PROVIDER'], alreadyTippedPaise: 0 }], unassignedServices: [], suggestedPaise: [2000, 5000], minPaise: 100, maxPaise: 500000, bill: null, history: [], unavailableReason: null, signedIn: true, testMode: true };
const order = { id: 'o-1', reference: 'TIP-1', status: 'INITIATED', method: 'PROVIDER', totalPaise: 5000, billPaise: 0, upiUri: null, allocations: [{ id: 'a', staffId: 's-1', staffName: 'Ravi', services: [], amountPaise: 5000 }] };
const text = (n: any): string => (n == null ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(text).join(' ') : text(n.children));
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const pressable = (r: any, label: string) => r.root.findAll((n: any) => typeof n.props.onPress === 'function' && typeof n.props.label === 'string' && n.props.label.includes(label))[0];
const press = async (r: any, label: string) => { await act(async () => pressable(r, label).props.onPress()); await flush(); };

describe('app switch', () => {
  afterEach(() => { delete process.env.EXPO_PUBLIC_TIPS_ENABLED; });
  it('off: the server is never asked, notices do nothing and no QR is offered', async () => {
    const seen = jest.fn();
    const stop = onTipOffer(seen);
    offerTip('s', 'q');
    openTipNotice({ type: 'tip.paid', deepLink: 'account/tips' } as never);
    expect(await tipsOn()).toBe(false);
    expect(api).not.toHaveBeenCalled();
    expect(seen).not.toHaveBeenCalled();
    expect(openCustomerScreen).not.toHaveBeenCalled();
    stop();
  });
  it('on: a reminder opens the tip of that visit only', () => {
    process.env.EXPO_PUBLIC_TIPS_ENABLED = 'true';
    openTipNotice({ type: 'tip.reminder', deepLink: 'account/tips/new?bookingId=11111111-2222-3333-4444-555555555555' } as never);
    expect(openCustomerScreen).toHaveBeenLastCalledWith('Tip', { bookingId: '11111111-2222-3333-4444-555555555555' });
    openTipNotice({ type: 'tip.paid', deepLink: 'account/tips' } as never);
    expect(openCustomerScreen).toHaveBeenLastCalledWith('TipsGiven');
  });
});

it('sends amounts only, opens the web payment page, and says paid only after the server does', async () => {
  let status = 'INITIATED';
  let resume: (s: string) => void = () => undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (s: string) => void) => { resume = fn; return { remove: () => undefined }; }) as never);
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  api.mockImplementation(async (path: string, o?: { method?: string; body?: string }) => {
    if (path.startsWith('tips/me/visit')) return visit;
    if (path === 'tips/me/orders') {
      expect(JSON.parse(o!.body!).tip).toMatchObject({ allocations: [{ staffId: 's-1', amountPaise: 5000 }], method: 'PROVIDER' });
      expect(o!.body).not.toMatch(/vpa|account/i);
      return { order, checkout: {}, accessKey: null };
    }
    if (path === 'tips/me/orders/o-1/web-pay') return { url: 'https://example.test/tip#pay:o-1:k' };
    if (path === 'tips/me/orders/o-1') return { ...order, status };
    throw new Error(path);
  });
  let r!: any;
  await act(async () => { r = TestRenderer.create(<TipScreen route={{ key: 'k', name: 'Tip', params: { bookingId: 'b-1' } }} navigation={{ navigate: jest.fn(), goBack: jest.fn() } as never} />); });
  await flush();
  expect(pressable(r, 'Send tip')).toBeUndefined();
  await press(r, '₹50');
  await press(r, 'Send tip');
  expect(open).toHaveBeenCalledWith('https://example.test/tip#pay:o-1:k');
  expect(text(r.toJSON())).not.toContain('Your tip is paid.');
  status = 'CONFIRMED';
  await act(async () => resume('active'));
  await flush();
  expect(text(r.toJSON())).toContain('Your tip is paid.');
});
