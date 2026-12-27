import { Injectable, Logger } from '@nestjs/common';
import { NotificationCategory, formatTip, type NotificationType } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service';

const REMINDER_GAP_DAYS = 14;

/**
 * Notices about tips. Each goes out once per event (NotificationDeliveryService), follows the
 * person's own notification settings, and never contains a UPI ID or a customer who asked to stay
 * anonymous. A failed notice never affects money.
 */
@Injectable()
export class TipNotifyService {
  private readonly logger = new Logger(TipNotifyService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  private async send(key: string, userId: string, type: NotificationType, title: string, body: string, deepLink: string, category: NotificationCategory = NotificationCategory.BOOKING_UPDATES) {
    await this.delivery
      .deliverToUser({ dedupeKey: `tip:${key}`, userId, type, inAppPayload: { message: body }, deepLink, push: { title, body, data: { type }, category } })
      .catch((e: unknown) => this.logger.warn(`Tip notice ${type} failed: ${e instanceof Error ? e.message : 'unknown error'}`));
  }

  private staffLink = (salonId: string) => `dashboard/salons/${salonId}/my-tips`;

  private order(orderId: string) {
    return this.prisma.tipOrder.findUnique({
      where: { id: orderId },
      include: { visit: { select: { salon: { select: { name: true } } } }, allocations: { include: { staff: { select: { userId: true } } } } },
    });
  }

  async paid(orderId: string): Promise<void> {
    const o = await this.order(orderId);
    if (!o) return;
    for (const a of o.allocations) {
      const what = a.services.length === 1 ? `your ${a.services[0].toLowerCase()} service` : 'your services';
      const note = o.message ? ` “${o.message}”` : '';
      await this.send(`paid:${a.id}`, a.staff.userId, 'tip.received', 'You received a tip', `You received a ${formatTip(a.amountPaise)} tip for ${what}. Great work!${note}`, this.staffLink(o.salonId));
    }
    if (o.customerId)
      await this.send(`paid-customer:${o.id}`, o.customerId, 'tip.paid', 'Your tip is paid', `Your ${formatTip(o.totalPaise)} tip for ${names(o.allocations)} at ${o.visit.salon.name} is paid. Thank you!`, 'account/tips');
  }

  /** Once, when an unpaid tip is closed after a failed attempt. */
  async failed(orderId: string): Promise<void> {
    const o = await this.order(orderId);
    if (o?.customerId && o.status === 'FAILED')
      await this.send(`failed:${o.id}`, o.customerId, 'tip.failed', 'Your tip was not paid', `Your ${formatTip(o.totalPaise)} tip for ${names(o.allocations)} did not go through. Your service bill is not affected.`, 'account/tips');
  }

  async refunded(orderId: string, payRefundId: string): Promise<void> {
    const [o, r] = await Promise.all([this.order(orderId), this.prisma.tipRefund.findUnique({ where: { payRefundId } })]);
    if (!o || !r) return;
    const a = o.allocations.find((x) => x.id === r.allocationId);
    if (o.customerId)
      await this.send(`refund-customer:${r.id}`, o.customerId, 'tip.refunded', 'Money returned', `${formatTip(r.amountPaise)} from your payment at ${o.visit.salon.name} was returned to you.`, 'account/tips');
    if (a) await this.send(`refund:${r.id}`, a.staff.userId, 'tip.refunded', 'A tip was returned', `${formatTip(r.amountPaise)} of a tip was returned to the customer.`, this.staffLink(o.salonId));
  }

  async reported(orderId: string): Promise<void> {
    const o = await this.order(orderId);
    for (const a of o?.allocations ?? [])
      await this.send(`reported:${a.id}`, a.staff.userId, 'tip.reported', 'A customer says they tipped you', `A customer says they sent you ${formatTip(a.amountPaise)} by UPI. FastQue cannot check this. Please look in your UPI app.`, this.staffLink(o!.salonId));
  }

  async settled(allocationId: string): Promise<void> {
    const a = await this.allocation(allocationId);
    if (a) await this.send(`settled:${a.id}`, a.staff.userId, 'tip.settled', 'Tip in your account', `A ${formatTip(a.amountPaise - a.refundedPaise + a.adjustedPaise)} tip has reached your account.`, this.staffLink(a.salonId));
  }

  async settlementFailed(allocationId: string, attempt: string): Promise<void> {
    const a = await this.allocation(allocationId);
    if (a) await this.send(`settle-failed:${a.id}:${attempt}`, a.staff.userId, 'tip.settlement_failed', 'A tip could not be sent yet', 'A tip is confirmed but could not reach your account. It is still yours. FastQue is looking into it; please check your payment details.', this.staffLink(a.salonId));
  }

  private allocation(id: string) {
    return this.prisma.tipAllocation.findUnique({ where: { id }, include: { staff: { select: { userId: true } } } });
  }

  async account(staffId: string, event: string, body: string): Promise<void> {
    const s = await this.prisma.salonStaff.findUnique({ where: { id: staffId }, select: { userId: true, salonId: true } });
    if (s) await this.send(`account:${event}`, s.userId, 'tip.account', 'Your tip payment details', body, this.staffLink(s.salonId), NotificationCategory.BOOKING_UPDATES);
  }

  async performerChanged(credit: { id: string; serviceName: string }, salonId: string, newUserId: string, previousUserId: string | null, _staffId: string): Promise<void> {
    await this.send(`performer-new:${credit.id}`, newUserId, 'tip.account', 'Service recorded for you', `The salon recorded that you did: ${credit.serviceName}.`, this.staffLink(salonId));
    if (previousUserId) await this.send(`performer-old:${credit.id}`, previousUserId, 'tip.account', 'Service record changed', `The salon changed who did: ${credit.serviceName}. If this is wrong, please contact FastQue support.`, this.staffLink(salonId));
  }

  async dispute(userId: string, id: string, status: string, asStaff: string | null): Promise<void> {
    await this.send(`dispute:${id}:${status}`, userId, 'tip.dispute', 'Your tip question', status === 'IN_REVIEW' ? 'FastQue is looking into your question about a tip.' : 'FastQue answered your question about a tip.', asStaff ? this.staffLink(asStaff) : 'account/tips');
  }

  /** At most one invitation per visit and one in two weeks, only where the salon turned it on. */
  async remind(visit: { id: string; customerId: string | null; salon: { name: string }; bookingId: string | null; queueEntryId: string | null }): Promise<void> {
    if (!visit.customerId) return;
    const recent = await this.prisma.notificationDelivery.findFirst({
      where: { userId: visit.customerId, type: 'tip.reminder', createdAt: { gt: new Date(Date.now() - REMINDER_GAP_DAYS * 86_400_000) } },
      select: { id: true },
    });
    if (recent) return;
    const to = visit.bookingId ? `account/tips/new?bookingId=${visit.bookingId}` : `account/tips/new?queueEntryId=${visit.queueEntryId}`;
    await this.send(`reminder:${visit.id}`, visit.customerId, 'tip.reminder', 'Enjoyed your service today?', 'You can appreciate your stylist directly through FastQue. It is your choice.', to, NotificationCategory.PROMOTIONAL);
  }
}

const names = (a: Array<{ staffName: string }>) => a.map((x) => x.staffName).join(', ');
