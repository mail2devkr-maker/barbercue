import React from 'react';
import { act, create } from 'react-test-renderer';
import { Role, SALES_DEFAULT_SETTINGS, SALES_FEATURE_KEYS } from '@barbercue/shared';
import { canOpenAdminPath } from '../../../lib/admin-route-access';
import { salesAgentEnabled } from '../../../lib/dashboard-flags';
import { claimJoin, rememberJoin } from '../../../lib/join-token';
import { SalesAgent } from '../sales-agent/SalesAgent';
import { SalesVisits } from '../../crm/SalesVisits';

global.IS_REACT_ACT_ENVIRONMENT = true;
let mockQuery = '';
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockQuery),
  useRouter: () => ({ push: mockPush }),
  usePathname: () => '/dashboard/admin/sales-agent',
}));
const mockApi = jest.fn();
jest.mock('../../../lib/api', () => {
  class ApiError extends Error {}
  return { ApiError, apiFetch: (...a) => mockApi(...a) };
});

const brief = { why: ['Interest: "chahiye"'], expects: 'A visit', concerns: [], communicated: [], show: [], mayAsk: [], offers: [], approach: 'Start with the queue', target: 'Register', unresolved: [], competitor: null, language: 'hinglish', needs: [], facts: { Address: 'Shop 5' } };
const lead = {
  id: 'l1', name: 'Cut <b>One</b>', ownerName: null, phone: '+919800000001', city: 'Noida', locality: null, segment: 'MEDIUM', language: 'hinglish', status: 'IN_CONVERSATION', stage: 'DISCOVERY', band: 'HOT', source: 'MANUAL', humanControl: false, waitingForPerson: false, simulated: false, meetingAt: null, nextFollowUpAt: null, employee: null, messages: [{ id: 'm', direction: 'OUT', author: 'AI', text: 'Namaste', status: 'SIMULATED', createdAt: '2026-12-26T00:00:00Z' }],
  score: { score: 90, band: 'SALES_READY', parts: [{ factor: 'owner', points: 0, max: 15, quote: null }] }, gate: { ready: false, checks: [{ key: 'agreed', ok: false }] }, consents: [], objections: [], events: [], research: {}, brief: null, outcome: null, costMicroUsd: 0,
};
let me;
const answer = (path) => {
  const p = path.replace('admin/sales-agent/', '');
  if (p === 'me') return me;
  if (p === 'overview') return { playbookVersion: 0, statuses: { ELIGIBLE: 2, CONSENT_REQUIRED: 1 }, total: 3, contacted: 0, replied: 0, interested: 0, qualified: 0, visits: 0, onboarded: 0, activated: 0, waiting: 1, approvals: 0, blockedWeek: 0, messages: { sent: 0, delivered: 0, read: 0 }, cost: { todayMicroUsd: 0, monthMicroUsd: 0, actualMicroUsd: 0, estimatedMicroUsd: 0, perQualified: null, perOnboarded: null } };
  if (p.startsWith('leads?')) return { total: 1, rows: [{ ...lead, score: 90, last: null }] };
  if (p === 'leads/l1') return lead;
  if (p === 'settings') return { settings: SALES_DEFAULT_SETTINGS };
  if (p === 'health') return { channels: [], whatsapp: {}, model: { on: false }, checks: [{ key: 'server', ok: false, text: 'Live use is allowed' }], jobs: { pending: 0, dead: [] }, failedToday: 0 };
  if (p === 'employee/sales-visits') return [{ ...lead, status: 'MEETING_SCHEDULED', meetingAt: '2027-01-02T09:30:00Z', brief }, { ...lead, id: 'l2', name: 'No brief' }];
  return [];
};
beforeEach(() => {
  me = { can: { view: true, manage: true, configure: true }, mode: 'SIMULATION', stopped: false, stoppedReason: null, alwaysOn: ['Stop requests'] };
  mockQuery = '';
  mockApi.mockReset().mockImplementation((p) => Promise.resolve(answer(p)));
});
const show = async (el) => {
  let r;
  await act(async () => { r = create(el); });
  return r;
};
const text = (r) => JSON.stringify(r.toJSON());

it('is off unless switched on, and only for the sales roles', () => {
  expect([undefined, '1', 'TRUE', 'true'].map((v) => salesAgentEnabled(v))).toEqual([false, false, false, true]);
  const can = (role) => canOpenAdminPath([role], '/dashboard/admin/sales-agent');
  expect([Role.PLATFORM_ADMIN, Role.SALES_ADMIN, Role.PLATFORM_VIEWER].map(can)).toEqual([true, true, true]);
  expect(can(Role.SALON_OWNER)).toBe(false);
});
it('says that nothing is sent in simulation, and only an admin can start again after a stop', async () => {
  expect(text(await show(<SalesAgent />))).toContain('nothing is sent');
  me = { ...me, stopped: true, can: { view: true, manage: true, configure: false } };
  const t = text(await show(<SalesAgent />));
  expect(t).toContain('Stopped');
  expect(t).not.toContain('Start again');
});
it('shows a lead as text, names a high score that is not ready, and calls a practice message unsent', async () => {
  mockQuery = 'tab=leads&lead=l1';
  const t = text(await show(<SalesAgent />));
  expect(t).toContain('Cut <b>One</b>');
  expect(t).toContain('Not ready for a visit');
  expect(t).toContain('Simulated, not sent');
  expect(t).toContain('is not permission');
});
it('a viewer gets no button that changes something', async () => {
  me = { ...me, can: { view: true, manage: false, configure: false } };
  mockQuery = 'tab=leads&lead=l1';
  const t = text(await show(<SalesAgent />));
  for (const x of ['Take over', 'Owner asked to stop', 'Record a permission', 'Stop everything', 'Give the lead']) expect(t).not.toContain(x);
});
it('has a switch for every feature and none for the protections', async () => {
  mockQuery = 'tab=control';
  const r = await show(<SalesAgent />);
  expect(r.root.findAll((n) => n.type === 'input' && n.props.role === 'switch')).toHaveLength(SALES_FEATURE_KEYS.length);
  expect(text(r)).toContain('Always on, without a switch');
});
it('the employee sees the briefing, also when a lead has none', async () => {
  const t = text(await show(<SalesVisits />));
  expect(t).toContain('Start with the queue');
  expect(t).toContain('Shop 5');
  expect(t).toContain('No brief');
});
it('the joining link is claimed once, only while the feature is on', async () => {
  const store = new Map();
  global.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  rememberJoin('t'.repeat(32));
  await claimJoin();
  expect(mockApi).not.toHaveBeenCalled();
  process.env.NEXT_PUBLIC_SALES_AGENT_ENABLED = 'true';
  await claimJoin();
  await claimJoin();
  delete process.env.NEXT_PUBLIC_SALES_AGENT_ENABLED;
  expect(mockApi).toHaveBeenCalledTimes(1);
});
