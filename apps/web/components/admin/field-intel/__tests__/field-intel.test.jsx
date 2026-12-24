import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { FIELD_DEFAULT_SETTINGS, Role } from '@barbercue/shared';
import { canOpenAdminPath } from '../../../../lib/admin-route-access';
import { fieldTrackingEnabled } from '../../../../lib/dashboard-flags';
import { apiFetch } from '../../../../lib/api';
import { presetRange, useField } from '../field-api';
import { LiveTab, PerformanceTab, ReviewTab, SettingsTab } from '../tabs';

jest.mock('../../../../lib/api', () => ({ apiFetch: jest.fn(), apiFetchBlob: jest.fn(), getAccessToken: () => 't', ApiError: class ApiError extends Error {} }));
const mockSocket = { connected: false, active: false, on: jest.fn(), off: jest.fn(), emit: jest.fn(), connect: jest.fn() };
jest.mock('../../../../lib/realtime', () => ({ getRealtimeSocket: () => mockSocket }));
jest.mock('next/navigation', () => ({ usePathname: () => '/x', useRouter: () => ({ replace: jest.fn() }), useSearchParams: () => new URLSearchParams('tab=routes') }));
jest.mock('../FieldMap', () => ({ FieldMap: ({ marks }) => <div data-marks={marks.length} /> }));

const { ApiError } = jest.requireMock('../../../../lib/api');
const textOf = (n) => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''));
const open = [];
const render = async (el) => {
  let tree;
  await act(async () => { tree = TestRenderer.create(el); });
  open.push(tree);
  return tree;
};
const button = (tree, name) => tree.root.findAll((n) => n.type === 'button' && textOf(n) === name)[0];
const alerts = (tree) => tree.root.findAll((n) => n.type === 'div' && n.props.role === 'alert').map(textOf);
const skeletons = (tree) => tree.root.findAll((n) => n.type === 'div' && n.props['aria-label'] === 'Loading').length;
const filters = { from: '2026-12-23', to: '2026-12-23', employeeId: '', city: '', territory: '' };
const employee = { id: 'e1', name: 'Asha Rao', code: 'FQ-1', territory: 'North' };

beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.window = { setTimeout, clearTimeout, setInterval, clearInterval };
  global.document = { visibilityState: 'visible' };
});
afterAll(() => { delete global.window; delete global.document; });
beforeEach(() => apiFetch.mockReset());
afterEach(() => act(async () => open.splice(0).forEach((t) => t.unmount())));

describe('who can see it', () => {
  it('is hidden unless the flag is exactly "true"', () => {
    expect([undefined, 'false', '1', 'TRUE', 'true'].map((v) => fieldTrackingEnabled(v))).toEqual([false, false, false, false, true]);
    const nav = (value) => {
      if (value) process.env.NEXT_PUBLIC_FIELD_TRACKING_ENABLED = value;
      let items;
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- re-reads the build-time flag
      jest.isolateModules(() => { items = require('../../shell/admin-nav').ADMIN_NAV_ITEMS; });
      delete process.env.NEXT_PUBLIC_FIELD_TRACKING_ENABLED;
      return items.map((i) => i.id);
    };
    const off = nav();
    expect(off).not.toContain('field-intelligence');
    expect(nav('true').filter((id) => id !== 'field-intelligence')).toEqual(off);
    expect(nav('true')).toContain('field-intelligence');
  });
  it.each([[Role.PLATFORM_ADMIN, true], [Role.CO_FOUNDER, true], [Role.SALES_ADMIN, true], [Role.HR_ADMIN, false], [Role.PLATFORM_VIEWER, false], [Role.FIELD_EXECUTIVE, false], [Role.SALON_OWNER, false]])('%s: %s', (role, ok) => {
    expect(canOpenAdminPath([role], '/dashboard/admin/field-intelligence')).toBe(ok);
  });
});

describe('dates are Indian dates', () => {
  it('uses the Indian day shortly after midnight there', () => {
    const now = new Date('2026-12-22T19:00:00Z');
    expect(presetRange('today', now)).toEqual({ from: '2026-12-23', to: '2026-12-23' });
    expect(presetRange('yesterday', now)).toEqual({ from: '2026-12-22', to: '2026-12-22' });
    expect(presetRange('7d', now)).toEqual({ from: '2026-12-17', to: '2026-12-23' });
  });
});

describe('loading and errors', () => {
  const live = { generatedAt: '', alerts: [], employees: [{ employee, status: 'TRACKING_DISABLED', reason: 'Location permission removed', lat: 12.9, lng: 77.5, accuracy: 12, city: 'Bengaluru', lastLocationAt: new Date().toISOString(), lastSeenAt: null, onDutySince: null, distanceMetersToday: 4200, visitsToday: 1, suspectedMock: true }] };
  it('shows one steady error and no loading placeholder when the first request fails', async () => {
    apiFetch.mockRejectedValue(new ApiError('Server is busy.'));
    const tree = await render(<LiveTab filters={filters} revision={0} onRoute={() => {}} />);
    expect(alerts(tree)).toHaveLength(1);
    expect(alerts(tree)[0]).toContain('Server is busy.');
    expect(skeletons(tree)).toBe(0);
  });
  it('keeps the last good data when a refresh fails', async () => {
    apiFetch.mockResolvedValueOnce(live).mockRejectedValue(new ApiError('Server is busy.'));
    const tree = await render(<LiveTab filters={filters} revision={0} onRoute={() => {}} />);
    await act(async () => tree.update(<LiveTab filters={filters} revision={1} onRoute={() => {}} />));
    const text = textOf(tree.root);
    expect(text).toContain('Asha Rao');
    expect(text).toContain('Location permission removed');
    expect(text).toContain('The phone reported a simulated location');
    expect(alerts(tree)[0]).toContain('Showing the last loaded data.');
    expect(skeletons(tree)).toBe(0);
  });
  it('never shows the old answer under new filters', async () => {
    const seen = [];
    function Probe({ path }) { const q = useField(path); React.useEffect(() => { seen.push([path, q.data, q.stale]); }); return null; }
    apiFetch.mockImplementation(async (p) => { if (p === 'b') throw new ApiError('no'); return p; });
    const tree = await render(<Probe path="a" />);
    await act(async () => tree.update(<Probe path="b" />));
    expect(seen).toContainEqual(['a', 'a', false]);
    expect(seen).toContainEqual(['b', 'a', true]);
    expect(seen[seen.length - 1]).toEqual(['b', null, false]);
  });
});

