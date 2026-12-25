import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import InShopAppointmentPanel from '../InShopAppointmentPanel';
import { apiFetch } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: () => 'synthetic-idempotency-key' }));
jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: 'EN' }) }));
jest.mock('../../../components/ui', () => {
  const { Pressable, Text, View } = require('react-native');
  const { createElement } = require('react');
  return {
    Button: ({ title, onPress, loading, disabled }: { title: string; onPress: () => void; loading?: boolean; disabled?: boolean }) => createElement(Pressable, { accessibilityRole: 'button', accessibilityLabel: title, onPress, disabled: disabled || loading }, createElement(Text, null, title)),
    Card: ({ children }: { children: React.ReactNode }) => createElement(View, null, children),
    InlineError: ({ message }: { message: string }) => createElement(Text, { accessibilityRole: 'alert' }, message),
    Screen: ({ children }: { children: React.ReactNode }) => createElement(View, null, children),
    SectionHeader: ({ title, subtitle }: { title: string; subtitle?: string }) => createElement(View, null, createElement(Text, null, title), createElement(Text, null, subtitle)),
  };
});

const fetchMock = apiFetch as jest.Mock;
const serviceId = '00000000-0000-4000-8000-000000000001';
const slotStart = '2026-11-10T09:00:00.000Z';
const created = { id: 'booking-synthetic-1', salonId: 'salon-1', slotStart, slotEnd: '2026-11-10T09:30:00.000Z', status: 'CONFIRMED', guestName: 'Synthetic Guest', guestPhone: '9876543210', serviceNames: ['Haircut'], staffName: null, note: null, createdAt: '2026-11-03T12:00:00.000Z' };

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockImplementation((path: string, options?: { method?: string }) => {
    if (path.endsWith('/services')) return Promise.resolve([{ id: serviceId, name: 'Haircut', description: null, durationMinutes: 30, price: 250, category: 'Hair', isActive: true, currency: 'INR' }]);
    if (path.endsWith('/timezone')) return Promise.resolve({ id: 'salon-1', timezone: 'Asia/Kolkata', countryCode: 'IN', timezoneAutoDetected: true, timezoneManuallyOverridden: false });
    if (path.includes('/booking/staff?')) return Promise.resolve([]);
    if (path.includes('/booking/availability?')) return Promise.resolve([{ slotStart, slotEnd: '2026-11-10T09:30:00.000Z', available: true, state: 'AVAILABLE' }]);
    if (path.endsWith('/bookings/in-shop') && options?.method === 'POST') return Promise.resolve(created);
    return Promise.resolve({});
  });
});

