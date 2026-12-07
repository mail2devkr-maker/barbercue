/// <reference types="jest" />
import { act, createElement, type ComponentType } from 'react';
import TestRenderer from 'react-test-renderer';
import { Role } from '@barbercue/shared';
import SalonSearchScreen from '../SalonSearchScreen';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import * as Location from 'expo-location';
import { setLocationChoice } from '../../lib/location-choice';

// Discovery upgrade on mobile: the new filters reach the search API, the compared service's own
// price shows on each card, and the heart saves a favorite (rolling back if the server refuses).
jest.mock('../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('../../lib/auth-context', () => ({ useAuth: jest.fn() }));
jest.mock('../../lib/language-context', () => ({
  useLanguage: () => ({ language: 'EN', t: require('@barbercue/shared').uiStringsFor('EN') }),
}));
jest.mock('expo-location', () => ({
  reverseGeocodeAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));
jest.mock('../../components/ui', () => {
  const { createElement } = require('react');
  const { Pressable, Text, TextInput, View } = require('react-native');
  return {
    EmptyState: ({ title }: any) => createElement(Text, null, title),
    Skeleton: () => null,
    InlineError: ({ message }: any) => createElement(Text, null, message),
    SafeImage: () => null,
    PremiumScreen: ({ children }: any) => createElement(View, null, children),
    PremiumSectionHeader: () => null,
    PremiumTextField: (props: any) => createElement(TextInput, props),
    PremiumButton: ({ title, onPress }: any) => createElement(Pressable, { onPress }, createElement(Text, null, title)),
    FilterSheet: () => null,
    // Every option rendered inline, labelled "<dropdown>: <option>", so a test can pick one.
    FilterDropdown: ({ label, options, onSelect }: any) =>
      createElement(
        View,
        null,
        options.map((option: any) =>
          createElement(
            Pressable,
            { key: option.id, onPress: () => onSelect(option.id) },
            createElement(Text, null, `${label}: ${option.label}`),
          ),
        ),
      ),
  };
});

// Owner (2 Dec): Filters is a two-pane screen (tabs left, options right). The mock renders every
// tab's options at once while open; options read "• <label>" so a test can pick one.
jest.mock('../../components/search/TwoPaneFilters', () => {
  const { createElement } = require('react');
  const { Pressable, Text, View } = require('react-native');
  return {
    TwoPaneFilters: ({ visible, tabs, onClear, onApply, clearLabel, applyLabel }: any) =>
      visible
        ? createElement(
            View,
            null,
            ...tabs.map((tab: any) => createElement(View, { key: tab.id }, createElement(Text, null, `[${tab.label}]`), tab.content)),
            createElement(Pressable, { onPress: onClear }, createElement(Text, null, clearLabel)),
            createElement(Pressable, { onPress: onApply }, createElement(Text, null, applyLabel)),
          )
        : null,
    FilterOption: ({ label, onPress }: any) => createElement(Pressable, { onPress }, createElement(Text, null, `• ${label}`)),
  };
});

const mockedApi = apiFetch as jest.Mock;
const mockedAuth = useAuth as jest.Mock;

const salon = {
  id: 's1',
  name: 'Sharp Gents',
  slug: 'sharp',
  citySlug: 'pune',
  countryCode: 'IN',
  currency: 'INR',
  addressLine: 'MG Road',
  coverPhotoUrl: null,
  verified: false,
  ratingAverage: 4.5,
  ratingCount: 3,
  priceMin: 90,
  priceMax: 180,
  distanceKm: null,
  isOpenNow: true,
  isClosedForToday: false,
  salonType: 'GENTS',
  salonTypeConfirmed: true,
  selectedService: { id: 'h', name: 'Classic Haircut', price: 180, durationMinutes: 30 },
};

function textOf(instance: any): string {
  return (instance.children ?? []).map((child: any) => (typeof child === 'string' ? child : textOf(child))).join('');
}

let tree: ReturnType<typeof TestRenderer.create>;
const press = (text: string) => {
  const node = tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && textOf(n) === text)[0];
  if (!node) throw new Error(`No button "${text}"`);
  return act(async () => {
    await node.props.onPress();
  });
};
const byTestId = (id: string, prop: string) =>
  tree.root.findAll((n: any) => n.props.testID === id && typeof n.props[prop] === 'function')[0];
const typeCustom = async (id: string, text: string) => {
  await act(async () => {
    byTestId(id, 'onChangeText').props.onChangeText(text);
  });
};
const submitCustom = (id: string) =>
  act(async () => {
    byTestId(id, 'onSubmitEditing').props.onSubmitEditing();
  });
const searchCalls = () => mockedApi.mock.calls.map((call) => call[0]).filter((path: string) => path.startsWith('salons?'));
const filtersButton = () => tree.root.findAll((n: any) => n.props.testID === 'chip-filters' && typeof n.props.onPress === 'function')[0];
const filtersOpen = () => tree.root.findAll((n: any) => n.props.accessibilityLabel === 'Filter by shop').length > 0;
const openFilters = () =>
  act(async () => {
    if (!filtersOpen()) await filtersButton().props.onPress();
  });

async function render() {
  await act(async () => {
    const props = { navigation: { navigate: jest.fn() }, route: { params: {} } };
    tree = TestRenderer.create(
      createElement(SalonSearchScreen as unknown as ComponentType<typeof props>, props),
    );
  });
}

afterEach(async () => {
  // VirtualizedList schedules delayed cell renders; stop them before Jest tears down
  // its console, otherwise even passing assertions can produce an exit code 1.
  if (tree) {
    await act(async () => {
      tree.unmount();
    });
  }
});

beforeEach(() => {
  setLocationChoice(null); // a Near me from an earlier test must not leak into the next one
  mockedApi.mockReset();
  mockedAuth.mockReturnValue({ user: { id: 'u1', roles: [Role.CUSTOMER] }, status: 'authenticated' });
  jest.clearAllMocks();
});

it('sends the new filters and shows the compared service price and salon type', async () => {
  mockedApi.mockImplementation((path: string) =>
    Promise.resolve(path === 'favorites/ids' ? { salonIds: [] } : { items: [salon], nextCursor: null }),
  );
  await render();
  await openFilters();
  await press('• Male');
  await press('• Haircut');
  await press('Sort by: Price');
  await typeCustom('rating-custom', '4');
  await submitCustom('rating-custom');
  await press('• Open now');
  expect(searchCalls().at(-1)).toBe('salons?salonType=GENTS&popularService=haircut&sort=price&minRating=4&openNow=true');
  const text = textOf(tree.root);
  expect(text).toContain('Classic Haircut · ₹180');
  expect(text).toContain('Male');
}, 15000);

it('saves a favorite from the heart, rolls back when refused, and searches favorites only', async () => {
  let refuse = false;
  mockedApi.mockImplementation((path: string, init?: { method?: string }) => {
    if (path === 'favorites/ids') return Promise.resolve({ salonIds: [] });
    if (path.startsWith('favorites/')) return refuse ? Promise.reject(new Error('down')) : Promise.resolve({});
    return Promise.resolve({ items: [salon], nextCursor: null });
  });
  await render();
  await openFilters();
  await press('• All salons');
  const heart = () => tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && /favorites: Sharp Gents$/.test(n.props.accessibilityLabel ?? ''))[0];
  await act(async () => heart().props.onPress());
  expect(mockedApi).toHaveBeenCalledWith('favorites/s1', { method: 'POST' });
  expect(heart().props.accessibilityState).toEqual({ selected: true });

  await press('• ♥ Favorites');
  expect(searchCalls().at(-1)).toBe(`salons?ids=s1`);

  refuse = true;
  await act(async () => heart().props.onPress());
  expect(heart().props.accessibilityState).toEqual({ selected: true }); // rolled back
  expect(textOf(tree.root)).toContain('Couldn’t update favorites');
});

