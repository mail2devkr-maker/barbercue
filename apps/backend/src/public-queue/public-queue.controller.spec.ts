import { PublicQueueController } from './public-queue.controller';
import { SessionAudience, type AuthenticatedUser } from '@barbercue/shared';

describe('PublicQueueController', () => {
  let controller: PublicQueueController;
  let tokenService: { resolveToken: jest.Mock; resolvePendingApplication: jest.Mock; isQueueAvailable: jest.Mock; getOrCreateToken: jest.Mock; buildPublicQueueUrl: jest.Mock };
  let queueService: { joinWalkIn: jest.Mock };
  let salonAccess: { assertAccessOrAdminAccess: jest.Mock };
  let prisma: { service: { findMany: jest.Mock }; queueEntry: { count: jest.Mock }; salonStaff: { findMany: jest.Mock }; offer: { findMany: jest.Mock } };

  beforeEach(() => {
    tokenService = {
      resolveToken: jest.fn(),
      resolvePendingApplication: jest.fn().mockResolvedValue(null),
      isQueueAvailable: jest.fn(),
      getOrCreateToken: jest.fn(),
      buildPublicQueueUrl: jest.fn(),
    };
    queueService = { joinWalkIn: jest.fn() };
    salonAccess = { assertAccessOrAdminAccess: jest.fn().mockResolvedValue(undefined) };
    prisma = {
      service: { findMany: jest.fn().mockResolvedValue([]) },
      queueEntry: { count: jest.fn().mockResolvedValue(0) },
      salonStaff: { findMany: jest.fn().mockResolvedValue([]) },
      offer: { findMany: jest.fn().mockResolvedValue([]) },
    };
    controller = new PublicQueueController(
      tokenService as never,
      queueService as never,
      salonAccess as never,
      prisma as never,
    );
  });

  function user(id: string): AuthenticatedUser {
    return { id, roles: ['CUSTOMER'] as never, audience: SessionAudience.CUSTOMER };
  }

  describe('getInfo — token resolution & privacy', () => {
    it('throws a generic SALON_NOT_FOUND for an unknown token, with no distinguishing detail', async () => {
      tokenService.resolveToken.mockResolvedValue(null);
      await expect(controller.getInfo('unknown-token')).rejects.toMatchObject({ code: 'SALON_NOT_FOUND' });
    });

    it('never includes Salon.id/ownerUserId in the response for a resolved token', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 'internal-uuid', name: 'Fresh Cuts', status: 'ACTIVE', ownerUserId: 'owner-1' });
      tokenService.isQueueAvailable.mockReturnValue(true);

      const result = await controller.getInfo('valid-token');

      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('internal-uuid');
      expect(serialized).not.toContain('owner-1');
      expect(result).toEqual({
        salonName: 'Fresh Cuts',
        queueAvailable: true,
        services: [],
        currency: null,
        staff: [],
        visitOffers: [],
        waitingCount: 0,
        estimatedWaitMinutes: null,
      });
    });

    it('reports queueAvailable: false for a non-ACTIVE salon rather than 404ing', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'SUSPENDED' });
      tokenService.isQueueAvailable.mockReturnValue(false);

      const result = await controller.getInfo('valid-token');

      expect(result.queueAvailable).toBe(false);
      expect(result.salonName).toBe('Fresh Cuts');
    });

    it('tells the customer why: the live shop closed its queue for today', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'ACTIVE', queueClosedUntil: new Date(Date.now() + 60_000) });
      tokenService.isQueueAvailable.mockReturnValue(false);

      await expect(controller.getInfo('valid-token')).resolves.toMatchObject({
        queueAvailable: false,
        unavailableMessage: expect.stringContaining('closed its live queue for today') as string,
      });
    });

    it('shows "coming soon" for a QR reserved at onboarding submit, before any salon exists', async () => {
      tokenService.resolveToken.mockResolvedValue(null);
      tokenService.resolvePendingApplication.mockResolvedValue({ salonName: 'Fresh Cuts', status: 'SUBMITTED', salonId: null });

      await expect(controller.getInfo('submit-token')).resolves.toEqual({
        salonName: 'Fresh Cuts',
        queueAvailable: false,
        comingSoon: true,
        services: [],
        waitingCount: 0,
        estimatedWaitMinutes: null,
      });
    });

    it('shows "coming soon" without services or counts for an approved but unpublished salon', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'PENDING' });

      const result = await controller.getInfo('valid-token');

      expect(result).toMatchObject({ comingSoon: true, queueAvailable: false, services: [] });
      expect(prisma.service.findMany).not.toHaveBeenCalled();
      expect(prisma.queueEntry.count).not.toHaveBeenCalled();
    });

    it('only queries active services for the resolved salon', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'ACTIVE' });
      tokenService.isQueueAvailable.mockReturnValue(true);

      await controller.getInfo('valid-token');

      expect(prisma.service.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { salonId: 's1', isActive: true } }),
      );
    });
  });

  describe('multi-service and barber choice', () => {
    it('lists barbers with the services each can do (a restricted service only for its mapped barbers)', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'ACTIVE' });
      tokenService.isQueueAvailable.mockReturnValue(true);
      prisma.service.findMany.mockResolvedValue([
        { id: 'cut', name: 'Cut', durationMinutes: 20 },
        { id: 'spa', name: 'Spa', durationMinutes: 60 },
      ]);
      prisma.salonStaff.findMany.mockResolvedValue([
        { id: 'a', displayName: 'Amit', services: [{ serviceId: 'spa' }] },
        { id: 'b', displayName: 'Bhola', services: [] },
      ]);

      const result = await controller.getInfo('valid-token');

      expect(result.staff).toEqual([
        { id: 'a', displayName: 'Amit', serviceIds: ['cut', 'spa'] },
        { id: 'b', displayName: 'Bhola', serviceIds: ['cut'] },
      ]);
    });

    it('shows each service price after the shop offer, only where an offer applies', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'ACTIVE', currency: 'INR' });
      tokenService.isQueueAvailable.mockReturnValue(true);
      prisma.service.findMany.mockResolvedValue([
        { id: 'cut', name: 'Cut', durationMinutes: 20, price: 300 },
        { id: 'spa', name: 'Spa', durationMinutes: 60, price: 1000 },
      ]);
      prisma.offer.findMany.mockResolvedValue([
        {
          id: 'o1', title: '20% off cuts', description: null, discountType: 'PERCENT', discountValue: 20,
          validTo: new Date('2030-01-01'), audience: 'ALL', services: [{ serviceId: 'cut' }],
          maxRedemptions: null, perCustomerLimit: 1, minimumBookingAmount: null, maximumDiscountAmount: null,
          applicableDays: [], dailyStartTime: null, dailyEndTime: null,
        },
      ]);

      const result = await controller.getInfo('valid-token');

      expect(result.services).toEqual([
        { id: 'cut', name: 'Cut', durationMinutes: 20, price: 300, offerPrice: 240 },
        { id: 'spa', name: 'Spa', durationMinutes: 60, price: 1000 },
      ]);
      expect(result.visitOffers).toEqual([expect.objectContaining({ id: 'o1', discountValue: 20, serviceIds: ['cut'] })]);
    });

    it('forwards several services and the chosen barber to the queue engine', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 'salon-from-token', name: 'Fresh Cuts', status: 'ACTIVE' });
      queueService.joinWalkIn.mockResolvedValue({ id: 'entry-1' });
      const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];

      await controller.join(user('u1'), 'tok', { serviceIds: ids, preferredStaffId: 'staff-1' } as never);

      expect(queueService.joinWalkIn).toHaveBeenCalledWith(
        'u1', 'salon-from-token', ids, { name: undefined, phone: undefined }, 'staff-1',
      );
    });
  });

  describe('join — salon isolation & queue delegation', () => {
    it('throws SALON_NOT_FOUND for an unknown token and never calls joinWalkIn', async () => {
      tokenService.resolveToken.mockResolvedValue(null);
      await expect(controller.join(user('u1'), 'unknown-token', {})).rejects.toMatchObject({ code: 'SALON_NOT_FOUND' });
      expect(queueService.joinWalkIn).not.toHaveBeenCalled();
    });

    it('derives the salon ONLY from the token — the request body has no salonId field to manipulate', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 'salon-from-token', name: 'Fresh Cuts', status: 'ACTIVE' });
      queueService.joinWalkIn.mockResolvedValue({ id: 'entry-1' });

      await controller.join(user('u1'), 'tok-for-salon-a', { serviceId: 'svc-1' });

      expect(queueService.joinWalkIn).toHaveBeenCalledWith('u1', 'salon-from-token', 'svc-1', {
        name: undefined,
        phone: undefined,
      }, undefined);
    });

    it('forwards the contact name/phone given with the join to the queue engine (never anywhere else)', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 'salon-from-token', name: 'Fresh Cuts', status: 'ACTIVE' });
      queueService.joinWalkIn.mockResolvedValue({ id: 'entry-1' });

      await controller.join(user('u1'), 'tok', { contactName: 'Ravi Kumar', contactPhone: '+919811122233' });

      expect(queueService.joinWalkIn).toHaveBeenCalledWith('u1', 'salon-from-token', undefined, {
        name: 'Ravi Kumar',
        phone: '+919811122233',
      }, undefined);
    });

    it('passes the authenticated caller\'s own id, never a client-supplied one', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'ACTIVE' });
      queueService.joinWalkIn.mockResolvedValue({ id: 'entry-1' });

      await controller.join(user('the-real-caller'), 'tok', {});

      expect(queueService.joinWalkIn).toHaveBeenCalledWith('the-real-caller', 's1', undefined, {
        name: undefined,
        phone: undefined,
      }, undefined);
    });

    it('delegates to the existing QueueService.joinWalkIn and returns its result unmodified', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'ACTIVE' });
      const queueEntry = { id: 'entry-1', tokenNumber: 4 };
      queueService.joinWalkIn.mockResolvedValue(queueEntry);

      await expect(controller.join(user('u1'), 'tok', {})).resolves.toBe(queueEntry);
    });

    it('propagates existing duplicate-active-entry / capacity errors from joinWalkIn unchanged', async () => {
      tokenService.resolveToken.mockResolvedValue({ id: 's1', name: 'Fresh Cuts', status: 'ACTIVE' });
      queueService.joinWalkIn.mockRejectedValue(Object.assign(new Error('already in queue'), { code: 'ALREADY_IN_QUEUE' }));

      await expect(controller.join(user('u1'), 'tok', {})).rejects.toMatchObject({ code: 'ALREADY_IN_QUEUE' });
    });
  });

  describe('getQueueQr — owner authorization', () => {
    it('checks salon access for the calling user before returning anything', async () => {
      tokenService.getOrCreateToken.mockResolvedValue('tok-abc');
      tokenService.buildPublicQueueUrl.mockReturnValue('https://barbercue.example.com/q/tok-abc');

      await controller.getQueueQr(user('owner-1'), 'salon-1');

      expect(salonAccess.assertAccessOrAdminAccess).toHaveBeenCalledWith('owner-1', 'salon-1');
    });

    it('propagates SALON_ACCESS_DENIED for an unauthorized caller, never generating/returning a token', async () => {
      salonAccess.assertAccessOrAdminAccess.mockRejectedValue(
        Object.assign(new Error('denied'), { code: 'SALON_ACCESS_DENIED' }),
      );

      await expect(controller.getQueueQr(user('not-the-owner'), 'someone-elses-salon')).rejects.toMatchObject({
        code: 'SALON_ACCESS_DENIED',
      });
      expect(tokenService.getOrCreateToken).not.toHaveBeenCalled();
    });

    it('returns the token and a fully-built public URL for an authorized owner', async () => {
      tokenService.getOrCreateToken.mockResolvedValue('tok-abc');
      tokenService.buildPublicQueueUrl.mockReturnValue('https://barbercue.example.com/q/tok-abc');

      const result = await controller.getQueueQr(user('owner-1'), 'salon-1');

      expect(result).toEqual({ publicQueueToken: 'tok-abc', publicQueueUrl: 'https://barbercue.example.com/q/tok-abc' });
    });
  });
});
