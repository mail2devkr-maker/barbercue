import type { PrismaService } from '../../prisma/prisma.service';
import type { SalonRequestsService } from '../salon-requests.service';
import {
  SrGooglePhotosService,
  sameSalonName,
} from '../sr-google-photos.service';

const SALON = {
  id: 's1',
  name: 'Iconic looks salon',
  addressLine: 'Shop 33, Noida',
  lat: 28.5,
  lng: 77.4,
};

function setup(
  kept: { placeId: string | null; checkedAt: Date } | null,
  allowed = true,
  own: object[] = [],
) {
  const upsert = jest.fn().mockResolvedValue({});
  const prisma = {
    srPhoto: { findMany: jest.fn().mockResolvedValue(own) },
    srGooglePlace: { findUnique: jest.fn().mockResolvedValue(kept), upsert },
    $executeRaw: jest.fn().mockResolvedValue(allowed ? 1 : 0),
  } as unknown as PrismaService;
  const requests = {
    listing: jest.fn().mockResolvedValue(SALON),
  } as unknown as SalonRequestsService;
  return { service: new SrGooglePhotosService(prisma, requests), upsert };
}

describe('Google photos of a salon', () => {
  const real = global.fetch;
  const fetchMock = jest.fn((url: string) => {
    const answer = url.endsWith(':searchText')
      ? {
          places: [
            { id: 'wrong', displayName: { text: 'New Looks Salon' } },
            { id: 'right', displayName: { text: 'Iconic Looks' } },
          ],
        }
      : url.includes('/media')
        ? { photoUri: `https://photos.example/${url.split('/')[7]}` }
        : {
            photos: ['a', 'b', 'c'].map((n) => ({
              name: `places/right/photos/${n}`,
              widthPx: 800,
              heightPx: 600,
              authorAttributions: [
                { displayName: 'Asha', uri: '//maps.example/asha' },
              ],
            })),
          };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(answer) });
  });
  beforeEach(() => {
    fetchMock.mockClear();
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.SALON_REQUESTS_GOOGLE_PHOTOS = 'true';
    process.env.GOOGLE_PLACES_API_KEY = 'test-key';
  });
  afterEach(() => {
    global.fetch = real;
    delete process.env.SALON_REQUESTS_GOOGLE_PHOTOS;
    delete process.env.GOOGLE_PLACES_API_KEY;
  });

  it('shows the salon’s real photos and asks Google nothing', async () => {
    const { service } = setup(null, true, [
      { url: 'https://photos.example/own.jpg', width: 800, height: 600 },
    ]);
    const all = await service.photos('s1', false);
    expect(all).toMatchObject({ own: true, more: 0 });
    expect(all.photos.map((p) => p.url)).toEqual([
      'https://photos.example/own.jpg',
    ]);
    expect((await service.photos('s1', true)).photos).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tells a namesake from another salon', () => {
    expect(sameSalonName('Iconic Looks', 'Iconic looks salon')).toBe(true);
    expect(sameSalonName('Vida Unisex Salon Vaishali', 'Vida Salon')).toBe(
      true,
    );
    expect(sameSalonName('New Looks Salon', 'Iconic looks salon')).toBe(false);
    expect(sameSalonName('Looks Salon', 'Iconic looks salon')).toBe(false);
    expect(sameSalonName('Beauty Parlour', 'Unisex Salon')).toBe(false);
    expect(sameSalonName('', '')).toBe(false);
  });

  it('keeps only the place id and gives one photo with its author, then the rest', async () => {
    const { service, upsert } = setup(null);
    expect(await service.photos('s1', false)).toEqual({
      photos: [
        {
          url: 'https://photos.example/a',
          width: 800,
          height: 600,
          author: 'Asha',
          authorUrl: 'https://maps.example/asha',
        },
      ],
      more: 2,
    });
    const saved = upsert.mock.calls[0][0].create;
    expect(Object.keys(saved).sort()).toEqual([
      'checkedAt',
      'placeId',
      'prospectId',
    ]);
    expect(saved.placeId).toBe('right');
    const rest = await setup({
      placeId: 'right',
      checkedAt: new Date(),
    }).service.photos('s1', true);
    expect([rest.photos.length, rest.more]).toEqual([2, 0]);
    // The key travels in a header, never in an address.
    expect(fetchMock.mock.calls.some(([u]) => u.includes('test-key'))).toBe(
      false,
    );
  });

  it('asks Google nothing when off, over the daily limit or not found lately', async () => {
    const none = { photos: [], more: 0 };
    expect(await setup(null, false).service.photos('s1', false)).toEqual(none);
    expect(
      await setup({ placeId: null, checkedAt: new Date() }).service.photos(
        's1',
        false,
      ),
    ).toEqual(none);
    process.env.SALON_REQUESTS_GOOGLE_PHOTOS = 'false';
    expect(await setup(null).service.photos('s1', false)).toEqual(none);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the page without photos when Google fails', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: false, status: 403 }) as typeof fetch;
    expect(await setup(null).service.photos('s1', false)).toEqual({
      photos: [],
      more: 0,
    });
  });
});
