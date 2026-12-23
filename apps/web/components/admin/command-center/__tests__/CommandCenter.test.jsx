import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { CommandCenter } from '../CommandCenter';
import { SalonPerformance } from '../SalonPerformance';
import { greetingFor, greetingName, quickActionsFor, shortChange, timeAgo, todayLines } from '../dashboard-data';
import { AdminFiltersProvider, useAdminFilters } from '../../shell/admin-filters';
import { csvCell, describeChange, formatKpi, servedCustomersCsv, shopsCsv } from '../format';
import { presetRange } from '../../shop-activity-range';
import { apiFetch } from '../../../../lib/api';

jest.mock('../../../../lib/api', () => ({
  apiFetch: jest.fn(),
  ApiError: class ApiError extends Error {},
}));
let mockRoles = ['PLATFORM_ADMIN'];
jest.mock('../../../../lib/auth-context', () => ({
  useAuth: () => ({ user: { roles: mockRoles } }),
}));
jest.mock('../../../../lib/delegated-access', () => ({ useDelegatedAccess: () => [] }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }) => <a href={href}>{children}</a>,
}));

const NOW = new Date('2026-10-26T20:00:00.000Z'); // 27 Oct 01:30 IST

const k = (current, previous) => ({ current, previous });
function overview(from, to) {
  return {
    from,
    to,
    previousFrom: '2026-08-29',
    previousTo: '2026-09-27',
    timeZone: 'Asia/Kolkata',
    generatedAt: NOW.toISOString(),
    kpis: {
      registeredSalons: k(12, 10),
      newSalons: k(2, 1),
      servingSalons: k(5, 4),
      appointmentsBooked: k(40, 32),
      appointmentsCompleted: k(30, 30),
      walkInsServed: k(20, 10),
      completedVisits: k(50, 40),
      cancelled: k(4, 2),
      noShow: k(1, 0),
      cancellationRatePercent: k(11.4, 6.3),
      noShowRatePercent: k(3.2, null),
      completedServiceValuePaise: k(1750000, 1400000),
      walkInValueEstimatePaise: k(600000, 300000),
      averageVisitValuePaise: k(35000, 35000),
      completedServiceMinutes: k(1500, 1200),
      openSalonsNow: 9,
      platformRevenuePaise: null,
    },
    trend: [
      { date: from, appointmentsCompleted: 2, walkInsServed: 1, serviceValuePaise: 1000 },
      { date: to, appointmentsCompleted: 0, walkInsServed: 3, serviceValuePaise: 2000 },
    ],
    adoption: {
      asOf: '2026-10-27',
      windowDays: 30,
      totalSalons: 12,
      counts: { HIGHLY_ACTIVE: 3, MODERATELY_ACTIVE: 2, LOW_USAGE: 1, AT_RISK: 1, DORMANT: 2, NEVER_ACTIVATED: 2, RECENTLY_ONBOARDED: 1 },
    },
    shops: [
      { id: 'a', publicId: 'BC-1', name: 'Alpha Salon', city: 'Pune', status: 'ACTIVE', registeredAt: NOW.toISOString(), adoption: 'HIGHLY_ACTIVE', completedVisits: 30, appointmentsCompleted: 20, walkInsServed: 10, cancelled: 2, noShow: 1, serviceValuePaise: 1000000 },
      { id: 'b', publicId: 'BC-2', name: '=HYPERLINK("x")', city: 'Delhi', status: 'ACTIVE', registeredAt: NOW.toISOString(), adoption: 'AT_RISK', completedVisits: 20, appointmentsCompleted: 10, walkInsServed: 10, cancelled: 2, noShow: 0, serviceValuePaise: 750000 },
    ],
    shopsTotal: 2,
    shopsLimit: 100,
    customersServed: { unique: 1234, unidentifiedVisits: 7 },
  };
}

