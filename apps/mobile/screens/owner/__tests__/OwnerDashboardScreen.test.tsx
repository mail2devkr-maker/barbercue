import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { CapacitySummaryDto, OwnerInsightsDto, OwnerOverviewDto } from '@barbercue/shared';
import OwnerDashboardScreen from '../OwnerDashboardScreen';

const mockNavigate = jest.fn();
let mockActions: React.ReactNode = null;
let mockSalon: Record<string, unknown> = {};
let mockLanguage = 'EN';
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual('react').useEffect(callback, [callback]),
  useIsFocused: () => true,
  useNavigation: () => jest.requireActual('react').useMemo(() => ({ navigate: mockNavigate }), []),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../../lib/salon-context', () => ({ useSalon: () => ({ workplaces: [mockSalon], loading: false, error: null, selectedSalonId: 'salon-1', selectedSalon: mockSalon, selectSalon: jest.fn(), reload: jest.fn() }) }));
jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: mockLanguage, t: { tabBookings: 'Bookings', liveQueue: 'Live queue', manageShop: 'Manage shop' } }) }));
jest.mock('../../../lib/notifications', () => ({ useUnreadNotificationCount: () => 0 }));
jest.mock('../../../lib/realtime', () => ({ getRealtimeSocket: () => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn() }), joinSalonRoom: () => () => undefined, onReconnect: () => () => undefined }));
jest.mock('../../../lib/idempotency', () => { let n = 0; return { newIdempotencyKey: () => `key-${(n += 1)}` }; });
jest.mock('../../../components/TopBrandBar', () => ({ useRealInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }), useBrandBarActions: (node: React.ReactNode) => { mockActions = node; } }));
jest.mock('../../../lib/api', () => ({
  apiFetch: jest.fn(),
  ApiError: class ApiError extends Error { constructor(_status: number, message: string) { super(message); } },
}));
const { apiFetch, ApiError } = jest.requireMock('../../../lib/api') as { apiFetch: jest.Mock; ApiError: new (status: number, message: string) => Error };

const overview = (over: Partial<OwnerOverviewDto> = {}) => ({
  salonId: 'salon-1', salonName: 'Studio', currency: 'INR', timezone: 'Asia/Kolkata', localDate: '2026-12-24', generatedAt: '2026-12-24T08:00:00Z',
  kpis: { activeStaff: 3, availableBarbers: 1, busyBarbers: 2, recordedRevenueToday: 710, recordedPaymentsToday: 3 },
  revenue: { hasRecordedPayments: true, today: { current: 710, previous: 0, changePercent: null }, unpaidInvoiceCount: 0, unpaidInvoiceTotal: 0, estimatedServiceValueToday: 0 },
  topServices: [], staffPerformance: [], todaysSchedule: [], branches: [],
  queueSummary: { waiting: 2, called: 1, assigned: 1, inService: 2, completedToday: 4, cancelledToday: 0, expiredToday: 0, noShowToday: 0 },
  dailyRevenueTarget: 2000, lowStockCount: 0, nextAppointment: null, withinOpeningHours: true,
  bookingsToday: { total: 4, upcoming: 2, completed: 1, cancelled: 1, noShow: 0, inProgress: 0 },
  ...over,
}) as unknown as OwnerOverviewDto;
const capacity: CapacitySummaryDto = {
  chairs: { active: 4, busy: 2, available: 2, maintenance: 0, inactive: 0 }, staff: { active: 3, busy: 2, available: 1, offDuty: 0 },
  currentServices: 2, waitingCustomers: 3, queueSize: 6, averageEstimatedWaitMinutes: 29, todaysBookings: 4, upcomingBookings: 2,
};
const change = (value: number, previous: number, changePercent: number | null) => ({ current: value, previous, changePercent });
const insights = {
  salonId: 'salon-1', currency: 'INR', timeZone: 'Asia/Kolkata', from: '2026-12-18', to: '2026-12-24', generatedAt: '2026-12-24T08:00:00Z',
  previousFrom: '2026-12-11', previousTo: '2026-12-17', previousCutAtSameTime: true, unit: 'day',
  series: [{ key: '2026-12-23', recordedRevenue: 400, customersServed: 2, cancelled: 0, noShow: 0 }, { key: '2026-12-24', recordedRevenue: 600, customersServed: 3, cancelled: 1, noShow: 0 }],
  revenue: { hasRecordedPayments: true, recorded: change(1000, 800, 25), averageBill: 200, previousAverageBill: 200, averageBillChangePercent: 0, billCount: 5, invoicedAmount: 1000, outstandingCount: 1, outstandingAmount: 150, estimatedServiceValue: 1100 },
  customers: { served: change(5, 4, 25), newCustomers: 1, returningCustomers: 3, returningPercent: 75, guestVisits: 1, acquiredThroughFastQue: 1 },
  services: { completed: change(7, 4, 75), liveQueue: 5, bookings: 2, top: [] },
  staff: [], byHour: [], byWeekday: [],
  cancellations: { cancelled: change(1, 0, null), noShow: change(0, 0, null), cancellationRatePercent: null, noShowRatePercent: null, byActor: {}, liveQueue: { cancelled: 0, expired: 0, noShow: 0 } },
  recommendations: [{ code: 'OUTSTANDING_PAYMENTS', action: 'INVOICES', facts: { count: 1, amount: 150 } }],
} as unknown as OwnerInsightsDto;

