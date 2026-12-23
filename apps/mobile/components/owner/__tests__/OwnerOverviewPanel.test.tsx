import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { OwnerOverviewPanel } from '../OwnerOverviewPanel';
import { apiFetch } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('../../ui', () => {
  const { View, Text } = require('react-native');
  const { createElement } = require('react');
  return { Card: View, InlineError: ({ message }: { message: string }) => createElement(Text, null, message) };
});

const comparison = (current: number, previous: number | null) => ({ current, previous: previous ?? 0, changePercent: previous === null ? null : 10 });
const overview = {
  salonId: 's1', salonName: 'Fresh Cuts', currency: 'INR', timezone: 'Asia/Kolkata', localDate: '2026-12-23', generatedAt: '2026-12-23T05:00:00Z',
  kpis: { appointmentsToday: 4, customersServedToday: 2, waitingInQueue: 3, inService: 1, availableBarbers: 2, busyBarbers: 1, activeStaff: 3, completedServicesToday: 2, completedLiveQueueToday: 1, completedBookingToday: 1, cancelledToday: 0, recordedRevenueToday: 1500, recordedPaymentsToday: 2 },
  revenue: { currency: 'INR', hasRecordedPayments: true, daily: [{ date: '2026-12-22', amount: 900 }, { date: '2026-12-23', amount: 1500 }], weekly: [], monthly: [], today: comparison(1500, 900), thisWeek: comparison(2400, 2000), thisMonth: comparison(9000, null), estimatedServiceValueToday: 0, unpaidInvoiceCount: 1, unpaidInvoiceTotal: 400 },
  topServices: [{ serviceId: 'sv1', name: 'Haircut', completedCount: 12, averageChargedAmount: 300, recordedRevenue: 3600, estimatedValue: 3600, popularityPercent: 60 }],
  staffPerformance: [{ staffId: 'st1', displayName: 'Amit', status: 'ACTIVE', availabilityState: 'AVAILABLE', completedToday: 2, completedLast30Days: 41, estimatedValueLast30Days: 12300, rating: null }],
  todaysSchedule: [{ id: 'b1', kind: 'BOOKING', slotStart: '2026-12-23T05:30:00Z', slotEnd: '2026-12-23T06:00:00Z', status: 'CONFIRMED', source: 'ONLINE', serviceNames: ['Haircut'], customerLabel: 'Ravi', staffName: 'Amit' }],
  queueSummary: { waiting: 2, called: 1, assigned: 0, inService: 1, completedToday: 2, cancelledToday: 0, expiredToday: 0, noShowToday: 1 },
  cancellationSummary: { windowDays: 30, total: 0, ratePercent: null, byActor: {} },
  branches: [], settings: { autoAssignEnabled: true, showPhoneToCustomers: false, hasPaymentQr: true, hasBillingProfile: true },
};

it('shows the website overview cards from the server numbers, with the website wording', async () => {
  (apiFetch as jest.Mock).mockResolvedValue(overview);
  await render(<OwnerOverviewPanel salonId="s1" language={'EN' as never} />);
  expect(await screen.findByText('Revenue overview')).toBeTruthy();
  expect(screen.getByText('Waiting in Live Queue')).toBeTruthy();
  expect(screen.getByText('Revenue recorded today')).toBeTruthy();
  expect(screen.getByText('Top services')).toBeTruthy();
  expect(screen.getByText('Haircut')).toBeTruthy();
  expect(screen.getByText('Day schedule')).toBeTruthy();
  expect(screen.getByText('Ravi')).toBeTruthy();
  expect(screen.getByText('Staff performance')).toBeTruthy();
  expect(screen.getByText('No cancellations. Nothing was cancelled in this period.')).toBeTruthy();
  expect(screen.getByText('Awaiting payment')).toBeTruthy();
});

it('switches the revenue range and says so honestly when no payment has ever been recorded', async () => {
  (apiFetch as jest.Mock).mockResolvedValue({ ...overview, revenue: { ...overview.revenue, hasRecordedPayments: false } });
  await render(<OwnerOverviewPanel salonId="s1" language={'EN' as never} />);
  expect(await screen.findByText(/No payments have been recorded yet/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Weekly'));
  expect(screen.getByText('Recorded revenue · recent weeks')).toBeTruthy();
});
