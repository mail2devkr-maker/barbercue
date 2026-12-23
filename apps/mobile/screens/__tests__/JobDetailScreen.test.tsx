import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import JobDetailScreen from '../jobs/JobDetailScreen';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), useFocusEffect: jest.fn() }));
jest.mock('../../lib/language-context', () => ({ useLanguage: () => ({ language: 'EN' }) }));
jest.mock('../../lib/api', () => ({
  apiFetch: jest.fn(), apiDownloadFile: jest.fn(), getApiBaseUrl: () => 'https://api.test/api/v1', getAccessToken: () => 't',
  ApiError: class ApiError extends Error { code: string; details = undefined; constructor(m: string, code: string) { super(m); this.code = code; } },
}));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({}), VideoView: () => null }));
jest.mock('expo-sharing', () => ({}));

const api = jest.requireMock('../../lib/api') as { apiFetch: jest.Mock; ApiError: new (m: string, code: string) => Error };
const job = {
  id: 'v1', title: 'Senior hair stylist', profession: 'BARBER', description: 'Busy shop.', employer: { id: 'e1', displayName: 'Noor Salon', badges: [], verified: false },
  city: 'Delhi', locality: null, skills: [], jobType: 'FULL_TIME', experienceMinMonths: 0, openings: 1, payMin: 1800000, payMax: null, payPeriod: 'MONTH', applyBy: '2027-01-22', postedAt: '2026-12-23',
};
const applies = () => api.apiFetch.mock.calls.filter(([p, o]) => p === 'talent/jobs/v1/apply' && o?.method === 'POST').map(([, o]) => JSON.parse(o.body as string));
const open = (navigate = jest.fn()) => render(<JobDetailScreen {...({ route: { params: { id: 'v1' } }, navigation: { navigate } } as unknown as React.ComponentProps<typeof JobDetailScreen>)} />);

describe('JobDetailScreen', () => {
  let me = { hasProfile: true, saved: false, application: null as null | { id: string; stage: string } };
  let ownShop = false;
  beforeEach(() => {
    jest.clearAllMocks();
    me = { hasProfile: true, saved: false, application: null };
    ownShop = false;
    api.apiFetch.mockImplementation(async (path: string, o?: RequestInit) => {
      if (path === 'talent/public/jobs/v1') return job;
      if (path === 'talent/me/jobs/v1') return me;
      if (path === 'talent/jobs/v1/apply') {
        if (ownShop && !JSON.parse(o!.body as string).confirmCurrentEmployer) throw new api.ApiError('This is where you work.', 'TALENT_CURRENT_EMPLOYER');
        return { ...me, application: { id: 'a1', stage: 'APPLIED' } };
      }
      return { summary: { average: null, count: 0 }, items: [] };
    });
  });

  it('applies without sharing the phone number unless the person ticks it', async () => {
    const r = await open();
    await waitFor(() => expect(r.getByText('Apply now')).toBeTruthy());
    await fireEvent.press(r.getByText('Apply now'));
    await waitFor(() => expect(r.getByText(/You have applied/)).toBeTruthy());
    expect(applies()).toEqual([{ note: '', sharePhone: false, confirmCurrentEmployer: false }]);
    expect(r.queryByText('Apply now')).toBeNull();
  });

  it('asks again before applying to the shop the person already works in', async () => {
    ownShop = true;
    const r = await open();
    await waitFor(() => expect(r.getByText('Apply now')).toBeTruthy());
    await fireEvent.press(r.getByText('Apply now'));
    await waitFor(() => expect(r.queryByText('Apply now')).toBeNull());
    expect(r.queryByText(/You have applied/)).toBeNull();
    expect(applies()).toHaveLength(1);
  });

  it('sends a person without a job profile to make one first', async () => {
    me = { hasProfile: false, saved: false, application: null };
    const navigate = jest.fn();
    const r = await open(navigate);
    await waitFor(() => expect(r.getByText('Create my professional profile')).toBeTruthy());
    await fireEvent.press(r.getByText('Create my professional profile'));
    expect(navigate).toHaveBeenCalledWith('JobRegister', { nextJobId: 'v1' });
    expect(applies()).toEqual([]);
  });
});
