import { ComingRemindersService } from './coming-reminders.service';

const NOON = new Date('2026-12-25T06:30:00.000Z'); // 12:00 in India
const NIGHT = new Date('2026-12-25T23:30:00.000Z'); // 05:00 in India

function booking(slotStart: Date, overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    customerId: 'c1',
    salonId: 's1',
    slotStart,
    customerComingAt: null,
    salon: {
      name: 'Demo Salon',
      timezone: 'Asia/Kolkata',
      city: { countryCode: 'IN' },
    },
    customer: { preferredLanguage: 'ENGLISH' },
    serviceId: 'sv1',
    service: { name: 'Haircut', durationMinutes: 30, price: 200 },
    services: [
      {
        serviceId: 'sv1',
        serviceName: 'Haircut',
        durationMinutes: 30,
        price: 200,
      },
    ],
    ...overrides,
  };
}

describe('ComingRemindersService', () => {
  const tx = { booking: { updateMany: jest.fn() } };
  const prisma = {
    booking: { findMany: jest.fn(), findFirst: jest.fn() },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const notifications = { notifyInTransaction: jest.fn() };
  const push = { isPushAllowed: jest.fn(), dispatchToUser: jest.fn() };
  let service: ComingRemindersService;

  beforeEach(() => {
    jest.clearAllMocks();
    tx.booking.updateMany.mockResolvedValue({ count: 1 });
    prisma.booking.findMany.mockResolvedValue([]);
    push.isPushAllowed.mockResolvedValue(true);
    service = new ComingRemindersService(
      prisma as never,
      notifications as never,
      push as never,
    );
  });

  it('a day before: says tomorrow, the time on the shop clock, and asks', async () => {
    prisma.booking.findMany.mockResolvedValueOnce([
      booking(new Date('2026-12-26T06:15:00.000Z')),
    ]);
    await expect(service.sendDue(NOON)).resolves.toBe(1);
    expect(tx.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { dayReminderSentAt: NOON } }),
    );
    expect(notifications.notifyInTransaction).toHaveBeenCalledWith(
      tx,
      'c1',
      'booking.reminder',
      expect.objectContaining({ bookingId: 'b1' }),
      'account/bookings#booking-b1',
    );
    expect(push.dispatchToUser).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({
        title: 'Your appointment is tomorrow',
        body: 'Haircut at Demo Salon, 11:45 am. Are you coming?',
        categoryId: 'booking_coming',
        data: { type: 'booking.reminder', bookingId: 'b1', salonId: 's1' },
      }),
    );
  });

  it('two hours before: does not ask someone who already said yes', async () => {
    prisma.booking.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      booking(new Date('2026-12-25T08:30:00.000Z'), {
        customerComingAt: new Date('2026-12-24T08:00:00.000Z'),
      }),
    ]);
    await expect(service.sendDue(NOON)).resolves.toBe(1);
    const [, message] = push.dispatchToUser.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(message.title).toBe('Your appointment is today');
    expect(message.body).toBe('Haircut at Demo Salon, 2:00 pm.');
    expect(message).not.toHaveProperty('categoryId');
  });

  it('wakes nobody at night, and does not look at that reminder again', async () => {
    prisma.booking.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([booking(new Date('2026-12-26T01:30:00.000Z'))]);
    await expect(service.sendDue(NIGHT)).resolves.toBe(0);
    expect(tx.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { soonReminderSentAt: NIGHT } }),
    );
    expect(notifications.notifyInTransaction).not.toHaveBeenCalled();
    expect(push.dispatchToUser).not.toHaveBeenCalled();
  });

  it('a second server that lost the claim sends nothing', async () => {
    prisma.booking.findMany.mockResolvedValueOnce([
      booking(new Date('2026-12-26T06:15:00.000Z')),
    ]);
    tx.booking.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.sendDue(NOON)).resolves.toBe(0);
    expect(push.dispatchToUser).not.toHaveBeenCalled();
  });

  it('keeps the note in the app when the customer switched pushes off', async () => {
    prisma.booking.findMany.mockResolvedValueOnce([
      booking(new Date('2026-12-26T06:15:00.000Z')),
    ]);
    push.isPushAllowed.mockResolvedValue(false);
    await expect(service.sendDue(NOON)).resolves.toBe(1);
    expect(notifications.notifyInTransaction).toHaveBeenCalled();
    expect(push.dispatchToUser).not.toHaveBeenCalled();
  });

  it('sleeps until the earlier of the two next reminders', async () => {
    prisma.booking.findFirst
      .mockResolvedValueOnce({ slotStart: new Date('2026-12-27T06:30:00.000Z') })
      .mockResolvedValueOnce({
        slotStart: new Date('2026-12-25T10:30:00.000Z'),
      });
    await expect(service.findNextDueAt(NOON)).resolves.toEqual(
      new Date('2026-12-25T08:30:00.000Z'),
    );
    prisma.booking.findFirst.mockResolvedValue(null);
    await expect(service.findNextDueAt(NOON)).resolves.toBeNull();
  });

  it('never looks at an appointment without an account, for the timer as for the sweep', async () => {
    prisma.booking.findFirst.mockResolvedValue(null);
    await service.findNextDueAt(NOON);
    await service.sendDue(NOON);
    for (const [args] of prisma.booking.findFirst.mock.calls as [
      { where: { customerId: unknown } },
    ][])
      expect(args.where.customerId).toEqual({ not: null });
    for (const [args] of prisma.booking.findMany.mock.calls as [
      { where: { AND: { customerId: unknown }[] } },
    ][])
      expect(args.where.AND[0].customerId).toEqual({ not: null });
  });
});