const dashboard = {
  outcomes: { completed: 30, open: 5, cancelled: 4, noShow: 1 },
  completionRatePercent: k(85.7, 80),
  averageWaitMinutes: k(8, 10),
  uniqueCustomers: k(22, 20),
  newCustomers: k(6, 0),
  activatedSalons: k(1, 1),
  cities: [
    { cityId: 'p', city: 'Pune', salons: 8, bookings: 30, completed: 24, completionRatePercent: 88.9 },
    { cityId: 'd', city: 'Delhi', salons: 4, bookings: 10, completed: 6, completionRatePercent: null },
  ],
  topServices: [{ name: 'Haircut', completed: 40, sharePercent: 80 }, { name: 'Facial', completed: 10, sharePercent: 20 }],
  servicesCompleted: 50,
};
const trend = (from, to) => ({
  from, to, granularity: 'day', timeZone: 'Asia/Kolkata', generatedAt: 'g', buckets: [from, to],
  series: [
    { metric: 'appointmentsBooked', label: 'b', unit: 'count', values: [3, 1] },
    { metric: 'completedServiceValuePaise', label: 'v', unit: 'inr', values: [100000, 0] },
  ],
});
const event = (count, lastAt = null) => ({ count, lastAt });
const today = {
  date: '2026-10-27',
  generatedAt: NOW.toISOString(),
  events: {
    completed: event(8, '2026-10-26T19:40:00.000Z'), booked: event(1, '2026-10-26T19:58:00.000Z'),
    cancelled: event(0), noShow: event(0), walkInsServed: event(0), newSalons: event(0),
  },
};

const textOf = (node) => (typeof node === 'string' ? node : (node.children ?? []).map(textOf).join(''));

async function render(Page = CommandCenter) {
  let tree;
  await act(async () => {
    tree = TestRenderer.create(
      <AdminFiltersProvider>
        <Page />
      </AdminFiltersProvider>,
    );
  });
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  return tree;
}