let current: OwnerOverviewDto;
let answers: Record<string, () => Promise<unknown>>;
beforeEach(() => {
  jest.clearAllMocks();
  mockLanguage = 'EN';
  mockSalon = { id: 'salon-1', name: 'Studio 360', status: 'ACTIVE', isOwner: true, isClosedForToday: false };
  current = overview();
  answers = {};
  apiFetch.mockImplementation((path: string, options?: RequestInit) => {
    const custom = Object.keys(answers).find((k) => path.includes(k) && (options?.method ?? 'GET') === (k === 'queue/customers' ? 'POST' : 'GET'));
    if (custom) return answers[custom]();
    if (path.endsWith('assistant/access')) return Promise.resolve({ enabled: true });
    if (path.endsWith('/overview')) return Promise.resolve(current);
    if (path.includes('capacity')) return Promise.resolve(capacity);
    if (path.includes('/insights')) return Promise.resolve(insights);
    if (path.endsWith('/photos')) return Promise.resolve([]);
    if (path.endsWith('/revenue-target')) return Promise.resolve(JSON.parse(String(options?.body)));
    if (path.endsWith('/queue')) return Promise.resolve({ staffRoster: [], services: [] });
    return Promise.reject(new Error(`no answer for ${path}`));
  });
});

const calls = (part: string) => apiFetch.mock.calls.filter(([path]) => String(path).includes(part));

