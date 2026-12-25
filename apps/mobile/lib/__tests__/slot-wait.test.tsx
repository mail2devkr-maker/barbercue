/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SlotWait } from '../../time/SlotWait';
import { ApiError, apiFetch } from '../api';

const mockGo = jest.fn();
let mockLanguage = 'EN';
jest.mock('../../time/go', () => ({ useGo: () => mockGo }));
jest.mock('../language-context', () => ({ useLanguage: () => ({ language: mockLanguage }) }));
jest.mock('../current-language', () => ({ getCurrentLanguage: () => mockLanguage }));
jest.mock('../api', () => ({
  apiFetch: jest.fn(),
  ApiError: class extends Error {},
}));
const api = apiFetch as jest.Mock;
const props = { salonId: 's1', date: '2026-12-26', serviceIds: ['a', 'b'], staffId: null, signedIn: true, loginHref: '/login?next=x' };
const mine = { id: 'w1', date: '2026-12-26', serviceIds: ['b', 'a'], staffId: null };
const show = async (over: Partial<Parameters<typeof SlotWait>[0]> = {}) => {
  const view = await render(<SlotWait {...props} {...over} />);
  await act(async () => undefined);
  return view;
};

describe('"Tell me when a time opens" in the app', () => {
  beforeEach(() => { mockLanguage = 'EN'; jest.resetAllMocks(); });

  it('puts the customer on the list for this day, and takes them off again', async () => {
    api.mockResolvedValueOnce([]).mockResolvedValueOnce(mine).mockResolvedValueOnce(undefined);
    await show();
    await fireEvent.press(screen.getByLabelText('Tell me when a time opens'));
    await act(async () => undefined);
    expect(api).toHaveBeenLastCalledWith('slot-waits', { method: 'POST', body: JSON.stringify({ salonId: 's1', date: '2026-12-26', serviceIds: ['a', 'b'] }) });
    expect(screen.getByText('You are on the list')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Leave the list'));
    await act(async () => undefined);
    expect(api).toHaveBeenLastCalledWith('slot-waits/w1', { method: 'DELETE' });
    expect(screen.getByText('No time that suits you?')).toBeTruthy();
  });

  it('a request for another day or barber is not this one', async () => {
    api.mockResolvedValue([mine]);
    const { rerender } = await show();
    expect(screen.getByText('You are on the list')).toBeTruthy();
    await rerender(<SlotWait {...props} staffId="x" />);
    expect(screen.queryByText('You are on the list')).toBeNull();
    await rerender(<SlotWait {...props} date="2026-12-27" />);
    expect(screen.queryByText('You are on the list')).toBeNull();
  });

  it('asks a guest to sign in, and says why something did not work', async () => {
    await show({ signedIn: false });
    expect(api).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Sign in to be told'));
    expect(mockGo).toHaveBeenCalledWith('/login?next=x');
    await screen.unmount();
    api.mockResolvedValueOnce([]).mockRejectedValueOnce(new ApiError(409, { error: { code: 'X', message: 'x' } }));
    await show();
    await fireEvent.press(screen.getByLabelText('Tell me when a time opens'));
    await act(async () => undefined);
    expect(screen.getByText('No time that suits you?')).toBeTruthy();
    expect(screen.getByLabelText('Tell me when a time opens')).toBeEnabled();
  });

  it('speaks Hinglish without Hindi letters', async () => {
    mockLanguage = 'HINGLISH';
    api.mockResolvedValueOnce([]);
    const { toJSON } = await show();
    expect(JSON.stringify(toJSON())).not.toMatch(/[ऀ-ॿ]/);
  });
});
