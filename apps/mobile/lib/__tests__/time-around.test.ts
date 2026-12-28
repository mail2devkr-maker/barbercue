import { apiFetch } from '../api';
import { findAround } from '../../time/data';
import { spotOf } from '../../time/cards';

jest.mock('../api', () => ({ ...jest.requireActual('../api'), apiFetch: jest.fn() }));
jest.mock('../nearby-city-fallback', () => ({ ...jest.requireActual('../nearby-city-fallback'), findCityForDeviceLocation: jest.fn(async () => null), getViewerCoordinatesIfAllowed: jest.fn(async () => null) }));

const api = apiFetch as jest.Mock;
const here = { kind: 'gps', label: 'Noida', coords: { lat: 28.57, lng: 77.36 } } as const;
const city = { kind: 'city', city: { id: 'x', name: 'Greater Noida', slug: 'greater-noida', countryCode: 'IN', state: '' } } as const;
const asked = () => api.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('salon-requests/'));

beforeEach(() => { api.mockReset(); api.mockImplementation(async (url: string) => (url.startsWith('salon-requests/') ? [{ id: 'n1' }] : { items: [], nextCursor: null })); });

describe('one list with the salons that have not joined', () => {
  it('asks for both kinds around the phone, or in the chosen city', async () => {
    expect((await findAround({}, here)).others).toHaveLength(1);
    await findAround({ shopName: 'looks' }, city);
    expect(asked()).toEqual(['salon-requests/salons?lat=28.57&lng=77.36&limit=200', 'salon-requests/salons?city=greater%20noida&q=looks&limit=200']);
    expect(String(api.mock.calls.find((c) => !String(c[0]).startsWith('salon-requests/'))![0])).toContain('withUnpinned=true');
  });
  it('asks only for partners when a filter needs facts we do not have about the others', async () => {
    for (const wish of [{ priceMax: 300 }, { minRating: 4 }, { salonType: 'LADIES' as const }, { offersOnly: true }]) expect((await findAround(wish, here)).others).toEqual([]);
    expect(asked()).toEqual([]);
  });
  it('still shows the partners when the other list fails', async () => {
    api.mockImplementation(async (url: string) => { if (url.startsWith('salon-requests/')) throw new Error('off'); return { items: [], nextCursor: null }; });
    await expect(findAround({}, here)).resolves.toEqual({ partners: [], others: [] });
  });
  it('adds the area to an address that is only a number', () => {
    expect(spotOf({ addressLine: '44', locality: 'Pari Chowk', city: 'Greater Noida' })).toBe('44, Pari Chowk, Greater Noida');
    expect(spotOf({ addressLine: 'Omaxe NRI City Centre', locality: null, city: 'Greater Noida' })).toBe('Omaxe NRI City Centre');
  });
});
