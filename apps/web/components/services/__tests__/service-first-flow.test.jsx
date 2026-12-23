import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { ServicesClient } from '../../../app/(customer)/account/services/ServicesClient';
import { ServiceSalonResults, salonServiceLinks, sortSalonMatches } from '../ServiceSalonResults';
import { apiFetch } from '../../../lib/api';

let mockParams = '';
const mockPush = jest.fn();
let mockCity = { name: 'Noida', slug: 'noida', countryCode: 'IN' };
jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }), useSearchParams: () => new URLSearchParams(mockParams) }));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children, ...props }) => <a {...props}>{children}</a> }));
jest.mock('../../../lib/customer-preferences', () => ({ useCustomerPrefs: () => ({ preferredCity: mockCity }) }));
jest.mock('../../ui/Button', () => ({ Button: ({ children, variant, fullWidth, ...props }) => <button {...props}>{children}</button> }));
jest.mock('../../ui/SalonImage', () => ({ SalonImage: () => null }));
jest.mock('../../editorial/EditorialImage', () => ({ EditorialImage: () => null }));
jest.mock('../../customer-dashboard/LiveQueueRecommended', () => ({ coordsIfAllowed: async () => null }));

const salon = (over = {}) => ({
  id: 's1', slug: 'royal', name: 'Royal Cuts', citySlug: 'noida', cityName: 'Noida', countryCode: 'IN', currency: 'INR', addressLine: 'Sector 18',
  lat: 28.5, lng: 77.3, distanceKm: null, ratingAverage: 4.5, ratingCount: 10, photoUrls: [], coverPhotoUrl: null, verified: false,
  isOpenNow: true, isClosedForToday: false, queuePaused: false, bookingsPaused: false, onlineBookingDiscountPercent: 0, offers: [], serviceOffers: [], services: [], ...over,
});
const service = (id, price = 200) => ({ key: `MEN:${id}`, id, name: `Service ${id}`, price, durationMinutes: 30 });
const match = (over = {}, salonOver = {}) => ({ salon: salon(salonOver), services: [service('a'), service('b', 100)], missingKeys: [], totalPrice: 300, totalMinutes: 60, ...over });
const catalogue = {
  items: [
    { key: 'MEN:a', name: 'Haircut', category: 'Hair', subcategory: null, gender: 'MEN', priceMin: 100, priceMax: 300, durationMin: 20, durationMax: 40, salonCount: 4 },
    { key: 'MEN:b', name: 'Beard Trim', category: 'Beard', subcategory: null, gender: 'MEN', priceMin: 50, priceMax: 50, durationMin: 10, durationMax: 10, salonCount: 2 },
  ],
  popularKeys: [], windowDays: 90,
};
const textOf = (node) => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
let tree;
const text = () => { const walk = (n) => (typeof n === 'string' ? n : Array.isArray(n) ? n.map(walk).join('') : n ? walk(n.children ?? []) : ''); return walk(tree.toJSON()); };
const hrefs = () => tree.root.findAllByType('a').map((a) => a.props.href);
const button = (label) => tree.root.findAllByType('button').find((b) => textOf(b).includes(label));
const mount = (node) => act(async () => { tree = TestRenderer.create(node); });
const results = (selected = [{ key: 'MEN:a', name: 'Haircut' }, { key: 'MEN:b', name: 'Beard Trim' }]) =>
  mount(<ServiceSalonResults scope="countryCode=IN&city=noida" place="Noida" selected={selected} onEdit={() => {}} />);

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window = { history: { replaceState: jest.fn() } };
  mockParams = ''; mockCity = { name: 'Noida', slug: 'noida', countryCode: 'IN' };
  mockPush.mockClear(); apiFetch.mockReset();
  apiFetch.mockImplementation(async (path) => (path.includes('service-catalogue') ? catalogue : { items: [match()] }));
});
afterEach(async () => { if (tree) await act(async () => tree.unmount()); tree = null; delete globalThis.window; });

