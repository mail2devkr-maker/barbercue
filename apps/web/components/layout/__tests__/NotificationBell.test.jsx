import React, { act } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import TestRenderer from 'react-test-renderer';
import { isCustomerActivityType } from '@barbercue/shared';
import { NotificationBell } from '../NotificationBell';
import { apiFetch } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn() }));
jest.mock('../../../lib/site-language/use-site-language', () => ({ useSiteLanguage: () => ({ language: 'EN' }) }));
jest.mock('../../../lib/visible-interval', () => ({ setVisibleInterval: () => () => {} }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const ITEMS = [
  { id: 'a', type: 'onboarding.submitted', payload: null, deepLink: null, readAt: null, createdAt: new Date().toISOString() },
  { id: 'b', type: 'booking.confirmed', payload: null, deepLink: null, readAt: null, createdAt: new Date().toISOString() },
  { id: 'c', type: 'owner.booking.created', payload: null, deepLink: null, readAt: null, createdAt: new Date().toISOString() },
];

const text = (r) => r.root.findAll((n) => typeof n.type === 'string').map((n) => n.children.filter((c) => typeof c === 'string').join('')).join(' | ');
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

// The bell listens for outside clicks on document; a stub is enough here (node test environment).
global.document = global.document ?? { addEventListener() {}, removeEventListener() {} };

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation((url, opts) => {
    if (opts?.method === 'POST') return Promise.resolve({});
    if (url.endsWith('unread-count')) return Promise.resolve({ count: 3 });
    return Promise.resolve({ items: ITEMS });
  });
});

test('customer dashboard bell shows and counts only customer notifications', async () => {
  let r;
  await act(async () => { r = TestRenderer.create(<NotificationBell onlyTypes={isCustomerActivityType} />); });
  await flush();
  expect(text(r)).toMatch(/\b1\b/); // badge: only the one customer notification is unread
  await act(async () => { r.root.findByProps({ 'aria-label': 'Notifications' }).props.onClick(); });
  await flush();
  const t = text(r);
  expect(t).toMatch(/Booking confirmed/);
  expect(t).not.toMatch(/onboarding\.submitted|Salon onboarding/);
  expect(t).not.toMatch(/New booking/);

  // "Mark all read" marks only the visible customer notification, never the owner/admin ones.
  await act(async () => { r.root.findByProps({ children: 'Mark all read' }).props.onClick(); });
  const posts = apiFetch.mock.calls.filter(([, o]) => o?.method === 'POST').map(([u]) => u);
  expect(posts).toEqual(['notifications/b/read']);
});

test('owner/admin bell is unchanged: server unread count and every notification', async () => {
  let r;
  await act(async () => { r = TestRenderer.create(<NotificationBell />); });
  await flush();
  expect(text(r)).toMatch(/\b3\b/);
  await act(async () => { r.root.findByProps({ 'aria-label': 'Notifications' }).props.onClick(); });
  await flush();
  expect(text(r)).toMatch(/Salon onboarding submitted for review/);
  expect(text(r)).toMatch(/New booking/);
});

test('customer dashboard layout fixes stay in place', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', p), 'utf8');
  const shell = read('components/customer-dashboard/DashboardShell.tsx');
  expect(shell).toMatch(/<BrandLockup compact canonicalArtwork className=\{styles\.brandLogo\} \/>/);
  expect(shell).toMatch(/<NotificationBell onlyTypes=\{isCustomerActivityType\} \/>/);
  expect(read('components/customer-dashboard/dashboard-shell.module.css')).toMatch(/--dash-header-offset: 20px;/);
  const search = read('app/(public)/search/search.module.css');
  expect(search).not.toMatch(/minmax\(250px, 1fr\) minmax\(0, 3fr\)/);
  expect(search).toMatch(/container-type: inline-size;/);
  const card = read('components/discovery/salon-result-card.module.css');
  expect(card).not.toMatch(/@media \(min-width: (720|1520)px\)/);
  expect(card).toMatch(/@container \(min-width: 700px\)/);
});

test('a notice about a salon request says which salon and what happened; other new kinds never show a raw code', async () => {
  const at = { readAt: null, createdAt: new Date().toISOString(), deepLink: '/account/salon-requests' };
  apiFetch.mockImplementation(async (url) => (String(url).includes('unread') ? { count: 2 } : { items: [
    { ...at, id: 'r', type: 'salon_request.update', payload: { title: 'Alpha Salon said yes', body: 'Haircut, 5:30 pm' } },
    { ...at, id: 't', type: 'tip.paid', payload: null },
  ], nextCursor: null }));
  let r;
  await act(async () => { r = TestRenderer.create(<NotificationBell />); });
  await flush();
  await act(async () => { r.root.findAllByType('button')[0].props.onClick(); });
  await flush();
  expect(text(r)).toContain('Alpha Salon said yes');
  expect(text(r)).toContain('Haircut, 5:30 pm');
  expect(text(r)).not.toContain('tip.paid');
});
