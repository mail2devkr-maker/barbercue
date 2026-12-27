import { BookingStatus } from '@barbercue/shared';
import { VisitChecksService } from './visit-checks.service';

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000);

const POLICY = {
  noShowChargeType: 'FLAT',
  noShowChargeValue: 50,
  lateCancellationChargeType: 'FLAT',
  lateCancellationChargeValue: 0,
  freeCancellationWindowMinutes: 60,
  appointmentArrivalGraceMinutes: 10,
};

function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    salonId: 's1',
    customerId: 'c1',
    status: 'CONFIRMED',
    slotStart: ago(90),
    slotEnd: ago(60),
    visitCame: null,
    visitAnsweredAt: null,
    creditsRedeemedAmount: null,
    guestName: null,
    guestPhone: null,
    onlineBookingDiscountAmount: undefined,
    customer: { phone: '+919876543210' },
    preferredStaff: { displayName: 'Ravi' },
    queueEntries: [],
    reviews: [],
    invoices: [],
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
    salon: {
      currency: 'INR',
      noShowEnabled: false,
      ownerUserId: 'owner-1',
      timezone: 'Asia/Kolkata',
      city: { countryCode: 'IN' },
      owner: { preferredLanguage: 'ENGLISH' },
    },
    ...overrides,
  };
}

