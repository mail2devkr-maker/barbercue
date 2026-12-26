import React from 'react';
import { act, create } from 'react-test-renderer';
import { LEAD_DEFAULT_SETTINGS, Role } from '@barbercue/shared';
import { canOpenAdminPath } from '../../../lib/admin-route-access';
import { leadIntelLinksEnabled, salonEnquiryEnabled } from '../../../lib/dashboard-flags';
import { LeadIntelligence } from '../lead-intel/LeadIntelligence';
import { SalonEnquiryForm } from '../../discovery/SalonEnquiryForm';

global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('next/link', () => ({ __esModule: true, default: ({ children, href }) => <a href={href}>{children}</a> }));
let mockQuery = '';
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockQuery),
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  usePathname: () => '/dashboard/admin/lead-intelligence',
}));
const mockApi = jest.fn();
jest.mock('../../../lib/api', () => {
  class ApiError extends Error {
    constructor(status, body) {
      super(body.error.message);
      this.status = status;
      this.code = body.error.code;
    }
  }
  return { ApiError, apiFetch: (...a) => mockApi(...a), apiFetchBlob: jest.fn() };
});

const row = { id: 'l1', name: 'Testcut <b>One</b>', category: 'UNISEX_SALON', ownerName: null, ownerStatus: 'GENERAL_CONTACT', phone: '+919800000001', email: null, city: 'Noida', locality: 'Sector 62', lat: 28.6, lng: 77.3, distanceKm: 2.1, score: 14, possibleMax: 80, band: 'LOW', fit: 91, dataConfidence: 70, intentLevel: 'GENERAL', intentCategory: null, sources: ['OVERTURE'], lastSignalAt: null, needs: [], assignedTo: null, status: 'NEW', updatedAt: '2026-12-25T00:00:00Z' };
const all = { view: true, manage: true, configure: true, export: true };
const totals = { discovered: 5, newToday: 5, hot: 0, warm: 0, verified: 0, probable: 0, explicit: 0, inbound: 0, duplicatesRemoved: 0, existingSalons: 0, onboarded: 0, qualified: 0, withPhone: 4 };
let can;
const answer = (path) => {
  const p = path.replace('admin/lead-intelligence/', '');
  if (p === 'me') return { can, paused: false, pausedReason: null, schedulerOn: false, ai: { on: false, note: 'AI labelling is off.' } };
  if (p === 'overview') return { totals, costUsd: 0, costPerQualifiedUsd: null, todo: { duplicates: 0, unlinkedPosts: 0 }, minScore: 70, dailyTargetPerCity: 100, cities: [] };
  if (p.startsWith('leads?')) return { items: [row], total: 1, page: 1, pageSize: 25 };
  if (p === 'settings') return { settings: LEAD_DEFAULT_SETTINGS, paused: false, ai: { on: false, note: 'AI labelling is off.' }, sources: [{ source: 'YOUTUBE', label: 'YouTube', kind: 'SOCIAL', cost: 'FREE_QUOTA', note: 'x', needs: 'LEAD_INTEL_YOUTUBE_API_KEY', connected: false, enabled: false }] };
  if (p === 'leads/bulk') return { done: 1, skipped: 0, problems: [] };
  return [];
};
beforeEach(() => {
  can = all;
  mockQuery = '';
  mockPush.mockClear();
  mockApi.mockReset().mockImplementation((p) => Promise.resolve(answer(p)));
});

describe('Lead Intelligence entry points', () => {
  const nav = (value) => {
    const before = process.env.NEXT_PUBLIC_LEAD_INTEL_ENABLED;
    if (value === undefined) delete process.env.NEXT_PUBLIC_LEAD_INTEL_ENABLED;
    else process.env.NEXT_PUBLIC_LEAD_INTEL_ENABLED = value;
    let m;
    jest.isolateModules(() => {
      // jest.isolateModules needs a synchronous require to re-read the build-time flag.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      m = require('../shell/admin-nav');
    });
    if (before === undefined) delete process.env.NEXT_PUBLIC_LEAD_INTEL_ENABLED;
    else process.env.NEXT_PUBLIC_LEAD_INTEL_ENABLED = before;
    return m.ADMIN_NAV_ITEMS;
  };
  it('are off unless switched on, and leave the sidebar as it was', () => {
    expect([undefined, '1', 'TRUE'].map((v) => leadIntelLinksEnabled(v))).toEqual([false, false, false]);
    expect(salonEnquiryEnabled(undefined)).toBe(false);
    const off = nav(undefined);
    const on = nav('true');
    expect(off.some((i) => i.id.startsWith('lead-intelligence'))).toBe(false);
    expect(on.filter((i) => !i.id.startsWith('lead-intelligence'))).toEqual(off);
    expect(on.find((i) => i.id === 'lead-intelligence')).toMatchObject({ group: 'SALES' });
  });
  it('open only for admin, co-founder, sales and viewer', () => {
    const path = '/dashboard/admin/lead-intelligence';
    expect([Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.SALES_ADMIN, Role.PLATFORM_VIEWER].every((r) => canOpenAdminPath([r], path))).toBe(true);
    expect([Role.SALON_OWNER, Role.CUSTOMER].some((r) => canOpenAdminPath([r], path))).toBe(false);
  });
});

