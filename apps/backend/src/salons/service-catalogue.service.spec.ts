import { ServiceCatalogueService } from './service-catalogue.service';

type Row = { id: string; salonId: string; name: string; price: number; durationMinutes?: number; category?: string | null; type?: string };

function build(rows: Row[], visits: Array<[string, number]> = []) {
  const prisma = {
    service: {
      findMany: jest.fn().mockResolvedValue(
        rows.map(({ type, ...r }) => ({
          durationMinutes: 30, category: null, subcategory: null, ...r,
          salon: { salonType: type ?? 'UNISEX', salonTypeConfirmed: !!type },
        })),
      ),
    },
  };
  const popularity = { countVisits: jest.fn().mockResolvedValue(new Map(visits)) };
  const salons = { listItemsByIds: jest.fn(async (ids: string[]) => ids.map((id) => ({ id, name: id }))) };
  return { prisma, popularity, salons, service: new ServiceCatalogueService(prisma as never, popularity as never, salons as never) };
}

const rows: Row[] = [
  { id: 'a1', salonId: 'a', name: 'Gents Haircut', price: 200, durationMinutes: 30 },
  { id: 'a2', salonId: 'a', name: 'Gold Facial', price: 1500, durationMinutes: 60 },
  { id: 'b1', salonId: 'b', name: 'Haircut (Men)', price: 150, durationMinutes: 45 },
  { id: 'c1', salonId: 'c', name: "Women's Haircut", price: 90 },
  { id: 'd1', salonId: 'd', name: 'Hair Cut', price: 99.5, type: 'GENTS' },
  { id: 'e1', salonId: 'e', name: 'Haircut', price: 120 },
];

describe('ServiceCatalogueService', () => {
  it('merges the same service across salons with its real price and duration span', async () => {
    const { items } = await build(rows).service.getCatalogue({ countryCode: 'IN', city: 'patna' });
    expect(items.find((i) => i.key === 'MEN:haircut')).toMatchObject({ priceMin: 99.5, priceMax: 200, durationMin: 30, durationMax: 45, salonCount: 3, gender: 'MEN' });
    expect(items.find((i) => i.key === 'WOMEN:haircut')).toMatchObject({ priceMin: 90, salonCount: 1 });
    expect(items.find((i) => i.key === 'UNISEX:haircut')).toMatchObject({ salonCount: 1 });
  });

  it('only reads ACTIVE salons in the requested scope', async () => {
    const { prisma, popularity, service } = build([]);
    await expect(service.getCatalogue({ countryCode: 'IN', city: 'patna' })).resolves.toMatchObject({ items: [], popularKeys: [] });
    const scope = { status: 'ACTIVE', city: { countryCode: 'IN', slug: 'patna' } };
    expect(prisma.service.findMany.mock.calls[0][0].where).toEqual({ isActive: true, salon: scope });
    expect(popularity.countVisits).toHaveBeenCalledWith(scope);
  });

  it('ranks popularity over every salon that offers the service', async () => {
    const { popularKeys } = await build(rows, [['a1', 2], ['b1', 1], ['a2', 2]]).service.getCatalogue({ countryCode: 'IN' });
    expect(popularKeys).toEqual(['MEN:haircut']);
  });

  it("returns salons with their own services: complete matches first, then the lowest real total", async () => {
    const { items } = await build(rows).service.findSalons({ countryCode: 'IN', keys: ['MEN:haircut', 'UNISEX:goldfacial'] });
    expect(items.map((i) => i.salon.id)).toEqual(['a', 'd', 'e', 'b']);
    expect(items[0]).toMatchObject({ missingKeys: [], totalPrice: 1700, totalMinutes: 90 });
    expect(items[0].services.map((s) => s.name)).toEqual(['Gents Haircut', 'Gold Facial']);
    expect(items[1]).toMatchObject({ missingKeys: ['UNISEX:goldfacial'], totalPrice: 99.5 });
  });

  it('never offers a women-only service for a men choice', async () => {
    const { items } = await build(rows).service.findSalons({ countryCode: 'IN', keys: ['MEN:haircut'] });
    expect(items.some((i) => i.salon.id === 'c')).toBe(false);
  });

  it('prefers the exact audience and lists one service once when it answers two choices', async () => {
    const { items } = await build([
      { id: 'x1', salonId: 'x', name: 'Haircut', price: 50 },
      { id: 'x2', salonId: 'x', name: 'Gents Haircut', price: 80 },
      { id: 'y1', salonId: 'y', name: 'Haircut', price: 60 },
    ]).service.findSalons({ countryCode: 'IN', keys: ['MEN:haircut', 'UNISEX:haircut'] });
    expect(items.find((i) => i.salon.id === 'x')!.services.map((s) => s.id)).toEqual(['x2', 'x1']);
    expect(items.find((i) => i.salon.id === 'y')).toMatchObject({ totalPrice: 60, missingKeys: [] });
  });
});
