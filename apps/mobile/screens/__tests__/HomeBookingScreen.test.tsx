import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import HomeBookingScreen, { groupBag } from '../home-services/HomeBookingScreen';

const mockBag = [{ offeringId: 'o1', serviceCode: 'mens-haircut', name: 'Haircut', quantity: 1, professionalId: 'p1', providerId: 's1', providerName: 'Ravi' }];
let mockKey = 0;
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../lib/language-context', () => ({ useLanguage: () => ({ language: 'EN' }) }));
jest.mock('../../lib/idempotency', () => ({ newIdempotencyKey: () => `key-${++mockKey}` }));
jest.mock('../../lib/secure-storage', () => ({ getItem: async (k: string) => (k === 'fq-home-bag' ? JSON.stringify(mockBag) : null), setItem: async () => undefined }));
jest.mock('../../lib/api', () => ({
  apiFetch: jest.fn(), getApiBaseUrl: () => 'https://api.test/api/v1', getAccessToken: () => 't',
  ApiError: class ApiError extends Error { status: number; code: string; details = undefined; constructor(m: string, status: number, code: string) { super(m); this.status = status; this.code = code; } },
}));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({}), VideoView: () => null }));
jest.mock('expo-sharing', () => ({}));

const api = jest.requireMock('../../lib/api') as { apiFetch: jest.Mock; ApiError: new (m: string, status: number, code: string) => Error };
const at = '2027-01-05T06:30:00.000Z';
const option = {
  professionalId: 'p1', professionalName: 'Ravi', kind: 'INDEPENDENT', providerName: 'Ravi', associatedWith: null, badges: [], reasons: [], rating: null, reviewCount: 0,
  serviceStart: at, serviceEnd: at, durationMinutes: 30, eta: { from: at, to: at, approximate: true }, items: [], upiVpa: null, paymentCollectedBy: 'Ravi', invoiceIssuedBy: 'Ravi',
  price: { lines: [{ label: 'Haircut', amountPaise: 29900 }], totalPaise: 29900 },
};
const bookings = () => api.apiFetch.mock.calls.filter(([p]) => p === 'home/me/bookings').map(([, o]) => ({ key: o.headers['Idempotency-Key'], total: JSON.parse(o.body).expectedTotalPaise }));

describe('HomeBookingScreen', () => {
  let answers: (Error | { code: string })[] = [];
  const replace = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    api.apiFetch.mockImplementation(async (path: string) => {
      if (path === 'home/me/addresses') return [{ id: 'a1', label: 'HOME', house: '12A', locality: 'Sector 18' }];
      if (path === 'home/config') return { flags: { HOME_SCHEDULED_BOOKING_ENABLED: true } };
      if (path === 'home/me/slots') return { slots: [{ startAt: at, available: 1 }] };
      if (path === 'home/me/quote') return { options: [option], unavailable: [], policies: { cancellation: 'c', cancellationHi: 'c', reService: 'r' } };
      if (path === 'home/me/bookings') { const a = answers.shift()!; if (a instanceof Error) throw a; return a; }
      return {};
    });
  });

  const toConfirm = async () => {
    const r = await render(<HomeBookingScreen {...({ route: { params: undefined }, navigation: { replace, navigate: jest.fn() } } as unknown as React.ComponentProps<typeof HomeBookingScreen>)} />);
    await waitFor(() => expect(r.getByText(/HOME: 12A/)).toBeTruthy());
    await fireEvent.press(r.getByText('Show times'));
    await waitFor(() => expect(r.getByText(/^12:00/)).toBeTruthy());
    await fireEvent.press(r.getByText(/^12:00/));
    await waitFor(() => expect(r.getByText('Send booking request')).toBeTruthy());
    return r;
  };

  it('never books before the cancellation policy is accepted', async () => {
    const r = await toConfirm();
    await fireEvent.press(r.getByText('Send booking request'));
    expect(bookings()).toEqual([]);
  });

  it('uses the same key after a lost connection, so one tap more can never book twice', async () => {
    answers = [new api.ApiError('No internet connection.', 0, 'NETWORK'), { code: 'FQH-1' }];
    const r = await toConfirm();
    await fireEvent.press(r.getByText('I have read the cancellation policy'));
    await fireEvent.press(r.getByText('Send booking request'));
    await waitFor(() => expect(r.getByText('No internet connection.')).toBeTruthy());
    await fireEvent.press(r.getByText('Send booking request'));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('HomeTracking', { code: 'FQH-1' }));
    const [a, b] = bookings();
    expect(a.key).toBeTruthy();
    expect(b.key).toBe(a.key);
    expect(a.total).toBe(29900);
  });

  it('groups the bag by who comes, one appointment each', () => {
    const g = groupBag([{ serviceCode: 'a', name: 'A', quantity: 1, professionalId: 'p1', providerName: 'Ravi' }, { serviceCode: 'b', name: 'B', quantity: 1 }, { serviceCode: 'c', name: 'C', quantity: 1, professionalId: 'p1' }]);
    expect(g.map((x) => [x.key, x.title, x.items.length])).toEqual([['p1', 'Ravi', 2], ['any', 'Any eligible professional', 1]]);
  });
});