const textOf = (n) => (typeof n === 'string' ? n : n == null ? '' : (Array.isArray(n) ? n : (n.children ?? [])).map(textOf).join(''));
const view = (el) => {
  let r;
  act(() => {
    r = create(el);
  });
  const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); });
  return {
    settle,
    text: () => textOf(r.toJSON()),
    button: (name) => r.root.findAll((n) => n.type === 'button' && textOf(n) === name),
    labelled: (name) => r.root.findAll((n) => typeof n.type === 'string' && n.props['aria-label'] === name),
    find: (type) => r.root.findAll((n) => n.type === type),
    close: () => act(() => r.unmount()),
  };
};

describe('Lead Intelligence dashboard', () => {
  let v;
  const show = async (query = '') => {
    mockQuery = query;
    v = view(<LeadIntelligence />);
    await v.settle();
    await v.settle();
  };
  afterEach(() => v.close());

  it('explains why map leads score low and that the target is no promise', async () => {
    await show();
    expect(v.text()).toContain('A map listing alone cannot score high');
    expect(v.text()).toContain('never made up to reach it');
  });
  it('shows names as text, never as HTML', async () => {
    await show('tab=leads');
    expect(v.button('Testcut <b>One</b>')).toHaveLength(1);
    expect(v.find('b')).toHaveLength(0);
  });
  it('needs a reason before it rejects', async () => {
    await show('tab=leads');
    act(() => v.labelled('Select Testcut <b>One</b>')[0].props.onChange());
    expect(v.button('Reject')[0].props.disabled).toBe(true);
    act(() => v.labelled('Reason for rejecting')[0].props.onChange({ target: { value: 'Closed' } }));
    act(() => v.button('Reject')[0].props.onClick());
    await v.settle();
    const sent = mockApi.mock.calls.find(([p]) => p.endsWith('leads/bulk'));
    expect(JSON.parse(sent[1].body)).toEqual({ action: 'reject', reason: 'Closed', ids: ['l1'] });
    expect(v.text()).toContain('1 rejected.');
  });
  it('hides changes and downloads from people who may only look', async () => {
    can = { view: true, manage: false, configure: false, export: false };
    await show('tab=leads');
    expect(v.text()).toContain('+919800000001');
    expect(v.button('CSV')).toHaveLength(0);
    expect(v.labelled('Select all on this page')).toHaveLength(0);
  });
  it('shows an unconnected source as not connected and does not let it be switched on', async () => {
    await show('tab=control');
    expect(v.text()).toContain('Not connected');
    expect(v.labelled('Use YouTube')[0].props.disabled).toBe(true);
    expect(v.text()).toContain('Automatic runs are switched off on the server');
  });
});

describe('Salon enquiry form', () => {
  const real = { FormData: global.FormData, window: global.window };
  afterEach(() => Object.assign(global, real));
  it('sends the consent and thanks the owner only after the server accepted it', async () => {
    const values = { ownerName: 'Ravi', salonName: 'Formcut', phone: '9800000001', city: 'Noida', consent: 'on' };
    global.FormData = class { get(k) { return values[k] ?? null; } getAll() { return ['WAITING']; } };
    global.window = { location: { search: '?utm_campaign=noida' } };
    const v = view(<SalonEnquiryForm />);
    const send = async () => {
      act(() => v.find('form')[0].props.onSubmit({ preventDefault() {}, currentTarget: {} }));
      await v.settle();
    };
    mockApi.mockRejectedValueOnce(new Error('down'));
    await send();
    expect(v.text()).toContain('could not be sent');
    mockApi.mockResolvedValueOnce({ ok: true });
    await send();
    expect(v.text()).toContain('will call you');
    expect(JSON.parse(mockApi.mock.calls[1][1].body)).toMatchObject({ consent: true, website: '', phone: '9800000001', needs: ['WAITING'], campaign: 'noida' });
    v.close();
  });
});