describe('review', () => {
  it('says a flag is not proof, and saves the decision with a note', async () => {
    apiFetch.mockImplementation(async (_p, o) => (o ? { saved: true } : [{ id: 'f1', type: 'IMPOSSIBLE_SPEED', severity: 'HIGH', status: 'OPEN', employee, visitId: null, shopName: null, at: '2026-12-23T06:00:00Z', detail: '412 km/h between two points.', reviewNote: null, reviewedAt: null, reviewedBy: null }]));
    const tree = await render(<ReviewTab filters={filters} />);
    expect(textOf(tree.root)).toContain('not proof');
    await act(async () => tree.root.findByProps({ 'aria-label': 'Note' }).props.onChange({ target: { value: ' GPS glitch ' } }));
    await act(async () => button(tree, 'Looks fine').props.onClick());
    const [path, options] = apiFetch.mock.calls.find(([, o]) => o);
    expect(path).toBe('field-tracking/admin/flags/f1');
    expect(JSON.parse(options.body)).toEqual({ status: 'CLEARED', note: 'GPS glitch' });
  });
});

describe('performance', () => {
  it('shows visits, CRM results and conversion', async () => {
    const row = { trackedMinutes: 480, distanceMeters: 12_300, visits: 7, uniqueSalons: 6, visitMinutes: 95, newLeads: 3, onboarded: 2, activated: 1, openFlags: 0 };
    apiFetch.mockImplementation(async (p) => (p.includes('/overview') ? { from: '', to: '', totals: { ...row, averageVisitMinutes: 14, visitedLeads: 4, visitedLeadsOnboarded: 1, visitConversionPercent: 25 } } : [{ ...row, period: '2026-12-23', employee }]));
    const text = textOf((await render(<PerformanceTab filters={filters} />)).root);
    for (const part of ['12.3 km', '8 h 0 min', '14 min', '25.0%', 'Asha Rao', 'Salons activated']) expect(text).toContain(part);
  });
});

describe('settings', () => {
  const meta = { canConfigure: true, settings: FIELD_DEFAULT_SETTINGS, employees: [{ ...employee, enabled: false, hours: null, noticeAcceptedAt: null }], cities: [], territories: [], ocrEnabled: false };
  it('explains a wrong value instead of sending it', async () => {
    const tree = await render(<SettingsTab meta={{ ...meta, settings: { ...FIELD_DEFAULT_SETTINGS, geofenceMeters: 5 } }} onSaved={() => {}} />);
    await act(async () => button(tree, 'Save rules').props.onClick());
    expect(alerts(tree)[0]).toContain('Allowed distance from the salon');
    expect(apiFetch).not.toHaveBeenCalled();
  });
  it('switches an employee on only when an admin asks', async () => {
    apiFetch.mockResolvedValue({ saved: true });
    const saved = jest.fn();
    const tree = await render(<SettingsTab meta={meta} onSaved={saved} />);
    await act(async () => button(tree, 'Switch on').props.onClick());
    expect(apiFetch.mock.calls[0][0]).toBe('field-tracking/admin/employees/e1');
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ enabled: true, hours: null });
    expect(saved).toHaveBeenCalled();
  });
  it('is read-only for sales managers', async () => {
    const tree = await render(<SettingsTab meta={{ ...meta, canConfigure: false }} onSaved={() => {}} />);
    expect(button(tree, 'Save rules')).toBeUndefined();
    expect(button(tree, 'Switch on')).toBeUndefined();
  });
});

it('reconnects the live updates after the server dropped an expired sign-in', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
  const { FieldIntelligence } = require('../FieldIntelligence');
  apiFetch.mockResolvedValue({ employees: [employee], cities: [], territories: [], settings: {} });
  jest.useFakeTimers();
  Object.assign(window, { setTimeout, clearTimeout, setInterval, clearInterval });
  try {
    await render(<FieldIntelligence />);
    mockSocket.active = true; // Socket.IO is already retrying by itself
    await act(async () => jest.advanceTimersByTime(10_000));
    expect(mockSocket.connect).not.toHaveBeenCalled();
    mockSocket.active = false;
    await act(async () => jest.advanceTimersByTime(10_000));
    expect(mockSocket.connect).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => open.splice(0).forEach((t) => t.unmount()));
    jest.useRealTimers();
    Object.assign(window, { setTimeout, clearTimeout, setInterval, clearInterval });
  }
});