describe('command center formatting', () => {
  it('shows "—" for figures that cannot be measured, never 0', () => {
    expect(formatKpi(null, 'percent')).toBe('—');
    expect(formatKpi(null, 'money')).toBe('—');
  });

  it('writes change out in words, with percentage points for rates', () => {
    expect(describeChange(k(50, 40), 'count')).toEqual({ text: '+10 (+25%)', direction: 'up' });
    expect(describeChange(k(11.4, 6.3), 'percent')).toEqual({ text: '+5.1 pts', direction: 'up' });
    expect(describeChange(k(3, 0), 'count')).toEqual({ text: '+3', direction: 'up' });
    expect(describeChange(k(3.2, null), 'percent')).toEqual({ text: 'No comparison', direction: 'none' });
    expect(describeChange(k(5, 5), 'count')).toEqual({ text: 'No change', direction: 'flat' });
  });

  it('neutralises spreadsheet formulas in CSV exports', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-5')).toBe(`"'-5"`);
    expect(csvCell(-5)).toBe('"-5"');
    const csv = shopsCsv(overview('2026-09-28', '2026-10-27'));
    expect(csv.split('\r\n')).toHaveLength(4);
    expect(csv).toContain('"BC-1","Alpha Salon","Pune","ACTIVE","Highly active","30","20","10","2","1","10000.00"');
  });

  it('exports served customers with masked phones and neutralised salon names', () => {
    const csv = servedCustomersCsv({
      generatedAt: NOW.toISOString(),
      timeZone: 'Asia/Kolkata',
      total: 2,
      limit: 50000,
      unidentifiedVisits: 3,
      customers: [
        { type: 'REGISTERED', maskedPhone: '+******10', firstServedOn: '2026-09-01', lastServedOn: '2026-10-20', completedVisits: 4, appointmentsCompleted: 3, walkInsServed: 1, salonsVisited: 2, lastSalon: 'Alpha Salon' },
        { type: 'GUEST', maskedPhone: null, firstServedOn: '2026-10-02', lastServedOn: '2026-10-02', completedVisits: 1, appointmentsCompleted: 0, walkInsServed: 1, salonsVisited: 1, lastSalon: '=cmd' },
      ],
    });
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('2 customers; 3 visits without a phone or account not included');
    expect(lines[2]).toBe(`"Registered","'+******10","2026-09-01","2026-10-20","4","3","1","2","Alpha Salon"`);
    expect(lines[3]).toBe(`"Guest","","2026-10-02","2026-10-02","1","0","1","1","'=cmd"`);
  });

  it('builds calendar-month quick picks in India time', () => {
    expect(presetRange('thisMonth', NOW)).toEqual({ from: '2026-10-01', to: '2026-10-27' });
    expect(presetRange('lastMonth', NOW)).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(presetRange('lastMonth', new Date('2026-03-10T06:00:00Z'))).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
});

let failDashboard = false;

describe('CommandCenter', () => {
  beforeEach(() => {
    failDashboard = false;
    jest.useFakeTimers({ now: NOW });
    globalThis.window = { setTimeout, clearTimeout, setInterval, clearInterval };
    apiFetch.mockReset();
    apiFetch.mockImplementation((path) => {
      const url = new URL(`http://x/${path}`);
      const range = [url.searchParams.get('from'), url.searchParams.get('to')];
      if (url.pathname.endsWith('/dashboard')) return failDashboard ? Promise.reject(new Error('down')) : Promise.resolve(dashboard);
      if (url.pathname.endsWith('/timeseries')) return Promise.resolve(trend(...range));
      if (url.pathname.endsWith('/today')) return Promise.resolve(today);
      return Promise.resolve(overview(...range));
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    delete globalThis.window;
  });

  it('loads the last 30 IST days from the analytics overview by default', async () => {
    await render();
    const url = new URL(`http://x/${apiFetch.mock.calls[0][0]}`);
    expect(url.pathname).toBe('/admin/analytics/overview');
    expect([url.searchParams.get('from'), url.searchParams.get('to')]).toEqual(['2026-09-28', '2026-10-27']);
  });

  it('renders every KPI with its change, and platform revenue as not tracked rather than zero', async () => {
    const tree = await render();
    const tiles = tree.root.findAll((n) => n.type === 'article');
    const byLabel = Object.fromEntries(tiles.map((t) => [textOf(t.findByType('h3')), t]));

    expect(textOf(byLabel['Completed visits'].findByType('strong'))).toBe('50');
    expect(textOf(byLabel['Completed visits'])).toContain('+10 (+25%)');
    expect(textOf(byLabel['Completed service value'].findByType('strong'))).toBe('₹17,500');
    expect(textOf(byLabel['Completed service value'])).toContain('Includes ₹6,000 estimated walk-in value');
    expect(textOf(byLabel['No-show rate'])).toContain('No comparison');
    expect(textOf(byLabel['Serving salons'])).toContain('9 open for customers right now');
    expect(textOf(byLabel['FastQue platform revenue'].findByType('strong'))).toBe('Not tracked yet');
    expect(textOf(byLabel['Unique customers served (all time)'].findByType('strong'))).toBe('1,234');
    expect(textOf(byLabel['Unique customers served (all time)'])).toContain('plus 7 visits with no phone or account');
  });

  it('shows the read-only viewer the total but no customer download', async () => {
    mockRoles = ['PLATFORM_VIEWER'];
    try {
      const tree = await render();
      expect(tree.root.findAll((n) => n.type === 'button' && textOf(n) === 'Download CSV')).toHaveLength(0);
      expect(JSON.stringify(tree.toJSON())).toContain('1,234');
    } finally {
      mockRoles = ['PLATFORM_ADMIN'];
    }
  });

  it('downloads served customers from their own endpoint', async () => {
    const tree = await render();
    const button = tree.root.find((n) => n.type === 'button' && textOf(n) === 'Download CSV');
    apiFetch.mockResolvedValueOnce({ generatedAt: NOW.toISOString(), timeZone: 'Asia/Kolkata', total: 0, limit: 50000, unidentifiedVisits: 0, customers: [] });
    const click = jest.fn();
    globalThis.document = { createElement: () => ({ click }) };
    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = jest.fn(() => 'blob:x');
    URL.revokeObjectURL = jest.fn();
    try {
      await act(async () => { button.props.onClick(); });
      expect(apiFetch.mock.calls.at(-1)[0]).toBe('admin/analytics/customers-served');
      expect(click).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;
      delete globalThis.document;
    }
  });

  it('shows the adoption split with counts and shares, and leaves salon rows to their own page', async () => {
    const tree = await render();
    const adoption = tree.root.find((n) => n.props.className && String(n.props.className).includes('adoptionList'));
    expect(textOf(adoption)).toContain('Highly active3 · 25%');
    expect(textOf(adoption)).toContain('Never activated2 · 17%');

    expect(textOf(tree.root)).not.toContain('Alpha Salon');
  });

  it('a slow answer for an earlier period never replaces the period on screen', async () => {
    const held = [];
    apiFetch.mockImplementation((path) => {
      const q = new URL(`http://x/${path}`).searchParams;
      return new Promise((resolve) => held.push(() => resolve(overview(q.get('from'), q.get('to')))));
    });
    let filters;
    const Page = () => { filters = useAdminFilters(); return <SalonPerformance />; };
    const tree = await render(Page);
    act(() => filters.setPreset('last7'));
    await act(async () => { jest.advanceTimersByTime(1); });
    expect(held).toHaveLength(2);
    await act(async () => held[1]());
    await act(async () => held[0]());
    expect(textOf(tree.root)).toContain('Alpha Salon');
  });

  it('Salon performance lists one row per active salon and searches them', async () => {
    const tree = await render(SalonPerformance);
    expect(apiFetch.mock.calls).toHaveLength(1);
    expect(textOf(tree.root.findByType('h1'))).toBe('Salon performance');
    const rows = () => tree.root.findByType('tbody').findAllByType('tr');
    expect(rows()).toHaveLength(2);
    expect(rows()[0].findAllByType('td').map(textOf)).toEqual(['Pune', 'Highly active', '30', '20', '10', '2', '1', '₹10,000']);
    act(() => tree.root.findByProps({ id: 'cc-search' }).props.onChange({ target: { value: 'bc-1' } }));
    expect(rows().map((r) => textOf(r.findByType('strong')))).toEqual(['Alpha Salon']);
  });

  const section = (tree, id) => tree.root.find((n) => n.type === 'section' && n.props['aria-labelledby'] === id);

  it('shows the dashboard cards, outcome, cities, services and alerts from live figures', async () => {
    const tree = await render();
    const outcome = textOf(section(tree, 'dash-outcome'));
    expect(outcome).toContain('Completed3075.0%');
    expect(outcome).toContain('Booked (open)512.5%');

    const city = section(tree, 'dash-city');
    const rows = city.findByType('tbody').findAllByType('tr').map(textOf);
    expect(rows).toEqual(['Pune8302488.9%', 'Delhi4106—']);
    expect(textOf(city.findByType('tfoot'))).toBe('Total12403085.7%');

    expect(textOf(section(tree, 'dash-services'))).toContain('Haircut40 (80%)');
    expect(textOf(section(tree, 'dash-growth'))).toContain('New customers6▲ +6 (none before)');

    const alerts = section(tree, 'dash-alerts');
    expect(textOf(alerts)).toContain('4 cancellations (+100%)');
    expect(textOf(alerts)).toContain('2 salons onboarded, not activated');
    expect(alerts.findAllByType('a')[0].props.href).toBe('/dashboard/admin/bookings?status=CANCELLED&from=2026-09-28&to=2026-10-27');
  });

  it('switches the trend from counts to service value', async () => {
    const tree = await render();
    const card = () => section(tree, 'dash-trend');
    expect(textOf(card())).toContain('Booked');
    act(() => card().findAllByType('button').find((b) => textOf(b) === 'Revenue').props.onClick());
    expect(textOf(card())).toContain('₹1,000');
    expect(textOf(card())).toContain('not FastQue revenue');
  });

  it('a failed part says so and leaves the rest of the dashboard working', async () => {
    failDashboard = true;
    const tree = await render();
    expect(textOf(section(tree, 'dash-city'))).toContain('Could not load this part');
    expect(textOf(section(tree, 'dash-today'))).toContain('8 appointments completed');
    expect(textOf(section(tree, 'dash-trend'))).toContain('Booked');
  });
});

describe('dashboard helpers', () => {
  it('says whether a change is welcome, not only its direction', () => {
    expect(shortChange(k(14, 12), 'number', 'down')).toEqual({ text: '+17%', direction: 'up', good: false });
    expect(shortChange(k(8, 10), 'number', 'down')).toEqual({ text: '−20%', direction: 'down', good: true });
    expect(shortChange(k(79.7, 76.9), 'points', 'up').text).toBe('+2.8 pp');
    expect(shortChange(k(null, 3), 'number', 'up').text).toBe('No comparison');
  });

  it('lists today with the latest event first and quiet ones last', () => {
    const lines = todayLines(today);
    expect(lines.slice(0, 2).map((l) => l.text)).toEqual(['1 new booking', '8 appointments completed']);
    expect(timeAgo('2026-10-26T19:40:00.000Z', NOW.getTime())).toBe('20 min ago');
  });

  it('greets by India time and by name when one is known', () => {
    expect(greetingFor(new Date('2026-10-26T13:00:00Z'))).toBe('Good evening'); // 18:30 IST
    expect(greetingFor(new Date('2026-10-26T20:00:00Z'))).toBe('Good morning'); // 01:30 IST
    expect(greetingName({ displayName: 'nitesh khare', email: 'x@y.z' })).toBe('Nitesh');
    expect(greetingName({ email: 'asha.k@y.z' })).toBe('Asha');
    expect(greetingName({ email: null })).toBeNull();
  });

  it('offers only shortcuts the role can use', () => {
    const labels = (roles) => quickActionsFor(roles).map((a) => a.label);
    expect(labels(['PLATFORM_ADMIN'])).toEqual(['Add salon', 'Create offer', 'Export report', 'All bookings']);
    expect(labels(['PLATFORM_VIEWER'])).toEqual(expect.arrayContaining(['Export report', 'All bookings', 'Live queue']));
    expect(labels(['PLATFORM_VIEWER'])).not.toContain('Add salon');
    expect(labels(['PLATFORM_VIEWER'])).not.toContain('Create offer');
  });
});
