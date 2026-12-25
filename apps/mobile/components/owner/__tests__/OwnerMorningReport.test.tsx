import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Language, type MorningReportDto } from '@barbercue/shared';
import { OwnerMorningReport } from '../OwnerMorningReport';
import { apiFetch } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn() }));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]) }));
jest.mock('../../ui', () => {
  const { Pressable, Text, View } = require('react-native');
  const { createElement } = require('react');
  return {
    PremiumButton: ({ title, onPress }: { title: string; onPress: () => void }) => createElement(Pressable, { onPress }, createElement(Text, null, title)),
    PremiumCard: ({ children }: { children: React.ReactNode }) => createElement(View, null, children),
  };
});

const fetchMock = apiFetch as jest.Mock;
const report: MorningReportDto = {
  salonId: 's1',
  salonName: 'Studio 360',
  currency: 'INR',
  date: '2026-12-25',
  today: { bookings: 2, firstAt: '2026-12-25T05:00:00.000Z', timezone: 'Asia/Kolkata' },
  yesterday: { customers: 5, earnings: null },
  tasks: [{ task: 'visit_checks', count: 2 }, { task: 'win_back', count: 6 }, { task: 'photos', count: 0 }],
};

it('shows the numbers and hands the tapped task to the dashboard', async () => {
  fetchMock.mockResolvedValueOnce(report);
  const onTask = jest.fn();
  await render(<OwnerMorningReport salonId="s1" language={Language.EN} onTask={onTask} />);
  expect(await screen.findByText(/^2 bookings today, next at 10:30.am\.$/i)).toBeTruthy();
  expect(screen.getByText('Yesterday: 5 customers.')).toBeTruthy();
  expect(screen.queryByText(/past booking/)).toBeNull();
  await fireEvent.press(screen.getByText('Call back 6 old customers'));
  expect(onTask).toHaveBeenCalledWith('win_back');
});

it('stays away when the server cannot answer', async () => {
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  await render(<OwnerMorningReport salonId="s1" language={Language.HI} onTask={jest.fn()} />);
  await act(async () => undefined);
  expect(screen.toJSON()).toBeNull();
});