it('asks a signed-out visitor to sign in instead of searching favorites', async () => {
  mockedAuth.mockReturnValue({ user: null, status: 'unauthenticated' });
  mockedApi.mockResolvedValue({ items: [], nextCursor: null });
  await render();
  const before = searchCalls().length; // the tab loads salons on open
  await openFilters();
  await press('• ♥ Favorites');
  expect(searchCalls()).toHaveLength(before);
  expect(textOf(tree.root)).toContain('Sign in as a customer to save and see favorite salons.');
});

it('supplements an unrestricted GPS search with same-city shops and labels unknown distance', async () => {
  (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
  (Location.getCurrentPositionAsync as jest.Mock).mockResolvedValue({ coords: { latitude: 25.69, longitude: 85.22 } });
  (Location.reverseGeocodeAsync as jest.Mock).mockResolvedValue([{ city: 'Hajipur', isoCountryCode: 'IN' }]);
  const unpinnedSalon = { ...salon, id: 'unpinned', lat: null, lng: null, distanceKm: null };
  mockedApi.mockImplementation((path: string) => {
    if (path === 'favorites/ids') return Promise.resolve({ salonIds: [] });
    if (path === 'cities') return Promise.resolve([{ id: 'city-1', name: 'Hajipur', slug: 'hajipur', countryCode: 'IN' }]);
    if (path.startsWith('salons?lat=')) return Promise.resolve({ items: [], nextCursor: null });
    if (path.startsWith('salons?city=hajipur')) return Promise.resolve({ items: [unpinnedSalon], nextCursor: null });
    return Promise.resolve({ items: [], nextCursor: null });
  });
  await render();
  const before = searchCalls().length; // the tab loads salons on open
  await act(async () => tree.root.findAll((n: any) => n.props.testID === 'chip-near-me')[0].props.onPress());
  const calls = searchCalls().slice(before);
  expect(calls).toHaveLength(2);
  expect(calls[0]).toContain('lat=25.69');
  expect(calls[1]).toContain('city=hajipur');
  expect(calls[1]).toContain('countryCode=IN');
  expect(textOf(tree.root)).toContain('Distance unavailable (shop pin missing)');
});

it('opens salons straight away, and Filters opens a tabbed screen whose Clear all resets', async () => {
  mockedApi.mockImplementation((path: string) =>
    Promise.resolve(path === 'favorites/ids' ? { salonIds: [] } : { items: [salon], nextCursor: null }),
  );
  await render();
  // Never blank: the list loads on open, without a search tap.
  expect(searchCalls()[0]).toBe('salons?');
  expect(textOf(tree.root)).toContain('Sharp Gents');
  expect(tree.root.findAll((n: any) => n.props.testID === 'chip-filters' && typeof n.props.onPress === 'function')).toHaveLength(1);
  expect(filtersOpen()).toBe(false);
  await openFilters();
  const text = textOf(tree.root);
  for (const tab of ['[City / location]', '[Shop name]', '[More]']) expect(text).toContain(tab);
  const shopField = tree.root.findAll((n: any) => n.props.accessibilityLabel === 'Filter by shop' && typeof n.props.onChangeText === 'function')[0];
  await act(async () => shopField.props.onChangeText('Sharp'));
  await press('Show results');
  expect(searchCalls().at(-1)).toBe('salons?shopName=Sharp');
  expect(filtersOpen()).toBe(false);
  expect(filtersButton().props.accessibilityLabel).toBe('Filters (1)');
  await openFilters();
  await press('Clear all');
  expect(searchCalls().at(-1)).toBe('salons?');
  expect(filtersButton().props.accessibilityLabel).toBe('Filters');
}, 15000);

it('price line: a custom range beyond the ₹2000 scale is sent as typed', async () => {
  mockedApi.mockImplementation((path: string) =>
    Promise.resolve(path === 'favorites/ids' ? { salonIds: [] } : { items: [salon], nextCursor: null }),
  );
  await render();
  await openFilters();
  await typeCustom('price-custom-min', '2500');
  await typeCustom('price-custom-max', '6000');
  await submitCustom('price-custom-min');
  expect(searchCalls().at(-1)).toContain('priceMin=2500&priceMax=6000');
  expect(textOf(tree.root)).toContain('₹2,500 – ₹6,000');
}, 15000);

it('price line: rejects a minimum above the maximum without searching', async () => {
  mockedApi.mockImplementation((path: string) =>
    Promise.resolve(path === 'favorites/ids' ? { salonIds: [] } : { items: [salon], nextCursor: null }),
  );
  await render();
  await openFilters();
  const before = searchCalls().length;
  await typeCustom('price-custom-min', '900');
  await typeCustom('price-custom-max', '300');
  await submitCustom('price-custom-min');
  expect(searchCalls().length).toBe(before);
  expect(textOf(tree.root)).toContain('Min can’t be more than max');
}, 15000);

it('rating line: one accessibility step up commits a search for 1★', async () => {
  mockedApi.mockImplementation((path: string) =>
    Promise.resolve(path === 'favorites/ids' ? { salonIds: [] } : { items: [salon], nextCursor: null }),
  );
  await render();
  await openFilters();
  await act(async () => {
    byTestId('rating-scale-thumb-0', 'onAccessibilityAction').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  });
  expect(searchCalls().at(-1)).toContain('minRating=1');
}, 15000);
