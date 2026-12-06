import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import MyBookingsScreen from '../MyBookingsScreen';
import { apiFetch } from '../../lib/api';

jest.mock('../../lib/api', () => ({
  apiFetch: jest.fn(),
  ApiError: class ApiError extends Error {},
}));
jest.mock('../../lib/language-context', () => ({
  useLanguage: () => ({ language: 'EN', t: new Proxy({}, { get: (_target, key) => String(key) }) }),
}));
jest.mock('../../lib/use-rebook', () => ({ useRebook: () => ({ rebook: jest.fn(), rebookingId: null, rebookError: null }) }));
jest.mock('../../lib/booking-actions', () => ({ openDirections: jest.fn() }));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => require('react').useEffect(callback, [callback]),
}));
jest.mock('../../components/ui', () => {
  const { Text, View } = require('react-native');
  const { createElement } = require('react');
  return {
    Screen: ({ children }: { children: React.ReactNode }) => createElement(View, null, children),
    SectionHeader: ({ title }: { title: string }) => createElement(Text, null, title),
    Skeleton: () => createElement(View, null),
    EmptyState: ({ title }: { title: string }) => createElement(Text, null, title),
    InlineError: ({ message }: { message: string }) => createElement(Text, null, message),
    Button: ({ title }: { title: string }) => createElement(Text, null, title),
  };
});

const fetchMock = apiFetch as jest.Mock;

describe('MyBookingsScreen Live Queue history (owner report 14 Nov)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation((path: string) =>
      path.startsWith('queue-entries/mine/history')
        ? Promise.resolve([
            {
              id: 'q1',
              salonId: 's1',
              salonName: 'Demo Studio',
              salonSlug: 'demo',
              citySlug: 'noida',
              countryCode: 'IN',
              salonTimezone: 'Asia/Kolkata',
              tokenNumber: 12,
              status: 'COMPLETED',
              serviceName: 'Haircut',
              joinedAt: '2026-11-13T10:00:00.000Z',
              serviceCompletedAt: '2026-11-13T10:40:00.000Z',
            },
          ])
        : Promise.resolve({ items: [], nextCursor: null }),
    );
  });

  it("shows the customer's own Live Queue visits under a Live Queue tab", async () => {
    await render(<MyBookingsScreen navigation={{ navigate: jest.fn() } as never} route={{} as never} />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('history-tab-queue'));
    });
    await waitFor(() => expect(screen.getByText('Token #12')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('queue-entries/mine/history?limit=50');
    expect(screen.getByText('Demo Studio')).toBeTruthy();
    expect(screen.getByText('Haircut')).toBeTruthy();
    expect(screen.getByText('Completed')).toBeTruthy();
  });
});

describe('MyBookingsScreen booking card (owner design, 6 Dec)', () => {
  const slot = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
  const booking = {
    id: 'b1', salonId: 's1', customerId: 'c1', serviceId: 'sv1', slotStart: slot, slotEnd: slot,
    status: 'CONFIRMED', source: 'APP', preferredStaffId: null, preferredStaffName: 'Ramesh',
    serviceName: 'Beard + Haircut', servicePrice: 150, currency: 'INR', salonName: 'Handsome Center',
    salonCoverPhotoUrl: 'https://cdn.example/cover.jpg', shopPhone: '+919999999999',
    salonSlug: 'handsome', citySlug: 'noida', salonCountryCode: 'IN', salonAddress: 'Sector 62',
    salonLat: null, salonLng: null, salonTimezone: 'Asia/Kolkata', checkInDueBy: null,
    selectedStyleName: null, cancellationChargeAmount: null,
  };

  it('shows the shop cover photo and call / directions / new booking / cancel / reschedule', async () => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve({ items: [booking], nextCursor: null }));
    const navigate = jest.fn();
    await render(<MyBookingsScreen navigation={{ navigate } as never} route={{} as never} />);
    await waitFor(() => expect(screen.getByText('Beard + Haircut')).toBeTruthy());
    expect(screen.UNSAFE_root.findAll((n) => n.props?.source?.uri === 'https://cdn.example/cover.jpg').length).toBeGreaterThan(0);
    for (const label of ['getDirections', 'Call Shop', 'New Booking', 'Cancel Booking', 'rescheduleAction']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    fireEvent.press(screen.getByLabelText('Cancel Booking'));
    expect(navigate).toHaveBeenCalledWith('BookingDetail', { bookingId: 'b1', action: 'cancel' });
    fireEvent.press(screen.getByLabelText('rescheduleAction'));
    expect(navigate).toHaveBeenCalledWith('BookingDetail', { bookingId: 'b1', action: 'reschedule' });
  });
});
