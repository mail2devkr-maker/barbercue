import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushDispatchService } from '../push-notifications/push-dispatch.service';
import { ServiceCompletedHook, type ServiceCompletedEvent } from './service-completed.hook';

/**
 * When a Live Queue service is completed, ask the signed-in customer to rate the visit: an in-app
 * notification that opens My Bookings (where the visit has its "Rate your visit" button) plus a
 * phone notification. A QR guest has no account, so there is nobody to notify; they already see the
 * rating form on their own ticket page. Fire-and-forget: a failure here never affects the
 * completion itself (ServiceCompletedHook logs it).
 */
@Injectable()
export class QueueFeedbackRequestService implements OnModuleInit {
  private readonly logger = new Logger(QueueFeedbackRequestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly hook: ServiceCompletedHook,
    private readonly push: PushDispatchService,
  ) {}

  onModuleInit(): void {
    this.hook.register((event) => this.ask(event));
  }

  async ask(event: ServiceCompletedEvent): Promise<void> {
    const entry = await this.prisma.queueEntry.findUnique({
      where: { id: event.queueEntryId },
      select: {
        id: true,
        customerId: true,
        salon: { select: { name: true } },
        queueFeedback: { select: { id: true } },
      },
    });
    if (!entry?.customerId || entry.queueFeedback) return;
    const shop = entry.salon?.name ?? 'the shop';
    await this.prisma.notification.create({
      data: {
        userId: entry.customerId,
        channel: 'IN_APP',
        type: 'queue.feedback_request',
        payload: { queueEntryId: entry.id, salonName: shop },
        status: 'SENT',
        sentAt: new Date(),
        deepLink: 'account/bookings',
      },
    });
    await this.push
      .dispatchToUser(entry.customerId, {
        title: 'How was your visit?',
        body: `Tap to rate your visit at ${shop}.`,
        data: { type: 'queue.feedback_request', queueEntryId: entry.id },
      })
      .catch((err: unknown) =>
        this.logger.warn(`Feedback push failed: ${err instanceof Error ? err.message : 'unknown error'}`),
      );
  }
}
