import { QueueFeedbackRequestService } from './queue-feedback-request.service';
import { ServiceCompletedHook } from './service-completed.hook';

describe('QueueFeedbackRequestService', () => {
  const event = { salonId: 's1', queueEntryId: 'q1', sessionId: 'ss1', actorUserId: 'owner' };
  function build(entry: unknown) {
    const prisma = {
      queueEntry: { findUnique: jest.fn().mockResolvedValue(entry) },
      notification: { create: jest.fn().mockResolvedValue({}) },
    };
    const push = { dispatchToUser: jest.fn().mockResolvedValue(undefined) };
    const hook = new ServiceCompletedHook();
    const service = new QueueFeedbackRequestService(prisma as never, hook, push as never);
    return { prisma, push, hook, service };
  }

  it('asks a signed-in customer to rate the visit (in-app + phone) and links to My Bookings', async () => {
    const { prisma, push, service } = build({ id: 'q1', customerId: 'c1', salon: { name: 'Fresh Cuts' }, queueFeedback: null });
    await service.ask(event);
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'c1', type: 'queue.feedback_request', deepLink: 'account/bookings' }) }),
    );
    expect(push.dispatchToUser).toHaveBeenCalledWith('c1', expect.objectContaining({ title: 'How was your visit?' }));
  });

  it('does nothing for a QR guest (no account) or a visit that already has feedback', async () => {
    const guest = build({ id: 'q1', customerId: null, salon: { name: 'X' }, queueFeedback: null });
    await guest.service.ask(event);
    expect(guest.prisma.notification.create).not.toHaveBeenCalled();
    const rated = build({ id: 'q1', customerId: 'c1', salon: { name: 'X' }, queueFeedback: { id: 'f1' } });
    await rated.service.ask(event);
    expect(rated.prisma.notification.create).not.toHaveBeenCalled();
  });

  it('registers itself on the service-completed hook', () => {
    const { hook, service } = build(null);
    const register = jest.spyOn(hook, 'register');
    service.onModuleInit();
    expect(register).toHaveBeenCalledTimes(1);
  });
});