describe('VisitChecksService', () => {
  const tx = {
    booking: { updateMany: jest.fn(), findFirst: jest.fn() },
    platformShopSubsidyEntry: { updateMany: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma = {
    booking: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const access = { assertAccessOrAdminAccess: jest.fn() };
  const noShow = { markNoShow: jest.fn(), correctToCompleted: jest.fn() };
  const policy = { getEffectivePolicy: jest.fn() };
  const credits = { restoreForCancelledBooking: jest.fn() };
  const realtime = { emitBookingVisitAnswered: jest.fn() };
  const notifications = { notifyInTransaction: jest.fn() };
  const push = { isPushAllowed: jest.fn(), dispatchToUser: jest.fn() };
  let service: VisitChecksService;

  beforeEach(() => {
    jest.clearAllMocks();
    tx.booking.updateMany.mockResolvedValue({ count: 1 });
    tx.booking.findFirst.mockResolvedValue(null);
    policy.getEffectivePolicy.mockResolvedValue(POLICY);
    push.isPushAllowed.mockResolvedValue(true);
    service = new VisitChecksService(
      prisma as never,
      access as never,
      noShow as never,
      policy as never,
      credits as never,
      realtime as never,
      notifications as never,
      push as never,
    );
  });

  describe('list', () => {
    it('reads only past, still open appointments of this shop, after checking the shop access', async () => {
      prisma.booking.findMany.mockResolvedValue([booking()]);
      const [row] = await service.list('u1', 's1');
      expect(access.assertAccessOrAdminAccess).toHaveBeenCalledWith('u1', 's1');
      const { where } = prisma.booking.findMany.mock.calls[0][0] as {
        where: Record<string, unknown>;
      };
      expect(where).toMatchObject({
        salonId: 's1',
        status: 'CONFIRMED',
        slotEnd: { lte: expect.any(Date) as Date },
        OR: [
          {
            queueEntries: {
              none: { status: { in: ['WAITING', 'CALLED', 'IN_SERVICE'] } },
            },
          },
          // Started and forgotten: listed too, but only hours after it began.
          {
            queueEntries: {
              some: {
                status: 'IN_SERVICE',
                serviceStartedAt: { lt: expect.any(Date) as Date },
              },
            },
          },
        ],
      });
      // Never the whole number, and no charge while no-show is switched off.
      expect(row).toMatchObject({
        bookingId: 'b1',
        serviceName: 'Haircut',
        phoneEnding: '3210',
        staffName: 'Ravi',
        noShowEnabled: false,
        charge: null,
      });
      expect(JSON.stringify(row)).not.toContain('9876543210');
    });

    it('says what "did not come" costs where the owner switched no-show on', async () => {
      const b = booking();
      prisma.booking.findMany.mockResolvedValue([
        { ...b, salon: { ...b.salon, noShowEnabled: true } },
      ]);
      const [row] = await service.list('u1', 's1');
      expect(row).toMatchObject({ noShowEnabled: true, charge: 50 });
    });
  });

  describe('answer', () => {
    it('yes completes the visit and tells every open list', async () => {
      prisma.booking.findUnique.mockResolvedValue(booking());
      await expect(service.answer('u1', 'b1', true)).resolves.toEqual({
        bookingId: 'b1',
        status: BookingStatus.COMPLETED,
        came: true,
        chargeAmount: 0,
      });
      expect(tx.booking.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'COMPLETED',
            visitCame: true,
          }) as unknown,
        }),
      );
      expect(realtime.emitBookingVisitAnswered).toHaveBeenCalledWith(
        's1',
        'b1',
        'c1',
      );
      expect(noShow.markNoShow).not.toHaveBeenCalled();
    });

    it('no closes it without a charge while no-show is off, and gives credits back', async () => {
      prisma.booking.findUnique.mockResolvedValue(
        booking({ creditsRedeemedAmount: '25.50' }),
      );
      const result = await service.answer('u1', 'b1', false);
      expect(result).toMatchObject({ status: 'EXPIRED', chargeAmount: 0 });
      expect(noShow.markNoShow).not.toHaveBeenCalled();
      expect(credits.restoreForCancelledBooking).toHaveBeenCalledWith(
        tx,
        'c1',
        'b1',
        2550,
      );
      expect(tx.platformShopSubsidyEntry.updateMany).toHaveBeenCalled();
    });

    it("no is a no-show under the shop's own rules where the owner switched those on", async () => {
      const b = booking();
      prisma.booking.findUnique.mockResolvedValue({
        ...b,
        salon: { ...b.salon, noShowEnabled: true },
      });
      noShow.markNoShow.mockResolvedValue({
        id: 'b1',
        status: 'NO_SHOW',
        chargeAmount: 50,
      });
      await expect(service.answer('u1', 'b1', false)).resolves.toMatchObject({
        status: 'NO_SHOW',
        chargeAmount: 50,
      });
      expect(noShow.markNoShow).toHaveBeenCalledWith('u1', 'b1');
      expect(tx.booking.updateMany).not.toHaveBeenCalled();
    });

    it('leaves a customer who stands in the Live Queue to the Live Queue', async () => {
      prisma.booking.findUnique.mockResolvedValue(
        booking({ queueEntries: [{ status: 'IN_SERVICE' }] }),
      );
      await expect(service.answer('u1', 'b1', true)).rejects.toMatchObject({
        code: 'VISIT_ANSWER_NOT_POSSIBLE',
      });
      expect(tx.booking.updateMany).not.toHaveBeenCalled();
    });

    it('does not answer for an appointment that has not started', async () => {
      prisma.booking.findUnique.mockResolvedValue(
        booking({ slotStart: ago(-30), slotEnd: ago(-60) }),
      );
      await expect(service.answer('u1', 'b1', true)).rejects.toMatchObject({
        code: 'VISIT_ANSWER_NOT_POSSIBLE',
      });
    });

    it('waits for the shop\'s own grace time before "did not come"', async () => {
      prisma.booking.findUnique.mockResolvedValue(
        booking({ slotStart: ago(5), slotEnd: ago(-25) }),
      );
      await expect(service.answer('u1', 'b1', false)).rejects.toMatchObject({
        code: 'VISIT_ANSWER_NOT_POSSIBLE',
      });
      await expect(service.answer('u1', 'b1', true)).resolves.toMatchObject({
        status: 'COMPLETED',
      });
    });

    it('the same answer twice changes nothing', async () => {
      prisma.booking.findUnique.mockResolvedValue(
        booking({ status: 'COMPLETED', visitCame: true, visitAnsweredAt: ago(1) }),
      );
      await expect(service.answer('u1', 'b1', true)).resolves.toMatchObject({
        status: 'COMPLETED',
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('a wrong yes can be put right within a day', async () => {
      prisma.booking.findUnique.mockResolvedValue(
        booking({ status: 'COMPLETED', visitCame: true, visitAnsweredAt: ago(5) }),
      );
      await expect(service.answer('u1', 'b1', false)).resolves.toMatchObject({
        status: 'EXPIRED',
      });
    });

    it.each([
      ['closed in the Live Queue', { visitCame: null, visitAnsweredAt: null }],
      ['answered two days ago', { visitAnsweredAt: ago(48 * 60) }],
      ['already reviewed', { reviews: [{ id: 'r1' }] }],
      ['already billed', { invoices: [{ id: 'i1' }] }],
    ])('a visit %s stays as it is', async (_why, extra) => {
      prisma.booking.findUnique.mockResolvedValue(
        booking({
          status: 'COMPLETED',
          visitCame: true,
          visitAnsweredAt: ago(5),
          ...extra,
        }),
      );
      await expect(service.answer('u1', 'b1', false)).rejects.toMatchObject({
        code: 'VISIT_ANSWER_NOT_POSSIBLE',
      });
      expect(tx.booking.updateMany).not.toHaveBeenCalled();
    });

    it('a customer who already got credits back is not turned into a visit', async () => {
      prisma.booking.findUnique.mockResolvedValue(
        booking({
          status: 'EXPIRED',
          visitCame: false,
          visitAnsweredAt: ago(5),
          creditsRedeemedAmount: '10',
        }),
      );
      await expect(service.answer('u1', 'b1', true)).rejects.toMatchObject({
        code: 'VISIT_ANSWER_NOT_POSSIBLE',
      });
    });

    it('a change that came first wins', async () => {
      prisma.booking.findUnique.mockResolvedValue(booking());
      tx.booking.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.answer('u1', 'b1', true)).rejects.toMatchObject({
        code: 'VISIT_ANSWER_NOT_POSSIBLE',
      });
      expect(realtime.emitBookingVisitAnswered).not.toHaveBeenCalled();
    });
  });

  describe('the message to the shop', () => {
    it('one message for all waiting appointments of a shop', async () => {
      prisma.booking.findMany.mockResolvedValue([
        booking(),
        booking({ id: 'b2' }),
      ]);
      await expect(service.sendDue()).resolves.toBe(1);
      expect(notifications.notifyInTransaction).toHaveBeenCalledTimes(1);
      expect(push.dispatchToUser).toHaveBeenCalledTimes(1);
      expect(push.dispatchToUser).toHaveBeenCalledWith(
        'owner-1',
        expect.objectContaining({
          title: 'Did the customer come?',
          body: '2 appointments are waiting for your answer: yes or no.',
          data: { type: 'booking.visit_check', salonId: 's1', bookingId: 'b1' },
        }),
      );
    });

    it('stays quiet when the shop was asked a short while ago, but does not look again', async () => {
      prisma.booking.findMany.mockResolvedValue([booking()]);
      tx.booking.findFirst.mockResolvedValue({ id: 'b0' });
      await expect(service.sendDue()).resolves.toBe(0);
      expect(tx.booking.updateMany).toHaveBeenCalledTimes(1);
      expect(push.dispatchToUser).not.toHaveBeenCalled();
    });

    it('the timer and the sweep look at the same bookings', async () => {
      prisma.booking.findFirst.mockResolvedValue({ slotEnd: ago(10) });
      prisma.booking.findMany.mockResolvedValue([]);
      const now = new Date(NOW);
      const due = await service.findNextDueAt(now);
      expect(due?.getTime()).toBe(ago(10).getTime() + 30 * 60_000);
      await service.sendDue(now);
      const timer = (
        prisma.booking.findFirst.mock.calls[0][0] as { where: unknown }
      ).where;
      const sweep = (
        prisma.booking.findMany.mock.calls[0][0] as {
          where: { AND: unknown[] };
        }
      ).where;
      expect(sweep.AND[0]).toEqual(timer);
    });
  });
});
