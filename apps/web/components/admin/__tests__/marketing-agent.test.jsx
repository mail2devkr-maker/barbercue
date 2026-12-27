import React from 'react';
import { act, create } from 'react-test-renderer';
import { MKT_ALWAYS_ON, MKT_DEFAULT_FEATURES, MKT_DEFAULT_SETTINGS, MKT_GATES, MKT_RUBRIC, Role } from '@barbercue/shared';
import { canOpenAdminPath } from '../../../lib/admin-route-access';
import { marketingAgentEnabled } from '../../../lib/dashboard-flags';
import { MarketingAgent } from '../marketing-agent/MarketingAgent';
import { known } from '../marketing-agent/marketing-ui';

global.IS_REACT_ACT_ENVIRONMENT = true;
let mockQuery = '';
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(mockQuery), useRouter: () => ({ push: mockPush }), usePathname: () => '/dashboard/admin/marketing-agent' }));
const mockApi = jest.fn();
jest.mock('../../../lib/api', () => {
  class ApiError extends Error {}
  return { ApiError, apiFetch: (...a) => mockApi(...a), apiFetchBlob: jest.fn() };
});

const scene = { id: 's1', kind: 'ACT', set: 'SHOP', time: 'DAY', shot: 'WIDE', move: 'PUSH', cast: [{ who: 'papa', mood: 'TIRED', action: 'CUT' }], props: [], lines: [{ who: 'papa', text: 'Bas <b>do</b> minute', say: 'बस दो मिनट' }], points: [], sound: 'NONE', cut: 'CUT', hold: 0.4, direction: 'Slow', prompt: '', continuity: '' };
const script = { title: 'Papa', objective: 'Aim', persona: 'FAMILY_SALON', pillar: 'OWNER_STORY', format: 'MICROFILM', framework: 'PAS', awareness: 'PROBLEM', language: 'hinglish', city: null, need: null, emotion: 'HOPE', series: null, episode: null, fictional: true, hook: 'Tees saal', altHooks: [], scenes: [scene], cta: { kind: 'WHATSAPP', text: 'Baat karein' }, music: 'clean', captions: { INSTAGRAM: 'Caption' }, hashtags: ['#salon'], cover: 'Papa', thumbnail: '', facts: [] };
const review = { id: 'r', version: 1, passed: true, score: 92, method: 'RULES', factors: Object.fromEntries(Object.keys(MKT_RUBRIC).map((k) => [k, { points: 5, note: 'ok' }])), gates: Object.fromEntries(Object.keys(MKT_GATES).map((k) => [k, { ok: true, note: 'ok' }])), problems: [], createdAt: '2026-12-27T00:00:00Z' };
let film;
let me;
const nothing = { posts: 0, clicks: 0, leads: 0, qualified: 0, onboarded: 0, activated: 0, views: null, completionRate: null, avgWatchSeconds: null };
const answer = (path, o) => {
  const p = path.replace('admin/marketing-agent/', '');
  if (o?.method) return p === 'stop' ? { adsStillRunning: ['Diwali advert'] } : { id: 'new' };
  if (p === 'me') return me;
  if (p === 'overview') return { contents: { READY: 2 }, ideas: {}, posts: [], comments: 1, dead: 0, learnings: 0, producing: null, events: [], notKnown: [], spent: { todayUsd: 0, monthUsd: 0, dailyLimit: 1, monthlyLimit: 20 }, month: nothing };
  if (p.startsWith('ideas?')) return { total: 1, pages: 1, rows: [{ id: 'i1', title: 'Khaali kursi', concept: 'c', hook: 'h', persona: 'MENS_SALON', pillar: 'HUMOUR', format: 'COMEDY', emotion: 'HOPE', language: 'hinglish', city: null, origin: 'SEED', experimental: false, score: 70, scoreParts: { hook: 12 }, state: 'NEW', reason: null, similarity: 0, ready: true }] };
  if (p.includes('/estimate')) return { usd: 0, inr: null, images: 0, clips: 0, note: 'Nothing is bought' };
  if (p === 'contents/c1') return film;
  if (p.startsWith('contents?')) return { total: 0, pages: 1, rows: [] };
  if (p === 'settings') return { settings: MKT_DEFAULT_SETTINGS, mode: 'SIMULATION', stopped: false, platforms: [], services: [], checks: [{ key: 'server', ok: false, text: 'Live publishing is allowed on the server' }], dead: [], spent: { todayUsd: 0, monthUsd: 0, tokensToday: 0, adsMonthUsd: 0 } };
  if (p === 'brand') return { brand: { tagline: 'T', site: 'https://fastque.com', whatsapp: null, accounts: {}, voice: [], facts: [], offers: [], competitors: [], publicPeople: [], pronunciations: [] }, characters: [], series: [], assets: [], prices: [] };
  if (p.startsWith('analytics')) return { total: nothing, cost: { usd: 0, measuredUsd: 0, estimatedUsd: 0, adsUsd: 0, perLead: null, perQualified: null, perOnboarded: null, perActivated: null }, notKnown: ['Income is not linked'], sources: { provider: 0, person: 0 }, by: {}, best: [] };
  return [];
};
beforeEach(() => {
  me = { can: { view: true, manage: true, configure: true }, mode: 'SIMULATION', stopped: false, stoppedReason: null, features: MKT_DEFAULT_FEATURES, alwaysOn: MKT_ALWAYS_ON };
  film = { id: 'c1', title: 'Papa', kind: 'REEL', code: 'MABCDEF', state: 'READY', stateReason: null, progress: 100, version: 1, approvedVersion: null, tier: 'ECONOMY', origin: 'SEED', fixes: 0, costUsd: 0, script, problems: [], versions: [], renders: [{ id: 'v', version: 1, ratio: '9:16', seconds: 30, bytes: 5e6, video: 'tok', cover: 'cov', download: 'dl', subtitles: true }], reviews: [review], posts: [], job: null, variants: [] };
  mockQuery = '';
  mockPush.mockReset();
  mockApi.mockReset().mockImplementation((p, o) => Promise.resolve(answer(p, o)));
  global.window = { prompt: jest.fn(() => 'why'), confirm: jest.fn(() => true) };
});
const show = async (query = '') => {
  mockQuery = query;
  let r;
  await act(async () => { r = create(<MarketingAgent />); });
  return r;
};
const text = (r) => JSON.stringify(r.toJSON());
const button = (r, label) => r.root.findAll((n) => n.type === 'button' && [n.props.children].flat().join('') === label)[0];
const press = (r, label) => act(async () => { await button(r, label).props.onClick(); });
const sent = (p) => mockApi.mock.calls.filter(([x, o]) => x === `admin/marketing-agent/${p}` && o?.method).map(([, o]) => JSON.parse(o.body));

