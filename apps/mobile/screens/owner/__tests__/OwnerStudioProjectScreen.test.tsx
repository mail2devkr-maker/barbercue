import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { aiStudioSettingsSchema } from '@barbercue/shared';
import OwnerStudioProjectScreen from '../OwnerStudioProjectScreen';
import OwnerStudioScreen from '../OwnerStudioScreen';

jest.mock('@react-navigation/native', () => { const { useEffect } = jest.requireActual('react'); return { useIsFocused: () => true, useFocusEffect: (f: () => void) => useEffect(f, [f]) }; });
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../../lib/salon-context', () => ({ useSalon: () => ({ selectedSalonId: 'shop' }) }));
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: () => 'request-key-1' }));
jest.mock('expo-video', () => { const { View } = jest.requireActual('react-native'); return { useVideoPlayer: (u: string) => ({ u }), VideoView: View }; });
jest.mock('expo-sharing', () => ({}));
jest.mock('expo-image-picker', () => ({ requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })), requestCameraPermissionsAsync: jest.fn(async () => ({ granted: false })), launchImageLibraryAsync: jest.fn(async () => ({ canceled: true })) }));
jest.mock('../../../lib/api', () => { class ApiError extends Error {} return { ApiError, apiFetch: jest.fn(), apiDownloadFile: jest.fn(), apiUploadImage: jest.fn(), getApiBaseUrl: () => 'https://api.test' }; });

const api = (jest.requireMock('../../../lib/api') as { apiFetch: jest.Mock }).apiFetch;
const root = 'dashboard/salons/shop/ai-studio';
const overview = { enabled: true, ready: true, credits: { freeLeft: 3, freeMonthly: 10, bonusLeft: 0, totalLeft: 3 }, templates: [{ id: 'festival', name: 'Festival', nameHi: 'त्योहार', category: 'OFFER', accent: '#FFB300', background: '#5B1267', beforeAfter: false }], tracks: [], services: [], offers: [{ id: 'o', text: '20% off: Hair spa' }], ideas: [{ id: 'i', date: '2027-03-22', title: 'Holi', titleHi: 'होली', templateId: 'festival' }], brand: { salonName: 'Royal', phone: null, address: 'A', bookingUrl: 'u', accentColor: null, tagline: '', instagram: '', logoUrl: null } };
const render1 = (o = {}) => ({ id: 'r1', kind: 'REEL', status: 'SUCCEEDED', progress: 100, videoUrl: 'ai-studio/files/v', coverUrl: 'ai-studio/files/c', downloadUrl: 'ai-studio/files/d', width: 1080, height: 1920, notes: ['SKIPPED_BLURRY'], errorMessage: null, ...o });
const project = (o = {}) => ({ id: 'p1', title: 'Fade', isFavorite: false, plannedFor: null, sharedAt: null, updatedAt: '2026-12-25T10:00:00Z', mediaCount: 1, thumbUrl: null, latestRender: null, caption: null, settings: aiStudioSettingsSchema.parse({}), renders: [], media: [{ id: 'm1', kind: 'PHOTO', role: 'NONE', pinned: false, focus: null, name: 'a', status: 'READY', sizeBytes: 5, receivedBytes: 5, width: 3, height: 4, thumbUrl: 'ai-studio/files/t', notes: [], errorMessage: null }], ...o });
let now: ReturnType<typeof project>;
const nav = { navigate: jest.fn(), setParams: jest.fn(), goBack: jest.fn() };
const sent = (method: string) => api.mock.calls.filter(([, o]) => o?.method === method).map(([p, o]) => [p.replace(`${root}/projects/p1`, ''), o.body ? JSON.parse(o.body) : null]);

beforeEach(() => {
  jest.clearAllMocks();
  now = project();
  api.mockImplementation(async (p: string, o?: { method?: string }) => {
    if (p === root) return overview;
    if (p === `${root}/projects`) return [now];
    if (p.endsWith('/renders')) { const r = render1({ status: 'QUEUED', progress: 0, videoUrl: null, coverUrl: null }); now = project({ renders: [r] }); return r; }
    if (p.endsWith('/captions')) return { caption: 'New look', hashtags: ['#noida'], title: '', coverText: '' };
    return o?.method === 'DELETE' ? undefined : now;
  });
});
const open = async () => { const v = await render(<OwnerStudioProjectScreen route={{ key: 'k', name: 'OwnerStudioProject', params: { projectId: 'p1' } } as never} navigation={nav as never} />); await waitFor(() => v.getByText('Photos & videos')); await waitFor(() => v.getByText(/You have 3/)); return v; };

describe('AI Marketing Studio project', () => {
  it('makes a video only after the consent box, with the latest choices saved first', async () => {
    const v = await open();
    await fireEvent.press(v.getByText('✨ Create with AI'));
    expect(sent('POST')).toEqual([]);
    await fireEvent.press(v.getByText('Luxury'));
    await fireEvent.press(v.getByLabelText(/agreed to be in my salon/));
    await fireEvent.press(v.getByText('✨ Create with AI'));
    await waitFor(() => v.getByText('Waiting for its turn…'));
    expect(sent('PATCH')[0][1].settings.style).toBe('LUXURY');
    expect(sent('POST')).toEqual([['/renders', { requestKey: 'request-key-1', consent: true }]]);
    expect(api.mock.calls.findIndex(([, o]) => o?.method === 'PATCH')).toBeLessThan(api.mock.calls.findIndex(([, o]) => o?.method === 'POST'));
    await v.unmount();
  });

  it('shows the finished video with its notes, and never offers automatic posting', async () => {
    now = project({ renders: [render1()] });
    const v = await open();
    v.getByText('Your video is ready');
    v.getByText(/Blurry photos or clips were left out/);
    v.getByText(/FastQue never posts for you/);
    await v.unmount();
  });

  it('writes a caption that is kept, and marks a photo as before', async () => {
    const v = await open();
    await fireEvent.press(v.getByText('Write a caption'));
    await waitFor(() => v.getByDisplayValue('New look\n\n#noida'));
    expect(sent('PATCH')).toContainEqual(['', { caption: 'New look\n\n#noida' }]);
    await fireEvent.press(v.getByRole('button', { name: 'Photo 1' }));
    await fireEvent.press(v.getAllByText('Before').at(-1)!);
    expect(sent('PATCH')).toContainEqual(['/media/m1', { role: 'BEFORE' }]);
    await v.unmount();
  });
});

describe('AI Marketing Studio home', () => {
  it('starts from a template or an idea, and leaves nothing behind when choosing is cancelled', async () => {
    const v = await render(<OwnerStudioScreen route={{ key: 'k', name: 'OwnerStudio' } as never} navigation={nav as never} />);
    await waitFor(() => v.getByText('Ready-Made Templates'));
    await fireEvent.press(v.getByLabelText('Upload Photos & Videos'));
    expect(nav.navigate).not.toHaveBeenCalled();
    await fireEvent.press(v.getByLabelText('Take Photos'));
    v.getByText('Allow camera access in your phone settings to continue.');
    await fireEvent.press(v.getByLabelText('Festival'));
    expect(nav.navigate).toHaveBeenLastCalledWith('OwnerStudioProject', expect.objectContaining({ settings: { templateId: 'festival' } }));
    await fireEvent.press(v.getByText('Content Calendar'));
    await fireEvent.press(v.getByLabelText('Create for Holi'));
    expect(nav.navigate).toHaveBeenLastCalledWith('OwnerStudioProject', expect.objectContaining({ plannedFor: '2027-03-22' }));
    expect(sent('POST')).toEqual([]);
    await v.unmount();
  });
});
