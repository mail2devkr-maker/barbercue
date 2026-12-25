import { Language, type AvailabilitySlotDto } from '@barbercue/shared';
import { SlotWaitsService, openedSlot } from './slot-waits.service';

/** Friday 25 December 2026 on the shop's clock. */
const at = (time: string, day = '2026-12-25') =>
  new Date(`${day}T${time}:00+05:30`);
const slot = (
  from: string,
  to: string,
  available = true,
): AvailabilitySlotDto => ({
  slotStart: at(from).toISOString(),
  slotEnd: at(to).toISOString(),
  available,
  state: available ? 'AVAILABLE' : 'OCCUPIED',
});
const SERVICE = 'c0a8012e-0000-4000-8000-000000000001';
const freed = {
  salonId: 's1',
  slotStart: at('16:30'),
  slotEnd: at('17:00'),
  customerId: 'gave-up',
};
const now = at('09:00');
const wait = (customerId: string, over: Record<string, unknown> = {}) => ({
  id: `w-${customerId}`,
  day: '2026-12-25',
  serviceIds: [SERVICE],
  staffId: null,
  customerId,
  toldCount: 0,
  knownStarts: [] as Date[],
  customer: { preferredLanguage: Language.EN },
  ...over,
});

function setup(
  waiting: ReturnType<typeof wait>[],
  slots: AvailabilitySlotDto[] = [slot('16:30', '17:00')],
) {
  const prisma = {
    salon: {
      findUnique: jest.fn().mockResolvedValue({
        name: 'Studio 360',
        slug: 'studio-360',
        bookingsPaused: false,
        city: { slug: 'hajipur', countryCode: 'IN' },
      }),
    },
    slotWait: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue(waiting),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(0),
      upsert: jest.fn(({ create }: { create: Record<string, unknown> }) =>
        Promise.resolve({ id: 'w1', ...create }),
      ),
    },
  };
  const availability = {
    resolveTimeZoneOrThrow: jest.fn().mockResolvedValue('Asia/Kolkata'),
    getSalonTimeZone: jest.fn().mockResolvedValue('Asia/Kolkata'),
    getAvailability: jest.fn().mockResolvedValue(slots),
  };
  const bookings: {
    onTimeFreed?: (f: typeof freed) => void;
    onTimeTaken?: (t: Omit<typeof freed, 'slotEnd'>) => void;
  } = {};
  const notifications = { notify: jest.fn().mockResolvedValue(true) };
  const push = {
    isPushAllowed: jest.fn().mockResolvedValue(true),
    dispatchToUser: jest.fn().mockResolvedValue(undefined),
  };
  const service = new SlotWaitsService(
    prisma as never,
    availability as never,
    bookings as never,
    notifications as never,
    push as never,
  );
  const told = () =>
    notifications.notify.mock.calls.map(([user]: [string]) => user);
  return { service, prisma, availability, bookings, notifications, push, told };
}

describe('which time counts as opened', () => {
  it('is one that touches the freed booking and was not free before', () => {
    const slots = [
      slot('09:00', '09:30'),
      slot('16:15', '16:45', false),
      slot('16:30', '17:00'),
      slot('16:45', '17:15'),
    ];
    expect(openedSlot(slots, freed, [])?.slotStart).toBe(
      at('16:30').toISOString(),
    );
    expect(openedSlot(slots, freed, [at('16:30')])?.slotStart).toBe(
      at('16:45').toISOString(),
    );
    expect(openedSlot(slots, freed, [at('16:30'), at('16:45')])).toBeNull();
    expect(openedSlot([slot('17:00', '17:30')], freed, [])).toBeNull();
  });
});

