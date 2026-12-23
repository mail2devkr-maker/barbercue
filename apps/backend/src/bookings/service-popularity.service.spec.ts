import { ServicePopularityService } from './service-popularity.service';

const row = (serviceId: string | null, n: number) => ({ serviceId, _count: { _all: n } });

function build(booked: unknown[], joined: unknown[], addOns: unknown[], active: string[]) {
  const prisma = {
    bookingService: { groupBy: jest.fn().mockResolvedValue(booked) },
    queueEntry: { groupBy: jest.fn().mockResolvedValue(joined) },
    queueEntryAddOn: { groupBy: jest.fn().mockResolvedValue(addOns) },
    service: { findMany: jest.fn().mockResolvedValue(active.map((id) => ({ id }))) },
  };
  return { prisma, service: new ServicePopularityService(prisma as never) };
}

describe('ServicePopularityService', () => {
  it('adds appointments, walk-ins and walk-in add-ons, most first, without publishing counts', async () => {
    const { service } = build([row('cut', 2), row('spa', 3)], [row('cut', 4)], [row('spa', 1), row('wax', 2)], ['cut', 'spa', 'wax']);
    // wax has only two visits: below the minimum, so it is not called popular.
    await expect(service.popularForSalon('s1')).resolves.toEqual({ serviceIds: ['cut', 'spa'], windowDays: 90 });
  });

  it('leaves out services the salon no longer offers and is empty without history', async () => {
    await expect(build([row('old', 9)], [], [], ['cut']).service.popularForSalon('s1')).resolves.toMatchObject({ serviceIds: [] });
    await expect(build([], [], [], ['cut']).service.popularForSalon('s1')).resolves.toMatchObject({ serviceIds: [] });
  });

  it('ignores cancelled visits and does not count a checked-in appointment twice', async () => {
    const { prisma, service } = build([], [], [], []);
    await service.popularForSalon('s1');
    expect(prisma.bookingService.groupBy.mock.calls[0][0].where.booking.status.notIn).toEqual(['CANCELLED', 'NO_SHOW', 'EXPIRED']);
    const queueWhere = prisma.queueEntry.groupBy.mock.calls[0][0].where;
    expect(queueWhere).toMatchObject({ bookingId: null, salon: { id: 's1' }, status: { notIn: ['CANCELLED', 'NO_SHOW', 'EXPIRED'] } });
    expect(prisma.queueEntryAddOn.groupBy.mock.calls[0][0].where.queueEntry).toMatchObject({ bookingId: null });
  });
});