it('keeps the five menu buttons and their old destinations', async () => {
  const view = await render(<OwnerDashboardScreen />);
  await view.findByText('₹710');
  for (const [name, target] of [
    ['Bookings', ['OwnerBookingsTab', undefined]],
    ['Live queue', ['OwnerQueueTab']],
    ['Manage shop', ['OwnerShopTab', { screen: 'OwnerShop', params: { section: undefined }, pop: true }]],
    ['Business analytics', ['OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: 'analytics' }, initial: false }]],
    ['Inventory', ['OwnerShopTab', { screen: 'OwnerInventory', initial: false }]],
  ] as const) {
    mockNavigate.mockClear();
    await fireEvent.press(view.getByLabelText(new RegExp(`^${name}$`, 'i')));
    expect(mockNavigate).toHaveBeenCalledWith(...target);
  }
});

it('shows the status but no open or close button', async () => {
  current = overview({ withinOpeningHours: false });
  const view = await render(<OwnerDashboardScreen />);
  expect(await view.findByText('Closed now · outside opening hours')).toBeTruthy();
  expect(view.queryByText(/^(open|close) shop$/i)).toBeNull();
});

it('hides Needs attention when nothing needs it, and links each alert to its page', async () => {
  const quiet = await render(<OwnerDashboardScreen />);
  await quiet.findByText('₹710');
  expect(quiet.queryByText('Low stock')).toBeNull();
  await quiet.unmount();

  current = overview({ lowStockCount: 2, revenue: { ...current.revenue, unpaidInvoiceCount: 1, unpaidInvoiceTotal: 150 } as OwnerOverviewDto['revenue'] });
  const view = await render(<OwnerDashboardScreen />);
  await fireEvent.press(await view.findByLabelText(/^Low stock/));
  expect(mockNavigate).toHaveBeenLastCalledWith('OwnerShopTab', { screen: 'OwnerInventory', params: { lowStock: true }, initial: false });
  await fireEvent.press(view.getByLabelText(/payment due/));
  expect(mockNavigate).toHaveBeenLastCalledWith('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: 'invoices' }, initial: false });
});

it('lists today’s tasks once and opens the page of each', async () => {
  answers['/morning-report'] = () => Promise.resolve({
    salonId: 'salon-1', salonName: 'Studio', currency: 'INR', date: '2026-12-24', today: { bookings: 4, firstAt: null, timezone: 'Asia/Kolkata' }, yesterday: { customers: 5, earnings: 900 },
    tasks: [{ task: 'unpaid', count: 1 }, { task: 'win_back', count: 6 }, { task: 'offer', count: 0 }],
  });
  current = overview({ revenue: { ...current.revenue, unpaidInvoiceCount: 1, unpaidInvoiceTotal: 150 } as OwnerOverviewDto['revenue'] });
  const view = await render(<OwnerDashboardScreen />);
  await fireEvent.press(await view.findByLabelText('Call back 6 old customers'));
  expect(mockNavigate).toHaveBeenLastCalledWith('OwnerShopTab', { screen: 'OwnerCustomers', initial: false });
  await fireEvent.press(view.getByLabelText('Start an offer'));
  expect(mockNavigate).toHaveBeenLastCalledWith('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: 'offers' }, initial: false });
  expect(view.queryByText('Collect 1 unpaid bill')).toBeNull();
  expect(view.getByLabelText(/payment due/)).toBeTruthy();
});

it('shows who is waiting, assigned and in service once each, with chairs and staff apart', async () => {
  const view = await render(<OwnerDashboardScreen />);
  await view.findByLabelText('Waiting: 3');
  expect(view.getByLabelText('Assigned: 1')).toBeTruthy();
  expect(view.getByLabelText('In service: 2')).toBeTruthy();
  expect(view.getAllByLabelText(/^Chairs: 2 of 4 free/).length).toBeGreaterThan(0);
  expect(view.getAllByLabelText(/^Staff: 1 of 3 available · 2 busy/).length).toBeGreaterThan(0);
});

it('saves a new daily target and moves the bar', async () => {
  const view = await render(<OwnerDashboardScreen />);
  await fireEvent.press(await view.findByLabelText('Change the daily target'));
  await fireEvent.changeText(view.getByLabelText('Daily target amount'), '1420');
  await fireEvent.press(view.getByText('Save target'));
  expect(await view.findByText('50%')).toBeTruthy();
  expect(JSON.parse(String(calls('revenue-target')[0][1].body))).toEqual({ dailyRevenueTarget: 1420 });
});

it('sends a walk-in again with the same key after a lost reply', async () => {
  let attempts = 0;
  answers['queue/customers'] = () => ((attempts += 1) === 1 ? Promise.reject(new Error('timeout')) : Promise.resolve({}));
  const view = await render(<OwnerDashboardScreen />);
  await fireEvent.press(await view.findByLabelText(/^Add walk-in$/));
  await fireEvent.changeText(view.getByLabelText('Customer name'), 'Asha');
  await fireEvent.press(view.getByText('Add to Live Queue'));
  await view.findByText('Could not add this customer. Try again.');
  await fireEvent.press(view.getByText('Add to Live Queue'));
  await view.findByText(/Asha is in the Live Queue/);
  const keys = calls('queue/customers').map(([, o]) => o.headers['Idempotency-Key']);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});

it('loads Insights only when opened and shows the real comparison and advice', async () => {
  const view = await render(<OwnerDashboardScreen />);
  await view.findByText('₹710');
  expect(calls('/insights')).toHaveLength(0);
  await fireEvent.press(view.getByText('Insights'));
  await view.findByText('₹1,000');
  expect(view.getByText(/\+25%/)).toBeTruthy();
  expect(view.getByText(/₹150 is still due on 1 invoice\./)).toBeTruthy();
  await fireEvent.press(view.getByText('Full business analytics'));
  expect(mockNavigate).toHaveBeenLastCalledWith('OwnerShopTab', { screen: 'OwnerBusiness', params: { initialPanel: 'analytics' }, initial: false });
});

it('says so when the overview fails, and works in Hindi', async () => {
  mockLanguage = 'HI';
  answers['/overview'] = () => Promise.reject(new ApiError(500, 'Server problem'));
  const view = await render(<OwnerDashboardScreen />);
  expect(await view.findByText('Server problem')).toBeTruthy();
  expect(view.getByText('ओवरव्यू')).toBeTruthy();
  expect(view.getByLabelText('इन्वेंटरी')).toBeTruthy();
});

it('does not ask for money figures where this person only works', async () => {
  mockSalon = { ...mockSalon, isOwner: false };
  const view = await render(<OwnerDashboardScreen />);
  await waitFor(() => expect(calls('capacity').length).toBeGreaterThan(0));
  expect(calls('/overview')).toHaveLength(0);
  await fireEvent.press(view.getByText('Insights'));
  expect(view.getByText('Insights are shown only to the owner of this shop.')).toBeTruthy();
  expect(calls('/insights')).toHaveLength(0);
});

it('puts the assistant and notifications in the header', async () => {
  const view = await render(<OwnerDashboardScreen />);
  await view.findByText('₹710');
  const header = await render(<>{mockActions}</>);
  await fireEvent.press(header.getByTestId('assistant-header-button'));
  expect(mockNavigate).toHaveBeenLastCalledWith('OwnerAccountTab', { screen: 'Assistant', initial: false, params: { salonId: 'salon-1' } });
});

it('shares one tile for cancelled and no-show, with each count and its page one tap away', async () => {
  current = overview({ bookingsToday: { total: 6, upcoming: 1, completed: 1, cancelled: 3, noShow: 1, inProgress: 0 } });
  const view = await render(<OwnerDashboardScreen />);
  await fireEvent.press(await view.findByLabelText('Cancelled / no-show: 4'));
  expect(view.getByLabelText('Cancelled today, 3')).toBeTruthy();
  await fireEvent.press(view.getByLabelText('No-show today, 1'));
  expect(mockNavigate).toHaveBeenCalledWith('OwnerBookingsTab', expect.anything());
});

it('offers the shop’s services and the barbers who do them, and sends the email only with consent', async () => {
  answers['/queue'] = () => Promise.resolve({ services: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Haircut' }], staffRoster: [
    { id: '22222222-2222-4222-8222-222222222222', displayName: 'Adam', status: 'ACTIVE' }, { id: '33333333-3333-4333-8333-333333333333', displayName: 'Bela', status: 'ACTIVE' }] });
  answers['booking/staff'] = () => Promise.resolve([{ id: '22222222-2222-4222-8222-222222222222', displayName: 'Adam' }]);
  const view = await render(<OwnerDashboardScreen />);
  await fireEvent.press(await view.findByLabelText(/^Add walk-in$/));
  await fireEvent.press(await view.findByText('Bela'));
  await fireEvent.press(view.getByText('Haircut'));
  await waitFor(() => expect(view.queryByText('Bela')).toBeNull());
  await fireEvent.press(view.getByText('Adam'));
  await fireEvent.changeText(view.getByLabelText('Customer name'), 'Asha');
  await fireEvent.changeText(view.getByLabelText('Email (optional)'), 'asha@example.com');
  answers['queue/customers'] = () => Promise.resolve({});
  await fireEvent.press(view.getByText('Add to Live Queue'));
  expect(calls('queue/customers')).toHaveLength(0);
  await fireEvent.press(view.getByRole('checkbox'));
  await fireEvent.press(view.getByText('Add to Live Queue'));
  await view.findByText(/Asha is in the Live Queue/);
  expect(JSON.parse(calls('queue/customers')[0][1].body)).toEqual({ name: 'Asha', email: 'asha@example.com', contactConsent: true, serviceId: '11111111-1111-4111-8111-111111111111', preferredStaffId: '22222222-2222-4222-8222-222222222222' });
});

it('says when services and staff did not load, and loads them again', async () => {
  answers['/queue'] = () => Promise.reject(new Error('offline'));
  const view = await render(<OwnerDashboardScreen />);
  await fireEvent.press(await view.findByLabelText(/^Add walk-in$/));
  await view.findByText('Could not load your services.');
  answers['/queue'] = () => Promise.resolve({ services: [{ id: 's', name: 'Facial' }], staffRoster: [] });
  await fireEvent.press(view.getByText(/Load services and staff again/));
  expect(await view.findByText('Facial')).toBeTruthy();
});

it('lists every active shop service with its price, finds one by search, and lets it be changed', async () => {
  const service = (id: string, name: string, price: number, isActive = true) => ({ id, name, price, durationMinutes: 30, isActive, currency: 'INR', category: null, description: null });
  answers['/services'] = () => Promise.resolve([service('a', 'Haircut', 200), service('b', 'Beard trim', 99.5), service('c', 'Old facial', 500, false)]);
  const view = await render(<OwnerDashboardScreen />);
  await fireEvent.press(await view.findByLabelText(/^Add walk-in$/));
  expect(await view.findByLabelText('Haircut, ₹200 · 30 min')).toBeTruthy();
  expect(view.getByLabelText(/^Beard trim, ₹99\.50? · 30 min$/)).toBeTruthy();
  expect(view.queryByText('Old facial')).toBeNull();
  expect(view.getByText(/1 switched-off service is not shown/)).toBeTruthy();
  await fireEvent.changeText(view.getByLabelText('Search services'), 'bea');
  expect(view.queryByText('Haircut')).toBeNull();
  await fireEvent.press(view.getByText('Beard trim'));
  expect(view.queryByLabelText('Search services')).toBeNull();
  await fireEvent.press(view.getByLabelText('Change the service'));
  expect(view.getByLabelText('Search services')).toBeTruthy();
});
