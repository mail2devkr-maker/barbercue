/// <reference types="jest" />
import { act } from 'react';
import { Text } from 'react-native';
import TestRenderer from 'react-test-renderer';
import * as Speech from 'expo-speech';
import { Role } from '@barbercue/shared';
import DashboardAccountScreen from '../dashboard/DashboardAccountScreen';
import { getCachedOwnerVoiceProfile } from '../../lib/owner-voice-preference';
import { useAuth } from '../../lib/auth-context';

// DashboardAccountScreen is the only account screen owners and staff reach. The voice card once
// lived only on the customer AccountScreen, where no owner could open it.
jest.mock('expo-speech', () => ({ speak: jest.fn(), getAvailableVoicesAsync: jest.fn() }));
jest.mock('../../lib/secure-storage', () => ({ getItem: jest.fn().mockResolvedValue(null), setItem: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../lib/api', () => ({ apiFetch: jest.fn().mockResolvedValue([]), ApiError: class ApiError extends Error {} }));
jest.mock('../../lib/auth-context', () => ({ useAuth: jest.fn() }));
jest.mock('../../lib/language-context', () => ({
  useLanguage: () => {
    const { Language, uiStringsFor } = require('@barbercue/shared');
    return { language: Language.EN, setLanguage: jest.fn(), t: uiStringsFor(Language.EN) };
  },
}));
jest.mock('../../components/account/AccountDeletionRequestCard', () => ({ AccountDeletionRequestCard: () => null }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
  useFocusEffect: (effect: () => void | (() => void)) => require('react').useEffect(effect, [effect]),
}));
jest.mock('../../components/ui', () => {
  const React = require('react');
  const { Pressable, Text: NativeText, View } = require('react-native');
  const Box = ({ children }: any) => React.createElement(View, null, children);
  return {
    Screen: Box,
    Card: Box,
    SectionHeader: ({ title }: any) => React.createElement(NativeText, null, title),
    Button: ({ title, onPress }: any) => React.createElement(Pressable, { onPress }, React.createElement(NativeText, null, title)),
    InlineError: () => null,
    LanguageSwitcher: () => null,
  };
});

let tree: ReturnType<typeof TestRenderer.create>;
const flat = (node: any): string => node.children.map((c: any) => (typeof c === 'string' ? c : flat(c))).join('');
const text = () => tree.root.findAll((n: any) => n.type === Text).map(flat).join(' | ');
const press = (label: string) =>
  act(async () => {
    tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && flat(n) === label)[0].props.onPress();
  });

async function open(role: string) {
  (useAuth as jest.Mock).mockReturnValue({ user: { roles: [role] }, logout: jest.fn() });
  await act(async () => {
    tree = TestRenderer.create(<DashboardAccountScreen />);
  });
}

beforeEach(() => {
  (Speech.getAvailableVoicesAsync as jest.Mock).mockResolvedValue(
    Array.from({ length: 8 }, (_, i) => ({ identifier: `en-${i}`, name: `Voice ${i}`, language: 'en-IN', quality: 'Default' })),
  );
});
afterEach(async () => act(async () => tree.unmount()));

it('lets an owner choose the booking voice from their own account screen', async () => {
  await open(Role.SALON_OWNER);
  expect(text()).toContain('Booking voice & regional announcements');
  // A long list starts short.
  expect(text()).not.toContain('Voice 7');
  await press('Show all 8 voices');
  await press('Voice 7en-IN');
  await press('Male-style (deeper)');
  expect(getCachedOwnerVoiceProfile()).toEqual({ style: 'ACCOUNT', tone: 'DEEP', voiceIdentifier: 'en-7' });
  await press('Preview selected voice');
  expect(Speech.speak).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ voice: 'en-7', pitch: 0.86 }));
});

it('does not show the owner voice card to staff', async () => {
  await open(Role.SALON_STAFF);
  expect(text()).not.toContain('Booking voice');
});
