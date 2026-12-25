import { KnownCustomersService } from './known-customers.service';

function setup(onList: string[] = [], current = onList.length) {
  const prisma = {
    salonKnownCustomer: {
      count: jest.fn().mockResolvedValue(current),
      findMany: jest
        .fn()
        .mockResolvedValue(onList.map((phone) => ({ phone }))),
      createMany: jest
        .fn()
        .mockImplementation(({ data }: { data: unknown[] }) =>
          Promise.resolve({ count: data.length }),
        ),
      findFirst: jest.fn().mockResolvedValue({ phone: '+919876543210' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    salonCustomerInvite: {
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    $executeRaw: jest.fn().mockResolvedValue(1),
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const access = { assertOwnerAccess: jest.fn().mockResolvedValue('OWNER') };
  return {
    prisma,
    access,
    service: new KnownCustomersService(prisma as never, access as never),
  };
}

const contacts = [
  { phone: '98765 43210', name: 'Asha  Rao' },
  { phone: '+919876543210' },
  { phone: '09123456789' },
  { phone: 'not a number' },
];

describe('KnownCustomersService', () => {
  it('a check counts new, repeated, listed and invalid numbers and saves nothing', async () => {
    const { prisma, service } = setup(['+919123456789']);
    await expect(
      service.import('owner', 'salon', { contacts, save: false }),
    ).resolves.toEqual({
      saved: false,
      total: 4,
      added: 1,
      alreadyOnList: 1,
      repeatedInList: 1,
      invalid: [3],
    });
    expect(prisma.salonKnownCustomer.createMany).not.toHaveBeenCalled();
  });

  it('saving writes only the new, valid numbers for this shop', async () => {
    const { prisma, service } = setup(['+919123456789']);
    const result = await service.import('owner', 'salon', {
      contacts,
      save: true,
    });
    expect(result).toMatchObject({ saved: true, added: 1 });
    expect(prisma.salonKnownCustomer.createMany).toHaveBeenCalledWith({
      data: [{ salonId: 'salon', phone: '+919876543210', name: 'Asha Rao' }],
      skipDuplicates: true,
    });
  });

  it('refuses a list that would pass the shop limit', async () => {
    const { prisma, service } = setup([], 10_000);
    await expect(
      service.import('owner', 'salon', { contacts, save: true }),
    ).rejects.toMatchObject({ status: 422 });
    expect(prisma.salonKnownCustomer.createMany).not.toHaveBeenCalled();
  });

  it('checks shop ownership before every read or write, and removes only inside the shop', async () => {
    const { prisma, access, service } = setup();
    await service.remove('owner', 'salon', 'row-1');
    expect(prisma.salonKnownCustomer.deleteMany).toHaveBeenCalledWith({
      where: { id: 'row-1', salonId: 'salon' },
    });
    prisma.salonKnownCustomer.deleteMany.mockClear();
    access.assertOwnerAccess.mockRejectedValue(new Error('denied'));
    await expect(service.remove('x', 'salon', 'row-1')).rejects.toThrow('denied');
    await expect(
      service.list('x', 'salon', { offset: 0, limit: 20 }),
    ).rejects.toThrow('denied');
    await expect(
      service.import('x', 'salon', { contacts, save: true }),
    ).rejects.toThrow('denied');
    expect(prisma.salonKnownCustomer.deleteMany).not.toHaveBeenCalled();
    expect(prisma.salonKnownCustomer.findMany).not.toHaveBeenCalled();
    await expect(service.markInvited('x', 'salon', 'row-1')).rejects.toThrow(
      'denied',
    );
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('shows when a person on the list was last invited, and forgets it with the person', async () => {
    const { prisma, service } = setup();
    prisma.salonKnownCustomer.findMany.mockResolvedValue([
      { id: 'a', phone: '+919876543210', name: 'Asha' },
      { id: 'b', phone: '+919123456789', name: null },
    ]);
    prisma.salonCustomerInvite.findMany.mockResolvedValue([
      { person: '+919876543210', invitedAt: new Date('2026-12-20T05:00:00Z') },
    ]);
    const page = await service.list('owner', 'salon', { offset: 0, limit: 20 });
    expect(page.items.map((i) => i.invitedAt)).toEqual([
      '2026-12-20T05:00:00.000Z',
      null,
    ]);
    await service.remove('owner', 'salon', 'a');
    expect(prisma.salonCustomerInvite.deleteMany).toHaveBeenCalledWith({
      where: { salonId: 'salon', kind: 'JOIN', person: '+919876543210' },
    });
  });

  it('marks an invitation only for a person on this shop list', async () => {
    const { prisma, service } = setup();
    await expect(
      service.markInvited('owner', 'salon', 'a'),
    ).resolves.toMatchObject({ invitedAt: expect.any(String) as string });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    prisma.salonKnownCustomer.findFirst.mockResolvedValue(null as never);
    await expect(
      service.markInvited('owner', 'salon', 'gone'),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });
});
