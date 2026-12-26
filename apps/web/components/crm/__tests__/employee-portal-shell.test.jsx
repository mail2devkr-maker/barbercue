// The employee portal is its own app shell: own logo and controls, and no recent lead activity feed.
import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { CrmDashboard } from '../CrmDashboard';
import { CrmShell } from '../CrmShell';
import { EmployeePortalBar } from '../EmployeePortalBar';
import { EmployeeOnboardingShell } from '../../onboarding/EmployeeOnboardingShell';
import FieldLayout from '../../../app/employee/field/layout';
import VoiceLayout from '../../../app/employee/voice-onboarding/layout';

jest.mock('next/navigation', () => ({ usePathname: () => '/employee', useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children, ...p }) => <a {...p}>{children}</a> }));
jest.mock('../../../lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'e@example.test', roles: ['FIELD_EXECUTIVE'] }, status: 'authenticated', logout: jest.fn() }),
}));
jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(() => Promise.resolve({ unread: 0 })) }));
jest.mock('../../../lib/crm', () => ({
  ...jest.requireActual('../../../lib/crm'),
  useCrmMe: () => ({ me: null, error: null }),
  useCrmData: () => ({
    data: {
      kpis: {}, upcomingMeetings: [], pendingCallbacks: [], overdueTasks: [], onboarding: [],
      recentActivity: [{ id: 'a1', summary: 'approved', createdAt: '2026-12-09T10:00:00Z', actor: 'x@example.test', lead: { id: 'l1', shopName: 'NK-2' } }],
    },
    error: null,
  }),
}));
jest.mock('../CrmAnnouncements', () => ({ CeoMessage: () => null }));
jest.mock('../../layout/NotificationBell', () => ({ NotificationBell: () => <i data-control="bell" /> }));
jest.mock('../../language/LanguageSwitcher', () => ({ LanguageSwitcher: () => <i data-control="language" /> }));
jest.mock('../../theme/ThemeSwitcher', () => ({ ThemeSwitcher: () => <i data-control="theme" /> }));

function render(node) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let tree;
  act(() => { tree = TestRenderer.create(node); });
  return tree;
}
const controls = (tree) => tree.root.findAll((n) => n.type === 'i' && n.props['data-control']).map((n) => n.props['data-control']);
const logos = (tree) => tree.root.findAll((n) => n.type === 'a' && n.findAllByType('img').length > 0);

it('leaves recent lead activity off the employee dashboard but keeps the figures note', () => {
  const text = JSON.stringify(render(<CrmDashboard />).toJSON());
  expect(text).not.toContain('Recent lead activity');
  expect(text).not.toContain('NK-2');
  expect(text).toContain('All figures come from your CRM records');
});

it('keeps recent lead activity in the embedded admin and manager view', () => {
  const text = JSON.stringify(render(<CrmDashboard embedded />).toJSON());
  expect(text).toContain('Recent lead activity');
  expect(text).toContain('NK-2');
});

it.each([
  ['CrmShell', <CrmShell key="s" title="Dashboard">x</CrmShell>],
  ['onboarding pages', <EmployeeOnboardingShell key="o">x</EmployeeOnboardingShell>],
  ['visits and follow-ups', <FieldLayout key="f">x</FieldLayout>],
  ['voice onboarding', <VoiceLayout key="v">x</VoiceLayout>],
  ['the bar alone', <EmployeePortalBar key="b" />],
])('%s: the logo opens the employee dashboard and each header control is there once', (_name, node) => {
  const tree = render(node);
  const links = logos(tree);
  expect(links.length).toBeGreaterThan(0);
  links.forEach((a) => expect(a.props.href).toBe('/employee'));
  expect(tree.root.findAll((n) => n.type === 'a' && n.props.href === '/')).toHaveLength(0);
  expect(controls(tree)).toEqual(['bell', 'language', 'theme']);
});

it('CrmShell keeps sign out and a menu button in the portal', () => {
  const tree = render(<CrmShell title="Dashboard">x</CrmShell>);
  const buttons = tree.root.findAllByType('button');
  expect(buttons.some((b) => b.props.children === 'Sign out')).toBe(true);
  expect(buttons.some((b) => b.props['aria-label'] === 'Open menu')).toBe(true);
});