it('is off unless switched on, and only for the marketing roles', () => {
  expect([undefined, '1', 'TRUE', 'true'].map((v) => marketingAgentEnabled(v))).toEqual([false, false, false, true]);
  const can = (role) => canOpenAdminPath([role], '/dashboard/admin/marketing-agent');
  expect([Role.PLATFORM_ADMIN, Role.SALES_ADMIN, Role.PLATFORM_VIEWER].map(can)).toEqual([true, true, true]);
  expect(can(Role.SALON_OWNER)).toBe(false);
});
it('shows a missing number as missing, not as zero', async () => {
  expect([known(null), known(0)]).toEqual(['Not known', '0']);
  expect(text(await show())).toContain('Not known');
});
it.each(['', 'tab=ideas', 'tab=studio', 'tab=calendar', 'tab=campaigns', 'tab=brand', 'tab=intelligence', 'tab=results', 'tab=control'])('opens every section (%s)', async (q) => {
  const r = await show(q);
  expect(text(r)).toContain('Draft mode: nothing is published');
  expect(r.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});
it('stops everything and names adverts that could not be paused', async () => {
  const r = await show();
  await press(r, 'Stop everything');
  expect(sent('stop')).toEqual([{ stopped: true, reason: 'why' }]);
  expect(text(r)).toContain('Diwali advert');
});
it('lets only an admin start again', async () => {
  me.stopped = true;
  expect(button(await show(), 'Start again')).toBeTruthy();
  me.can = { view: true, manage: true, configure: false };
  expect(button(await show(), 'Start again')).toBeUndefined();
});
it('approves a video that passed, and shows script text as text', async () => {
  const r = await show('tab=studio&video=c1');
  expect(text(r)).toContain('Bas <b>do</b> minute');
  expect(r.root.findByType('video').props.src).toMatch(/files\/tok$/);
  await press(r, 'Approve this version');
  expect(sent('contents/c1/decision')).toEqual([{ approve: true }]);
});
it('does not let anyone approve a video that broke a safety rule', async () => {
  film.reviews = [{ ...review, passed: false, gates: { ...review.gates, facts: { ok: false, note: 'Promise' } } }];
  expect(button(await show('tab=studio&video=c1'), 'Approve this version').props.disabled).toBe(true);
});
it('a viewer sees everything and can change nothing', async () => {
  me.can = { view: true, manage: false, configure: false };
  const r = await show('tab=studio&video=c1');
  for (const x of ['Approve this version', 'Edit', 'Archive', 'Start production', 'Stop everything']) expect(button(r, x)).toBeUndefined();
  expect(button(await show('tab=control'), 'Save')).toBeUndefined();
});
it('opens the new script after writing it', async () => {
  const r = await show('tab=ideas');
  await press(r, 'Write script');
  expect(mockPush).toHaveBeenCalledWith('/dashboard/admin/marketing-agent?tab=studio&video=new');
});
