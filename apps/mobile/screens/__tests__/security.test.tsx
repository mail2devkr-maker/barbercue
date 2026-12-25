import { readFileSync } from 'fs';
import { join } from 'path';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import SecurityScreen from '../SecurityScreen';
import { apiFetch } from '../../lib/api';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../lib/auth-context', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));

const read = (file: string) => readFileSync(join(__dirname, '../..', file), 'utf8');

// Owners sign out a lost phone here, and the app stores require deletion to stay reachable in the app.
test('an owner can reach Security from the menu and from the Account tab', () => {
  expect(read('navigation/DashboardAccountStack.tsx')).toMatch(/name="Security" component=\{SecurityScreen\}/);
  expect(read('navigation/OwnerNavigator.tsx')).toMatch(/key: 'security'.*screen: 'Security'/);
  expect(read('screens/dashboard/DashboardAccountScreen.tsx')).toMatch(/<Button.*navigate\('Security'\)/);
});

test('a customer can reach Security from the Account tab', () => {
  expect(read('navigation/AccountStack.tsx')).toMatch(/name="Security" component=\{SecurityScreen\}/);
  expect(read('screens/AccountScreen.tsx')).toMatch(/navigate\('Security'\)/);
  expect(read('navigation/SiteNavigator.tsx')).toMatch(/name="Security" component=\{SecurityScreen/);
  expect(read('time/Menu.tsx')).toMatch(/go\('\/account\/security'\)/);
});

test('an owner signs out another device, never the one in hand', async () => {
  (apiFetch as jest.Mock).mockImplementation((path: string, init?: { method?: string }) =>
    Promise.resolve(init?.method === 'DELETE' ? undefined : [
      { id: 'here', deviceInfo: 'Phone A', createdAt: '2026-12-20T10:00:00.000Z', current: true },
      { id: 'lost', deviceInfo: 'Phone B', createdAt: '2026-12-01T10:00:00.000Z', current: false },
    ]));
  const view = await render(<SecurityScreen />);
  await waitFor(() => view.getByText(/Phone B/));
  const signOut = view.getAllByRole('button');
  expect(signOut).toHaveLength(1);
  await fireEvent.press(signOut[0]);
  await waitFor(() => expect(view.queryByText(/Phone B/)).toBeNull());
  expect(apiFetch).toHaveBeenCalledWith(expect.stringMatching(/sessions\/lost$/), { method: 'DELETE' });
  expect(view.getByText(/Phone A/)).toBeTruthy();
});