describe('InShopAppointmentPanel', () => {
  it('uses shop availability, requires phone consent, and sends an idempotent salon-scoped booking', async () => {
    const onBack = jest.fn();
    const onCreated = jest.fn();
    await render(<InShopAppointmentPanel salonId="salon-1" onBack={onBack} onCreated={onCreated} />);

    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Service Haircut' })).toBeTruthy());
    await act(async () => { fireEvent.press(screen.getByRole('checkbox', { name: 'Service Haircut' })); });
    await waitFor(() => expect(screen.getByRole('radio', { name: '2:30 PM' })).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Customer name'), 'Synthetic Guest');
      fireEvent.changeText(screen.getByLabelText('Mobile number (optional)'), '9876543210');
    });
    await act(async () => { fireEvent.press(screen.getByRole('radio', { name: '2:30 PM' })); });

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Create appointment' })); });
    expect(screen.getByRole('alert').props.children).toContain('agreed');
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/bookings/in-shop'), expect.objectContaining({ method: 'POST' }));

    await act(async () => { fireEvent.press(screen.getByRole('checkbox', { name: 'Customer contact consent' })); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Create appointment' })); });

    expect(fetchMock).toHaveBeenCalledWith('dashboard/salons/salon-1/bookings/in-shop', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'synthetic-idempotency-key' },
      body: JSON.stringify({ guestName: 'Synthetic Guest', guestPhone: '+919876543210', contactConsent: true, serviceIds: [serviceId], slotStart }),
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Appointment booked')).toBeTruthy();
  }, 15000);

  it('shows staff names before a service is chosen, and drops someone who cannot do it', async () => {
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((path: string, options?: { method?: string }) => {
      if (path.endsWith('/queue')) return Promise.resolve({ staffRoster: [{ id: 'st-a', displayName: 'Adam', status: 'ACTIVE' }, { id: 'st-b', displayName: 'Bela', status: 'ACTIVE' }] });
      if (path.includes('/booking/staff?')) return Promise.resolve([{ id: 'st-a', displayName: 'Adam' }]);
      if (path.includes('staffId=st-b')) return Promise.reject(new Error('not qualified'));
      return base(path, options);
    });
    await render(<InShopAppointmentPanel salonId="salon-1" onBack={jest.fn()} onCreated={jest.fn()} />);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Bela' })).toBeTruthy());
    await act(async () => { fireEvent.press(screen.getByRole('radio', { name: 'Bela' })); });
    await act(async () => { fireEvent.press(screen.getByRole('checkbox', { name: 'Service Haircut' })); });
    await waitFor(() => expect(screen.getByRole('radio', { name: '2:30 PM' })).toBeTruthy());
    expect(screen.queryByRole('radio', { name: 'Bela' })).toBeNull();
    expect(screen.getByText(/Bela does not do the chosen service/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('finds services by search and keeps a chosen one in view', async () => {
    const base = fetchMock.getMockImplementation()!;
    const service = (id: string, name: string, price: number) => ({ id, name, description: null, durationMinutes: 30, price, category: null, isActive: true, currency: 'INR' });
    fetchMock.mockImplementation((path: string, options?: { method?: string }) => path.endsWith('/services')
      ? Promise.resolve([service(serviceId, 'Haircut', 250), service('00000000-0000-4000-8000-000000000002', 'Pedicure', 450)])
      : base(path, options));
    await render(<InShopAppointmentPanel salonId="salon-1" onBack={jest.fn()} onCreated={jest.fn()} />);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Service Haircut' })).toBeTruthy());
    expect(screen.getByText(/₹450 · 30 min/)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByRole('checkbox', { name: 'Service Haircut' })); });
    await act(async () => { fireEvent.changeText(screen.getByLabelText('Search services'), 'pedi'); });
    expect(screen.getByRole('checkbox', { name: 'Service Haircut', checked: true })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Service Pedicure', checked: false })).toBeTruthy();
    await act(async () => { fireEvent.changeText(screen.getByLabelText('Search services'), 'zzz'); });
    expect(screen.queryByRole('checkbox', { name: 'Service Pedicure' })).toBeNull();
    expect(screen.getByText(/No other service matches/)).toBeTruthy();
  });

  it('offers the next 30 days, blocks closed days, and explains a day without free times', async () => {
    const base = fetchMock.getMockImplementation()!;
    const tomorrow = new Date(Date.now() + 86_400_000 + 5.5 * 3_600_000);
    const weekdayAfter = (n: number) => (tomorrow.getUTCDay() + n) % 7;
    fetchMock.mockImplementation((path: string, options?: { method?: string }) => {
      if (path.endsWith('/operating-hours')) return Promise.resolve([{ dayOfWeek: weekdayAfter(0), openTime: '09:00', closeTime: '20:00', isClosed: true }]);
      if (path.includes('/booking/availability?')) return Promise.resolve([]);
      return base(path, options);
    });
    await render(<InShopAppointmentPanel salonId="salon-1" onBack={jest.fn()} onCreated={jest.fn()} />);
    await waitFor(() => expect(screen.getAllByRole('radio', { name: /, closed$/ }).length).toBeGreaterThan(3));
    expect(screen.getAllByRole('radio', { name: /day, \d+ \w+/ })).toHaveLength(31);
    expect(screen.getByText(/Choose at least one service to see free times/)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByRole('checkbox', { name: 'Service Haircut' })); });
    await screen.findByText(/No staff member is free on this day/);
    fetchMock.mockClear();
    await act(async () => { fireEvent.press(screen.getByText(/^Try /)); });
    const skipped = new Date(tomorrow.getTime() + 86_400_000).toISOString().slice(0, 10);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(`date=${skipped}`));
  });

  it('shows when the chosen person is busy, says so on tap, and never offers that time', async () => {
    const base = fetchMock.getMockImplementation()!;
    const slot = (h: number, extra: object) => ({ slotStart: `2026-11-10T0${h}:00:00.000Z`, slotEnd: `2026-11-10T0${h}:30:00.000Z`, state: 'OCCUPIED', available: false, ...extra });
    fetchMock.mockImplementation((path: string, options?: { method?: string }) => {
      if (path.includes('/booking/staff?')) return Promise.resolve([{ id: 'st-a', displayName: 'Adam' }]);
      if (path.includes('/booking/availability?')) {
        const named = path.includes('staffId=st-a');
        return Promise.resolve([slot(7, { available: true, state: 'AVAILABLE' }), slot(8, named ? { staffBusy: true } : {}), slot(9, {})]);
      }
      return base(path, options);
    });
    await render(<InShopAppointmentPanel salonId="salon-1" onBack={jest.fn()} onCreated={jest.fn()} />);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Service Haircut' })).toBeTruthy());
    await act(async () => { fireEvent.press(screen.getByRole('checkbox', { name: 'Service Haircut' })); });
    expect(await screen.findByRole('radio', { name: '12:30 PM' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('staffAware=true'));
    expect(screen.queryByText('1:30 PM')).toBeNull();

    await act(async () => { fireEvent.press(screen.getByRole('radio', { name: 'Adam' })); });
    const busy = await screen.findByRole('button', { name: '1:30 PM, Adam is busy' });
    expect(screen.queryByText('2:30 PM')).toBeNull();
    await act(async () => { fireEvent.press(busy); });
    expect(screen.getByText('Adam is busy between 1:30 PM and 2:00 PM. Choose another time or staff member.')).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByRole('radio', { name: '12:30 PM' })); });
    expect(screen.queryByText(/Adam is busy between/)).toBeNull();
  });
});
