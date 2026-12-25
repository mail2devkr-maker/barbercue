import React from 'react';
import { Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Language } from '@barbercue/shared';
import { WinBackPanel } from '../WinBackPanel';
import { KnownCustomersPanel } from '../KnownCustomersPanel';
import { apiFetch } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
let mockLanguage = 'EN';
jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: mockLanguage, t: {} }) }));
jest.mock('../../../lib/native-availability', () => ({ hasExpoNativeModule: () => false }));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('../../ui', () => {
  const { Pressable, Text, View } = require('react-native');
  const { createElement } = require('react');
  const Button = ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) =>
    createElement(Pressable, { accessibilityRole: 'button', accessibilityLabel: title, disabled, onPress }, createElement(Text, null, title));
  return {
    Button, ActionPill: Button,
    Card: ({ children }: { children: React.ReactNode }) => createElement(View, null, children),
    InlineError: ({ message }: { message: string }) => createElement(Text, null, message),
  };
});

const fetchMock = apiFetch as jest.Mock;
const shop = { name: 'Studio 360', url: 'https://fastque.com/in/hajipur/studio-360' };
const lastVisitAt = new Date(Date.now() - 45 * 86_400_000).toISOString();
const asha = { key: 'c1', name: 'Asha Rao', phone: '+919876543210', lastVisitAt, visits: 2, lastService: 'Haircut', inApp: true, invitedAt: null as string | null };
const list = (...people: (typeof asha)[]) => ({ total: people.length, canNotify: people.filter((p) => p.inApp && !p.invitedAt).length, people });
const posts = () => fetchMock.mock.calls.filter((call) => call[1]?.method === 'POST').map((call) => [call[0], call[1].body && JSON.parse(call[1].body)]);
let opened: jest.SpyInstance;
beforeEach(() => {
  mockLanguage = 'EN';
  fetchMock.mockReset();
  opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});
afterEach(() => opened.mockRestore());

it('stays away when nobody has to be called back', async () => {
  fetchMock.mockResolvedValueOnce(list());
  await render(<WinBackPanel salonId="s1" shop={shop} />);
  await act(async () => undefined);
  expect(screen.toJSON()).toBeNull();
});

it('sends the message in the app with one press', async () => {
  fetchMock.mockResolvedValueOnce(list(asha)).mockResolvedValueOnce({ sent: 1 }).mockResolvedValueOnce(list({ ...asha, invitedAt: lastVisitAt }));
  await render(<WinBackPanel salonId="s1" shop={shop} />);
  await fireEvent.press(await screen.findByText('Send 1 app message'));
  await waitFor(() => expect(screen.getByText('Message sent to 1 customer.')).toBeTruthy());
  expect(posts()).toEqual([['dashboard/salons/s1/win-back', undefined]]);
  expect(screen.getByText('Asked this month')).toBeTruthy();
});

it('opens a ready WhatsApp message in Hinglish and remembers the person', async () => {
  mockLanguage = Language.HINGLISH;
  fetchMock.mockResolvedValueOnce(list(asha)).mockResolvedValue({});
  await render(<WinBackPanel salonId="s1" shop={shop} />);
  await fireEvent.press(await screen.findByText('WhatsApp'));
  await waitFor(() => expect(posts()).toEqual([['dashboard/salons/s1/win-back/invited', { key: 'c1' }]]));
  const text = decodeURIComponent(opened.mock.calls[0][0] as string);
  expect(text).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
  expect(text).toContain('Asha');
  expect(text).toContain(`Studio 360`);
  expect(text.endsWith(`\n${shop.url}`)).toBe(true);
  expect(text).not.toMatch(/[ऀ-ॿ]/);
});

it('adds an old customer with one press and invites them from the shop\'s own WhatsApp', async () => {
  let items: unknown[] = [];
  fetchMock.mockImplementation(async (path: string, options?: { method?: string }) => {
    if (path.endsWith('/invited')) return {};
    if (options?.method === 'POST') {
      items = [{ id: 'k1', phone: '+919876543210', name: 'Asha', invitedAt: null }];
      return { saved: true, total: 1, added: 1, alreadyOnList: 0, repeatedInList: 0, invalid: [] };
    }
    return { total: items.length, items, nextOffset: null };
  });
  await render(<KnownCustomersPanel salonId="s1" shop={shop} onChanged={jest.fn()} />);
  await fireEvent.press(await screen.findByText('Add or view the list'));
  await fireEvent.changeText(screen.getByLabelText('Phone number'), '98765 43210');
  await fireEvent.changeText(screen.getByLabelText('Name (optional)'), 'Asha');
  await fireEvent.press(screen.getByText('Add'));
  await fireEvent.press(await screen.findByText('Invite'));
  await waitFor(() => expect(screen.getByText('Invited')).toBeTruthy());
  expect(posts()).toEqual([
    ['dashboard/salons/s1/known-customers', { contacts: [{ phone: '98765 43210', name: 'Asha' }], save: true }],
    ['dashboard/salons/s1/known-customers/k1/invited', undefined],
  ]);
  expect(decodeURIComponent(opened.mock.calls[0][0] as string)).toContain(`skip the wait:\n${shop.url}`);
});