describe('salon handoff', () => {
  it('hands the salon’s own service ids to both flows', () => {
    const links = salonServiceLinks(match());
    expect(links.book).toBe('/book/royal?city=noida&country=IN&serviceId=a%2Cb');
    expect(links.queue).toBe('/queue/royal?city=noida&country=IN&serviceId=a%2Cb');
  });

  it('sends an offer to booking only, never to the queue', () => {
    const links = salonServiceLinks(match({}, { serviceOffers: [{ serviceId: 'b', offerId: 'o1' }], offers: [{ id: 'o9' }] }));
    expect(links.book).toContain('offer=o1');
    expect(links.queue).not.toContain('offer');
  });

  it('keeps complete matches first whatever the sort', () => {
    const full = match({ totalPrice: 900 });
    const part = match({ totalPrice: 100, missingKeys: ['MEN:b'] }, { id: 's2' });
    expect(sortSalonMatches([part, full], 'price').map((m) => m.salon.id)).toEqual(['s1', 's2']);
  });
});

describe('ServiceSalonResults', () => {
  it('shows real prices, the total, and says which service a partial match lacks', async () => {
    apiFetch.mockResolvedValue({ items: [match(), match({ services: [service('a')], missingKeys: ['MEN:b'], totalPrice: 200 }, { id: 's2', slug: 'other', name: 'Other Salon' })] });
    await results();
    expect(text()).toContain('1 salon in Noida offers all 2 services');
    expect(text()).toContain('Offer some of your services');
    expect(text()).toContain('Beard TrimNot offered');
    expect(hrefs()).toEqual(expect.arrayContaining(['/queue/other?city=noida&country=IN&serviceId=a']));
  });

  it.each([
    ['queue paused', { queuePaused: true }, 'Queue paused', '/queue/', '/book/'],
    ['bookings paused', { bookingsPaused: true }, 'Bookings paused', '/book/', '/queue/'],
    ['closed now', { isOpenNow: false }, 'Queue closed', '/queue/', '/book/'],
  ])('offers only what the salon accepts: %s', async (_name, over, label, gone, kept) => {
    apiFetch.mockResolvedValue({ items: [match({}, over)] });
    await results();
    expect(text()).toContain(label);
    expect(hrefs().some((h) => h.startsWith(gone))).toBe(false);
    expect(hrefs().some((h) => h.startsWith(kept))).toBe(true);
  });

  it('explains the queue limit instead of dropping services', async () => {
    apiFetch.mockResolvedValue({ items: [match({ services: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => service(id)) })] });
    await results();
    expect(text()).toContain('Queue takes up to 6 services');
  });

  it('retries after a failure', async () => {
    apiFetch.mockRejectedValueOnce(new Error('offline'));
    await results();
    expect(text()).toContain('could not be loaded');
    await act(async () => button('Try again').props.onClick());
    expect(text()).toContain('Royal Cuts');
  });
});

describe('ServicesClient', () => {
  it('loads the customer’s own city and moves on with the chosen services in the URL', async () => {
    await mount(<ServicesClient />);
    expect(apiFetch.mock.calls[0][0]).toBe('salons/service-catalogue?countryCode=IN&city=noida');
    const card = tree.root.findAll((n) => n.type === 'button' && n.props.className === 'card')[0];
    await act(async () => card.props.onClick());
    await act(async () => button('Find Salons').props.onClick());
    expect(mockPush.mock.calls[0][0]).toMatch(/^\/account\/services\?services=MEN%3A[ab]&step=salons$/);
    expect(text()).toContain('₹');
  });

  it('opens straight on the salons from a link, dropping services nobody offers any more', async () => {
    mockParams = 'services=MEN:a,MEN:old&step=salons';
    await mount(<ServicesClient />);
    const call = apiFetch.mock.calls.map(([p]) => p).find((p) => p.includes('service-matches'));
    expect(new URLSearchParams(call.split('?')[1]).get('keys')).toBe('MEN:a');
    expect(text()).toContain('Royal Cuts');
  });

  it('works without a saved city', async () => {
    mockCity = null;
    await mount(<ServicesClient />);
    expect(apiFetch.mock.calls[0][0]).toBe('salons/service-catalogue?countryCode=IN');
    expect(text()).toContain('Set your city');
  });
});
