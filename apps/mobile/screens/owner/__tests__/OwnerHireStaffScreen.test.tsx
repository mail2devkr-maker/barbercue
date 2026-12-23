import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import OwnerHireStaffScreen from '../OwnerHireStaffScreen';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../../lib/salon-context', () => ({ useSalon: () => ({ selectedSalonId: 'salon-1' }) }));
jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: 'EN' }) }));
jest.mock('../../../lib/api', () => ({
  apiFetch: jest.fn(), apiDownloadFile: jest.fn(), getApiBaseUrl: () => 'https://api.test/api/v1', getAccessToken: () => 't',
  ApiError: class ApiError extends Error { details = undefined; },
}));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({}), VideoView: () => null }));
jest.mock('expo-sharing', () => ({}));

const api = jest.requireMock('../../../lib/api') as { apiFetch: jest.Mock; ApiError: new (m: string) => Error };
const employer = { id: 'e1', displayName: 'Noor Salon', city: 'Delhi', locality: null, addressLine: '1 Main Road', status: 'APPROVED', badges: [], reviewNote: null };
const writes = () => api.apiFetch.mock.calls.filter(([p, o]) => p.startsWith('talent/employers/e1/vacancies') && o?.method && o.method !== 'GET').map(([p, o]) => `${o.method} ${p}`);

describe('OwnerHireStaffScreen', () => {
  let failPublish = true;
  beforeEach(() => {
    jest.clearAllMocks();
    failPublish = true;
    api.apiFetch.mockImplementation(async (path: string, o?: RequestInit) => {
      if (path === 'talent/employers/salon/salon-1' || path === 'talent/employers/e1') return employer;
      if (path.endsWith('/overview')) return { active: 2, drafts: 1, waitingReview: 0, applications: 5, shortlisted: 1 };
      if (path.endsWith('/action') && failPublish) throw new api.ApiError('Could not publish yet.');
      if (path.endsWith('/vacancies') && o?.method === 'POST') return { id: 'v1' };
      if (path.endsWith('/vacancies/v1') && o?.method === 'PUT') return { id: 'v1' };
      if (path.endsWith('/vacancies')) return [];
      return {};
    });
  });

  it('opens the hiring account of the selected shop', async () => {
    const r = await render(<OwnerHireStaffScreen />);
    await waitFor(() => expect(r.getByText('Noor Salon · Delhi')).toBeTruthy());
    await waitFor(() => expect(r.getByText('5')).toBeTruthy());
    expect(api.apiFetch).toHaveBeenCalledWith('talent/employers/salon/salon-1', expect.objectContaining({ method: 'POST' }));
  });

  it('names missing fields, and a failed publish never creates the job twice', async () => {
    const r = await render(<OwnerHireStaffScreen />);
    await waitFor(() => expect(r.getAllByText('Post a job').length).toBeGreaterThan(0));
    await fireEvent.press(r.getAllByText('Post a job')[0]);
    await fireEvent.press(r.getByText('Publish'));
    await waitFor(() => expect(r.getByText(/^Please complete:/)).toBeTruthy());
    expect(writes()).toEqual([]);
    const type = (label: string | RegExp, v: string) => fireEvent.changeText(r.getByLabelText(label), v);
    await type('Job title', 'Senior hair stylist');
    await fireEvent.press(r.getByLabelText(/^Profession:/));
    await fireEvent.press(r.getAllByRole('button', { name: /stylist/i })[0]);
    await type('Guaranteed pay (₹)', '18000');
    await type('Working hours', '10 AM to 8 PM');
    await type('Working days', 'Tuesday to Sunday');
    await type('About the job', 'Looking for a stylist with good haircut and colour experience.');
    await fireEvent.press(r.getByText('Publish'));
    await waitFor(() => expect(r.getByText('Could not publish yet.')).toBeTruthy());
    failPublish = false;
    await fireEvent.press(r.getByText('Publish'));
    await waitFor(() => expect(writes()).toHaveLength(4));
    expect(writes()).toEqual([
      'POST talent/employers/e1/vacancies', 'POST talent/employers/e1/vacancies/v1/action',
      'PUT talent/employers/e1/vacancies/v1', 'POST talent/employers/e1/vacancies/v1/action',
    ]);
  });
});