describe('when a booked time is free again', () => {
  it('tells the waiting customers, with a link to the times of that day', async () => {
    const { service, notifications, push, prisma } = setup([wait('a')]);
    expect(await service.timeFreed(freed, now)).toBe(1);
    const path = `book/studio-360?country=in&city=hajipur&serviceId=${SERVICE}&date=2026-12-25`;
    expect(notifications.notify).toHaveBeenCalledWith(
      'a',
      'booking.time_open',
      expect.objectContaining({ salonId: 's1' }),
      path,
    );
    expect(push.dispatchToUser).toHaveBeenCalledWith(
      'a',
      expect.objectContaining({
        title: 'A time opened at Studio 360',
        body: '25 Dec, 4:30 pm is free now. The first to book gets it.',
        data: { type: 'booking.time_open', salonId: 's1', path },
        expiresAt: at('16:30'),
      }),
    );
    expect(prisma.slotWait.updateMany).toHaveBeenCalledWith({
      where: { id: 'w-a', toldCount: 0 },
      data: { toldCount: { increment: 1 }, knownStarts: { push: at('16:30') } },
    });
    const { where } = prisma.slotWait.findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where).toMatchObject({
      salonId: 's1',
      day: '2026-12-25',
      customerId: { not: 'gave-up' },
      toldCount: { lt: 3 },
    });
  });

  it('tells five at most, in the order they asked', async () => {
    const people = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const { service, told } = setup(people.map((p) => wait(p)));
    expect(await service.timeFreed(freed, now)).toBe(5);
    expect(told()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('says nothing when the time does not fit, the shop paused bookings, or it is already over', async () => {
    const full = setup([wait('a')], [slot('16:30', '17:00', false)]);
    expect(await full.service.timeFreed(freed, now)).toBe(0);
    const paused = setup([wait('a')]);
    paused.prisma.salon.findUnique.mockResolvedValue({ bookingsPaused: true });
    expect(await paused.service.timeFreed(freed, now)).toBe(0);
    const late = setup([wait('a')]);
    expect(await late.service.timeFreed(freed, at('17:00'))).toBe(0);
    expect([...full.told(), ...paused.told(), ...late.told()]).toEqual([]);
  });

  it('sends one message when two cancellations meet, and goes on when a service is gone', async () => {
    const { service, prisma, availability, told } = setup([
      wait('a'),
      wait('b'),
      wait('c'),
    ]);
    prisma.slotWait.updateMany.mockResolvedValueOnce({ count: 0 });
    availability.getAvailability
      .mockResolvedValueOnce([slot('16:30', '17:00')])
      .mockRejectedValueOnce(new Error('service not found'));
    expect(await service.timeFreed(freed, now)).toBe(1);
    expect(told()).toEqual(['c']);
  });

  it('keeps the phone quiet for someone who switched booking messages off', async () => {
    const { service, push } = setup([wait('a')]);
    push.isPushAllowed.mockResolvedValue(false);
    await service.timeFreed(freed, now);
    expect(push.dispatchToUser).not.toHaveBeenCalled();
  });

  it('takes someone who booked a time off the list of that day only', async () => {
    const { service, bookings, prisma } = setup([]);
    service.onModuleInit();
    bookings.onTimeTaken!({
      salonId: 's1',
      slotStart: at('16:30'),
      customerId: 'a',
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(prisma.slotWait.deleteMany).toHaveBeenCalledWith({
      where: { salonId: 's1', customerId: 'a', day: '2026-12-25' },
    });
  });

  it('never lets a failure reach the cancellation itself', async () => {
    const { service, bookings, prisma } = setup([]);
    service.onModuleInit();
    prisma.salon.findUnique.mockRejectedValue(new Error('database away'));
    expect(() =>
      bookings.onTimeFreed!({
        ...freed,
        slotStart: new Date(Date.now() + 3_600_000),
        slotEnd: new Date(Date.now() + 7_200_000),
      }),
    ).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
  });
});

describe('asking to be told', () => {
  const input = { salonId: 's1', date: '2026-12-26', serviceIds: [SERVICE] };
  beforeEach(() => jest.useFakeTimers().setSystemTime(now));
  afterEach(() => jest.useRealTimers());

  it('remembers what was free already', async () => {
    const { service, prisma } = setup(
      [],
      [slot('10:00', '10:30'), slot('16:30', '17:00', false)],
    );
    expect(await service.join('a', input)).toEqual({
      id: 'w1',
      date: '2026-12-26',
      serviceIds: [SERVICE],
      staffId: null,
    });
    const { create } = prisma.slotWait.upsert.mock.calls[0][0];
    expect(create).toMatchObject({ knownStarts: [at('10:00')] });
  });

  it('is refused for a day without times, a past day, and more than five days at once', async () => {
    await expect(setup([], []).service.join('a', input)).rejects.toThrow(
      /another day/,
    );
    await expect(
      setup([]).service.join('a', { ...input, date: '2026-12-24' }),
    ).rejects.toThrow(/another day/);
    const many = setup([]);
    many.prisma.slotWait.count.mockResolvedValue(5);
    await expect(many.service.join('a', input)).rejects.toThrow(/5 days/);
  });
});
