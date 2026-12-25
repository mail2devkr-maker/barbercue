import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Language } from '@barbercue/shared';
import { OwnerVisitChecks } from '../OwnerVisitChecks';
import { apiFetch } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: () => 'key' }));
jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return { useFocusEffect: (work: () => void | (() => void)) => useEffect(work, [work]) };
});
const mockHeard: Record<string, (payload: unknown) => void> = {};
jest.mock('../../../lib/realtime', () => ({
  getRealtimeSocket: () => ({ on: (name: string, fn: (payload: unknown) => void) => { mockHeard[name] = fn; }, off: jest.fn() }),
}));
jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: 'EN', t: {} }) }));
jest.mock('../../TopBrandBar', () => ({ useRealInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../ui', () => {
  const { Pressable, Text, View } = require('react-native');
  const { createElement } = require('react');
  const Button = ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) =>
    createElement(Pressable, { accessibilityRole: 'button', accessibilityLabel: title, disabled, onPress }, createElement(Text, null, title));
  const Card = ({ children }: { children: React.ReactNode }) => createElement(View, null, children);
  return { Button, Card, PremiumButton: Button };
});

const fetchMock = apiFetch as jest.Mock;
const row = (id: string, more = {}) => ({
  bookingId: id, salonId: 's1', slotStart: '2026-12-24T05:30:00.000Z', slotEnd: '2026-12-24T06:00:00.000Z', salonTimezone: 'Asia/Kolkata',
  serviceName: `Haircut ${id}`, guestName: null, phoneEnding: '1234', staffName: null, noShowEnabled: false, charge: null, currency: 'INR', ...more,
});
const sent = () => fetchMock.mock.calls.filter((call) => call[1]?.method === 'POST').map((call) => [call[0], JSON.parse(call[1].body)]);
const show = async (rows: unknown[], language: Language = Language.EN, plain = false) => {
  fetchMock.mockResolvedValueOnce(rows);
  await render(<OwnerVisitChecks salonId="s1" language={language} plain={plain} />);
};
beforeEach(() => fetchMock.mockReset());

it('stays away when every appointment is closed', async () => {
  await show([]);
  expect(screen.toJSON()).toBeNull();
});

it('saves "came" with one tap and lets the owner change it', async () => {
  await show([row('a')]);
  fetchMock.mockResolvedValue({});
  await fireEvent.press(screen.getByLabelText('Yes, came'));
  await waitFor(() => screen.getByText('Saved: came'));
  await fireEvent.press(screen.getByLabelText('Change'));
  await waitFor(() => screen.getByText('Saved: did not come'));
  expect(sent()).toEqual([['dashboard/bookings/a/visit', { came: true }], ['dashboard/bookings/a/visit', { came: false }]]);
});

it('asks once more before a charge is made', async () => {
  await show([row('a', { noShowEnabled: true, charge: 50 })]);
  await fireEvent.press(screen.getByLabelText('Did not come'));
  expect(sent()).toEqual([]);
  screen.getByText('This counts as a no-show. Charge under your shop rules: ₹50');
  fetchMock.mockResolvedValue({});
  await fireEvent.press(screen.getByLabelText('Confirm: did not come'));
  await waitFor(() => expect(sent()).toEqual([['dashboard/bookings/a/visit', { came: false }]]));
});

it('keeps the question when saving fails, and drops a visit someone else answered', async () => {
  await show([row('a'), row('b')]);
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  await fireEvent.press(screen.getAllByLabelText('Yes, came')[0]);
  await waitFor(() => screen.getByText('Could not save your answer. Please try again.'));
  expect(screen.queryByText('Haircut b')).toBeNull();
  await act(async () => mockHeard['booking.corrected']({ salonId: 's1', bookingId: 'a' }));
  expect(screen.queryByText('Haircut a')).toBeNull();
  screen.getByText('Haircut b');
});

it('asks about one visit at a time on the dashboard', async () => {
  await show(['a', 'b', 'c'].map((id) => row(id)));
  expect(screen.getAllByLabelText('Yes, came')).toHaveLength(1);
  fetchMock.mockResolvedValue({});
  await fireEvent.press(screen.getByLabelText('Yes, came'));
  await waitFor(() => screen.getByText('Haircut b'));
  screen.getByText('Saved: came');
  await fireEvent.press(screen.getByLabelText('Show all (3)'));
  screen.getByText('Haircut c');
});

it('shows three on the Bookings page and opens the rest, in Hindi too', async () => {
  await show(['a', 'b', 'c', 'd'].map((id) => row(id)), Language.HI, true);
  screen.getByText('क्या ये ग्राहक आए थे?');
  expect(screen.getAllByLabelText('हाँ, आए थे')).toHaveLength(3);
  await fireEvent.press(screen.getByLabelText('सब दिखाएँ (4)'));
  expect(screen.getAllByLabelText('हाँ, आए थे')).toHaveLength(4);
});
