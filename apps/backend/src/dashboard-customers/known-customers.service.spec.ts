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
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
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
  });
});
