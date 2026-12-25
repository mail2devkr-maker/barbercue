import { Language, type MorningReportDto } from '@barbercue/shared';
import {
  MorningReportService,
  nextReportAt,
  worthSending,
} from './morning-report.service';

const IST = 'Asia/Kolkata';
/** Friday 25 December 2026, at an hour of the shop's clock. */
const at = (time: string, day = '2026-12-25') =>
  new Date(`${day}T${time}:00+05:30`);

const salon = {
  id: 's1',
  name: 'Studio 360',
  currency: 'INR',
  timezone: IST,
  lat: 25.6,
  lng: 85.2,
  morningReportDate: null as string | null,
  ownerUserId: 'o1',
  owner: { preferredLanguage: Language.EN as Language | null },
  city: { countryCode: 'IN' },
};

function setup(over: Record<string, unknown> = {}, shops = [salon]) {
  const counts = {
    bookings: [{ slotStart: at('10:30') }, { slotStart: at('07:30') }],
    queueVisits: 4,
    bookedVisits: 1,
    openVisits: 2,
    payments: [
      { kind: 'PAYMENT', _sum: { amount: '1500.50' } },
      { kind: 'REFUND', _sum: { amount: '300.50' } },
    ],
    everPaid: { id: 'p1' } as { id: string } | null,
    unpaid: 0,
    photos: 5,
    offers: 1,
    winBack: 6,
    allowed: true,
    ...over,
  };
  const prisma = {
    salon: {
      findMany: jest.fn().mockResolvedValue(shops),
      findUniqueOrThrow: jest.fn().mockResolvedValue(shops[0]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    booking: {
      findMany: jest.fn().mockResolvedValue(counts.bookings),
      count: jest.fn(({ where }: { where: { status: string } }) =>
        Promise.resolve(
          where.status === 'COMPLETED'
            ? counts.bookedVisits
            : counts.openVisits,
        ),
      ),
    },
    queueEntry: { count: jest.fn().mockResolvedValue(counts.queueVisits) },
    invoicePayment: {
      groupBy: jest.fn().mockResolvedValue(counts.payments),
      findFirst: jest.fn().mockResolvedValue(counts.everPaid),
    },
    photo: { count: jest.fn().mockResolvedValue(counts.photos) },
    offer: { count: jest.fn().mockResolvedValue(counts.offers) },
    $queryRaw: jest.fn().mockResolvedValue([{ cnt: counts.unpaid }]),
  };
  const push = {
    isPushAllowed: jest.fn().mockResolvedValue(counts.allowed),
    dispatchToUser: jest.fn().mockResolvedValue(undefined),
  };
  const access = { assertOwnerAccess: jest.fn().mockResolvedValue(undefined) };
  const service = new MorningReportService(
    prisma as never,
    access as never,
    { waiting: jest.fn().mockResolvedValue(counts.winBack) } as never,
    push as never,
  );
  const message = () =>
    push.dispatchToUser.mock.calls.map(
      ([, m]: [string, { title: string; body: string }]) =>
        `${m.title} | ${m.body}`,
    );
  return { service, prisma, push, access, message };
}

describe('when the morning report is due', () => {
  it('is 8 in the morning on the shop’s own clock, once a day, and not after 11', () => {
    expect(nextReportAt(null, IST, at('05:00'))).toEqual(at('08:00'));
    const nine = at('09:10');
    expect(nextReportAt(null, IST, nine)).toBe(nine);
    expect(nextReportAt('2026-12-24', IST, nine)).toBe(nine);
    expect(nextReportAt('2026-12-25', IST, nine)).toEqual(
      at('08:00', '2026-12-26'),
    );
    expect(nextReportAt(null, IST, at('11:00'))).toEqual(
      at('08:00', '2026-12-26'),
    );
    expect(nextReportAt(null, 'America/New_York', at('09:10'))).toEqual(
      new Date('2026-12-25T13:00:00Z'),
    );
  });

  it('plans for the earliest shop', async () => {
    const { service } = setup({}, [
      { ...salon, morningReportDate: '2026-12-25' },
      { ...salon, id: 's2' },
    ]);
    expect(await service.findNextDueAt(at('06:00'))).toEqual(at('08:00'));
    expect(await setup({}, []).service.findNextDueAt()).toBeNull();
  });
});

describe('which mornings are worth a message', () => {
  const report = (more: Partial<MorningReportDto>): MorningReportDto => ({
    salonId: 's1',
    salonName: 'Studio 360',
    currency: 'INR',
    date: '2026-12-25',
    today: { bookings: 0, firstAt: null, timezone: IST },
    yesterday: { customers: 0, earnings: null },
    tasks: [{ task: 'offer', count: 0 }],
    ...more,
  });
  it('is every morning for a busy shop and only Mondays for a quiet one', () => {
    expect(worthSending(report({}))).toBe(false);
    expect(worthSending(report({ date: '2026-12-28' }))).toBe(true);
    expect(worthSending(report({ date: '2026-12-28', tasks: [] }))).toBe(false);
    expect(
      worthSending(
        report({ today: { bookings: 1, firstAt: null, timezone: IST } }),
      ),
    ).toBe(true);
    expect(
      worthSending(report({ yesterday: { customers: 1, earnings: 0 } })),
    ).toBe(true);
    expect(
      worthSending(report({ tasks: [{ task: 'visit_checks', count: 1 }] })),
    ).toBe(true);
  });
});

describe('the report', () => {
  it('counts yesterday by the shop’s calendar and takes refunds off the earnings', async () => {
    jest.useFakeTimers().setSystemTime(at('08:00'));
    try {
      const { service, prisma, access } = setup();
      const report = await service.get('o1', 's1');
      expect(access.assertOwnerAccess).toHaveBeenCalledWith('o1', 's1');
      expect(report).toMatchObject({
        date: '2026-12-25',
        today: { bookings: 2, firstAt: at('10:30').toISOString() },
        yesterday: { customers: 5, earnings: 1200 },
        tasks: [
          { task: 'visit_checks', count: 2 },
          { task: 'win_back', count: 6 },
        ],
      });
      expect(prisma.queueEntry.count).toHaveBeenCalledWith({
        where: expect.objectContaining({
          serviceCompletedAt: {
            gte: at('00:00', '2026-12-24'),
            lt: at('00:00'),
          },
        }),
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('says nothing about earnings to a shop that never recorded a payment, and lists what is missing', async () => {
    const { service } = setup(
      {
        bookings: [],
        payments: [],
        everPaid: null,
        openVisits: 0,
        winBack: 0,
        photos: 1,
        offers: 0,
        unpaid: 3,
      },
      [{ ...salon, lat: null as never }],
    );
    const report = await service.get('o1', 's1');
    expect(report.yesterday.earnings).toBeNull();
    expect(report.tasks.map((t) => t.task)).toEqual([
      'location',
      'unpaid',
      'photos',
      'offer',
      'share',
    ]);
  });
});

describe('the message in the morning', () => {
  it('names the numbers and the first two things to do', async () => {
    const { service, message, prisma, push } = setup();
    expect(await service.sendDue(at('08:00'))).toBe(1);
    expect(message()).toEqual([
      'Studio 360: 2 bookings today | First at 10:30 am. Yesterday: 5 customers, ₹1,200. To do: Close 2 past bookings, Call back 6 old customers.',
    ]);
    expect(prisma.salon.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', morningReportDate: null },
      data: { morningReportDate: '2026-12-25' },
    });
    expect(push.isPushAllowed).toHaveBeenCalledWith('o1', 'REMINDERS');
  });

  it('is written in the owner’s language', async () => {
    const { service, message } = setup({}, [
      { ...salon, owner: { preferredLanguage: Language.HINGLISH } },
    ]);
    await service.sendDue(at('08:00'));
    expect(message()[0]).toContain('₹1,200');
    expect(message()[0]).not.toMatch(/[ऀ-ॿ]/);
  });

  it('is not sent twice, not before its time, and not to an owner who switched reminders off', async () => {
    const early = setup();
    expect(await early.service.sendDue(at('07:59'))).toBe(0);
    expect(early.prisma.salon.updateMany).not.toHaveBeenCalled();

    const other = setup();
    other.prisma.salon.updateMany.mockResolvedValue({ count: 0 });
    expect(await other.service.sendDue(at('08:00'))).toBe(0);
    expect(other.push.dispatchToUser).not.toHaveBeenCalled();

    const off = setup({ allowed: false });
    expect(await off.service.sendDue(at('08:00'))).toBe(0);
    expect(off.prisma.salon.updateMany).toHaveBeenCalled();
    expect(off.push.dispatchToUser).not.toHaveBeenCalled();
  });

  it('reaches the other shops when one of them fails', async () => {
    const { service, prisma, push } = setup({}, [
      salon,
      { ...salon, id: 's2', ownerUserId: 'o2' },
    ]);
    prisma.photo.count.mockRejectedValueOnce(new Error('database away'));
    expect(await service.sendDue(at('08:00'))).toBe(1);
    expect(push.dispatchToUser.mock.calls[0][0]).toBe('o2');
  });
});
