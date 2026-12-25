import {
  WinBackService,
  winBackPeople,
  type VisitorRow,
} from './win-back.service';

const NOW = new Date('2026-12-25T06:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const row = (over: Partial<VisitorRow> & { days?: number }): VisitorRow => {
  const { days = 45, ...rest } = over;
  return {
    customerId: 'c1',
    accountPhone: '+919876543210',
    givenPhone: null,
    name: 'Asha Rao',
    lastService: 'Haircut',
    lastSeen: ago(days),
    lastVisitAt: ago(days),
    visits: 2,
    optedOut: false,
    ...rest,
  };
};
const keys = (rows: VisitorRow[]) =>
  winBackPeople(rows, NOW).map((p) => p.key);

describe('winBackPeople', () => {
  it('lists a customer after a month and not before, and nobody after a year', () => {
    expect(keys([row({ days: 29 })])).toEqual([]);
    expect(keys([row({ days: 31 })])).toEqual(['c1']);
    expect(keys([row({ days: 364 })])).toEqual(['c1']);
    expect(keys([row({ days: 366 })])).toEqual([]);
  });

  it('leaves out someone with a coming appointment or an unanswered recent one', () => {
    expect(keys([row({ lastSeen: ago(-3) })])).toEqual([]);
    expect(keys([row({ lastSeen: ago(5) })])).toEqual([]);
  });

  it('leaves out someone who never finished a visit', () => {
    expect(keys([row({ lastVisitAt: null, visits: 0 })])).toEqual([]);
  });

  it('counts an account and a counter visit with the same phone as one person', () => {
    const guest = row({
      customerId: null,
      accountPhone: null,
      givenPhone: '98765 43210',
      days: 40,
      visits: 1,
    });
    expect(winBackPeople([row({}), guest], NOW)).toMatchObject([
      { key: 'c1', visits: 3, inApp: true, lastVisitAt: ago(40).toISOString() },
    ]);
    // Came to the counter last week without signing in: not away at all.
    expect(keys([row({}), { ...guest, lastSeen: ago(7) }])).toEqual([]);
    expect(keys([row({ optedOut: true }), guest])).toEqual([]);
  });

  it('someone without an account is reached by phone only; without a phone and account, not at all', () => {
    const guest = { customerId: null, accountPhone: null };
    expect(
      winBackPeople([row({ ...guest, givenPhone: '9123456789' })], NOW),
    ).toMatchObject([{ key: '+919123456789', inApp: false }]);
    expect(keys([row({ ...guest, givenPhone: '12' })])).toEqual([]);
  });

  it('the most recent visitors come first', () => {
    expect(
      keys([
        row({ customerId: 'old', accountPhone: null, days: 90 }),
        row({ customerId: 'new', accountPhone: null, days: 32 }),
      ]),
    ).toEqual(['new', 'old']);
  });
});

function setup(rows: VisitorRow[], asked: string[] = [], status = 'ACTIVE') {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue(rows),
    $executeRaw: jest.fn().mockResolvedValue(1),
    $transaction: jest.fn((run: (t: typeof tx) => unknown) => run(tx)),
    salon: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        name: 'Studio 360',
        slug: 'studio-360',
        status,
        city: { slug: 'hajipur', countryCode: 'IN' },
      }),
    },
    salonCustomerInvite: {
      findMany: jest
        .fn()
        .mockResolvedValue(
          asked.map((person) => ({ person, invitedAt: ago(3) })),
        ),
    },
    user: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'c1', preferredLanguage: 'HI' }]),
    },
  };
  const access = { assertOwnerAccess: jest.fn().mockResolvedValue(undefined) };
  const notifications = { notifyInTransaction: jest.fn().mockResolvedValue(true) };
  const push = { dispatchToUser: jest.fn().mockResolvedValue(undefined) };
  const service = new WinBackService(
    prisma as never,
    access as never,
    notifications as never,
    push as never,
  );
  return { prisma, tx, access, notifications, push, service };
}

describe('WinBackService', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] }));
  afterEach(() => jest.useRealTimers());
  const settle = () => new Promise((r) => setImmediate(r));
  const guest = row({
    customerId: null,
    accountPhone: null,
    givenPhone: '9123456789',
  });

  it('sends one message in the app and on the phone, in the customer language, with the booking link', async () => {
    const { service, notifications, push, tx } = setup([row({}), guest]);
    await expect(service.send('owner', 'salon')).resolves.toEqual({ sent: 1 });
    await settle();
    expect(notifications.notifyInTransaction).toHaveBeenCalledWith(
      tx,
      'c1',
      'shop.win_back',
      expect.objectContaining({ salonId: 'salon', serviceName: 'Studio 360' }),
      'book/studio-360?country=in&city=hajipur',
    );
    expect(push.dispatchToUser).toHaveBeenCalledTimes(1);
    const [to, message] = push.dispatchToUser.mock.calls[0] as [
      string,
      { title: string; body: string; data: Record<string, unknown> },
    ];
    expect(to).toBe('c1');
    expect(message.title).toBe('Studio 360');
    expect(message.body).toMatch(/[ऀ-ॿ]/);
    expect(message.data).toMatchObject({
      type: 'shop.win_back',
      path: 'book/studio-360?country=in&city=hajipur',
    });
  });

  it('does not ask the same person twice in a month, also when pressed twice at once', async () => {
    const asked = setup([row({})], ['c1']);
    await expect(asked.service.send('owner', 'salon')).resolves.toEqual({
      sent: 0,
    });
    const race = setup([row({})]);
    race.tx.$executeRaw.mockResolvedValue(0);
    await expect(race.service.send('owner', 'salon')).resolves.toEqual({
      sent: 0,
    });
    await settle();
    expect(race.notifications.notifyInTransaction).not.toHaveBeenCalled();
    expect(race.push.dispatchToUser).not.toHaveBeenCalled();
  });

  it('sends nothing for a shop customers cannot open', async () => {
    const { service, prisma } = setup([row({})], [], 'PENDING');
    await expect(service.send('owner', 'salon')).rejects.toMatchObject({
      status: 409,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('shows the list with who was asked, and marks a WhatsApp message only for someone on it', async () => {
    const { service, prisma } = setup([row({}), guest], ['+919123456789']);
    await expect(service.list('owner', 'salon')).resolves.toMatchObject({
      total: 2,
      canNotify: 1,
    });
    await service.markInvited('owner', 'salon', '+919123456789');
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    await expect(
      service.markInvited('owner', 'salon', 'somebody-else'),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('checks shop ownership first', async () => {
    const { service, access, prisma } = setup([row({})]);
    access.assertOwnerAccess.mockRejectedValue(new Error('denied'));
    await expect(service.list('x', 'salon')).rejects.toThrow('denied');
    await expect(service.send('x', 'salon')).rejects.toThrow('denied');
    await expect(service.markInvited('x', 'salon', 'c1')).rejects.toThrow(
      'denied',
    );
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
