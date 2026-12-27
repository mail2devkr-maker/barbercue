import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  BookingErrorCode,
  BookingStatus,
  NotificationCategory,
  QueueEntryStatus,
  ServiceSessionStatus,
  SubsidyLedgerStatus,
  decimalStringToPaise,
  pushCopyFor,
  summarizeServiceNames,
  type VisitAnswerDto,
  type VisitCheckDto,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { PushDispatchService } from '../push-notifications/push-dispatch.service';
import { CustomerCreditsService } from '../credits/customer-credits.service';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import { resolveSalonTimeZone } from '../common/timezone/timezone';
import { shopClock } from '../common/timezone/shop-clock';
import { CancellationPolicyService } from './cancellation-policy.service';
import {
  BookingNoShowService,
  computeNoShowCharge,
} from './booking-no-show.service';
import { resolveEffectiveBookingServices } from './effective-booking-services';

/** The shop is asked this long after an appointment ended without anyone closing it. */
export const VISIT_CHECK_DELAY_MINUTES = 30;
/** Only fresh appointments are worth a message; older ones simply wait in the list. */
export const VISIT_CHECK_MAX_AGE_HOURS = 24;
/** A busy shop gets one message for all of them, not one after each chair. */
export const VISIT_CHECK_QUIET_HOURS = 3;
/** A wrong tap can be put right for this long. */
export const VISIT_ANSWER_CHANGE_HOURS = 24;
/** A service still running this long after it began was finished in the shop and forgotten here. */
export const FORGOTTEN_SERVICE_HOURS = 6;
const LIST_LIMIT = 50;

/** While the customer stands in the Live Queue, finishing the visit there closes the booking. */
const IN_LINE: QueueEntryStatus[] = [
  QueueEntryStatus.WAITING,
  QueueEntryStatus.CALLED,
  QueueEntryStatus.IN_SERVICE,
];
const NOT_IN_LINE = {
  none: { status: { in: IN_LINE } },
} satisfies Prisma.QueueEntryListRelationFilter;

/** Started, never finished: it keeps the customer out of every shop's queue until someone closes it. */
const forgottenService = (now: Date) =>
  ({
    status: QueueEntryStatus.IN_SERVICE,
    serviceStartedAt: {
      lt: new Date(now.getTime() - FORGOTTEN_SERVICE_HOURS * 3_600_000),
    },
  }) satisfies Prisma.QueueEntryWhereInput;

/** Past appointments the shop still has to answer for. The one rule for the list and the morning report. */
export const openVisitsWhere = (salonId: string, now: Date) =>
  ({
    salonId,
    status: BookingStatus.CONFIRMED,
    slotEnd: { lte: now },
    OR: [
      { queueEntries: NOT_IN_LINE },
      { queueEntries: { some: forgottenService(now) } },
    ],
  }) satisfies Prisma.BookingWhereInput;

const servicesSelect = {
  serviceId: true,
  service: { select: { name: true, durationMinutes: true, price: true } },
  services: {
    orderBy: { sortOrder: 'asc' },
    select: {
      serviceId: true,
      serviceName: true,
      durationMinutes: true,
      price: true,
    },
  },
} satisfies Prisma.BookingSelect;

const names = (
  booking: Prisma.BookingGetPayload<{ select: typeof servicesSelect }>,
): string =>
  summarizeServiceNames(
    resolveEffectiveBookingServices(booking).map((s) => s.serviceName),
  );

const notPossible = (message: string) =>
  new AppException(
    BookingErrorCode.VISIT_ANSWER_NOT_POSSIBLE,
    message,
    HttpStatus.CONFLICT,
  );

/**
 * "Did the customer come?" Most shops serve a booked customer without touching the Live Queue, and a
 * booking only ever became COMPLETED through it, so past appointments stayed "Confirmed" for good. Here
 * the shop closes them with one tap: yes makes the visit count, no closes it - as a no-show under the
 * shop's own rules where the owner switched those on, otherwise without any charge. Nothing is ever
 * closed by a timer: a passed time does not prove that nobody came.
 */
@Injectable()
export class VisitChecksService {
  private readonly logger = new Logger(VisitChecksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
    private readonly noShow: BookingNoShowService,
    private readonly cancellationPolicy: CancellationPolicyService,
    private readonly credits: CustomerCreditsService,
    private readonly realtime: RealtimeGateway,
    private readonly notifications: NotificationsService,
    private readonly push: PushDispatchService,
    @Optional() private readonly deadlineScheduler?: DbDeadlineSchedulerService,
  ) {}

  onModuleInit(): void {
    this.deadlineScheduler?.register({
      name: 'visit-checks',
      domain: 'booking',
      nextDueAt: () => this.findNextDueAt(),
      runDue: async () => {
        const count = await this.sendDue();
        if (count > 0)
          this.logger.log(`Asked ${count} shop(s) about past visits.`);
      },
    });
  }

  /** Past appointments nobody closed, newest first. */
  async list(userId: string, salonId: string): Promise<VisitCheckDto[]> {
    await this.salonAccess.assertAccessOrAdminAccess(userId, salonId);
    const [policy, bookings] = await Promise.all([
      this.cancellationPolicy.getEffectivePolicy(salonId),
      this.prisma.booking.findMany({
        where: openVisitsWhere(salonId, new Date()),
        orderBy: { slotStart: 'desc' },
        take: LIST_LIMIT,
        select: {
          id: true,
          salonId: true,
          slotStart: true,
          slotEnd: true,
          customerId: true,
          guestName: true,
          guestPhone: true,
          onlineBookingDiscountAmount: true,
          customer: { select: { phone: true } },
          preferredStaff: { select: { displayName: true } },
          queueEntries: { select: { id: true }, take: 1 },
          salon: {
            select: {
              currency: true,
              noShowEnabled: true,
              timezone: true,
              city: { select: { countryCode: true } },
            },
          },
          ...servicesSelect,
        },
      }),
    ]);
    return bookings.map((b): VisitCheckDto => {
      const phone = (b.customer?.phone ?? b.guestPhone ?? '').replace(/\D/g, '');
      const noShowEnabled =
        b.salon.noShowEnabled && b.queueEntries.length === 0;
      const charge =
        noShowEnabled && b.customerId ? computeNoShowCharge(b, policy) : 0;
      return {
        bookingId: b.id,
        salonId: b.salonId,
        slotStart: b.slotStart.toISOString(),
        slotEnd: b.slotEnd.toISOString(),
        salonTimezone: resolveSalonTimeZone({
          timezone: b.salon.timezone,
          countryCode: b.salon.city.countryCode,
        }),
        serviceName: names(b),
        guestName: b.guestName,
        phoneEnding: phone.length >= 4 ? phone.slice(-4) : null,
        staffName: b.preferredStaff?.displayName ?? null,
        noShowEnabled,
        charge: charge > 0 ? charge : null,
        currency: b.salon.currency,
      };
    });
  }

  /** The forgotten service of this appointment, if there is one: the Live Queue closes it first. */
  async findForgottenService(
    bookingId: string,
  ): Promise<{ queueEntryId: string; sessionId: string } | null> {
    const session = await this.prisma.serviceSession.findFirst({
      where: {
        status: ServiceSessionStatus.ACTIVE,
        queueEntry: { bookingId, ...forgottenService(new Date()) },
      },
      select: { id: true, queueEntryId: true },
    });
    return session && { queueEntryId: session.queueEntryId, sessionId: session.id };
  }

  /** The service was finished in the Live Queue, which completed the booking: only the answer is noted. */
  async noteCame(bookingId: string): Promise<VisitAnswerDto> {
    await this.prisma.booking.update({
      where: { id: bookingId },
      data: { visitCame: true },
    });
    return {
      bookingId,
      status: BookingStatus.COMPLETED,
      came: true,
      chargeAmount: 0,
    };
  }

  async answer(
    userId: string,
    bookingId: string,
    came: boolean,
  ): Promise<VisitAnswerDto> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        salonId: true,
        customerId: true,
        status: true,
        slotStart: true,
        visitCame: true,
        visitAnsweredAt: true,
        creditsRedeemedAmount: true,
        salon: { select: { noShowEnabled: true } },
        queueEntries: { select: { status: true } },
        reviews: { select: { id: true }, take: 1 },
        invoices: { select: { id: true }, take: 1 },
      },
    });
    if (!booking) {
      throw new AppException(
        BookingErrorCode.BOOKING_NOT_FOUND,
        'Booking not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.salonAccess.assertAccessOrAdminAccess(userId, booking.salonId);
    const done = (status: BookingStatus, chargeAmount = 0): VisitAnswerDto => ({
      bookingId,
      status,
      came,
      chargeAmount,
    });
    // The same answer again (a double tap, a second phone) changes nothing.
    if (booking.visitCame === came && booking.status !== BookingStatus.CONFIRMED)
      return done(booking.status);

    if (booking.status === BookingStatus.CONFIRMED) {
      if (booking.queueEntries.some((q) => IN_LINE.includes(q.status))) {
        throw notPossible(
          'This customer is in your Live Queue. Finish the visit there.',
        );
      }
      const policy = await this.cancellationPolicy.getEffectivePolicy(
        booking.salonId,
      );
      const from =
        booking.slotStart.getTime() +
        (came ? 0 : policy.appointmentArrivalGraceMinutes * 60_000);
      if (from > Date.now()) {
        throw notPossible(
          came
            ? 'This appointment has not started yet.'
            : `Please wait ${policy.appointmentArrivalGraceMinutes} minutes after the start before closing this appointment.`,
        );
      }
      if (
        !came &&
        booking.salon.noShowEnabled &&
        booking.queueEntries.length === 0
      ) {
        const { status, chargeAmount } = await this.noShow.markNoShow(
          userId,
          bookingId,
        );
        await this.prisma.booking.update({
          where: { id: bookingId },
          data: { visitCame: false, visitAnsweredAt: new Date() },
        });
        return done(status, chargeAmount);
      }
      await this.close(userId, booking, came, [BookingStatus.CONFIRMED]);
      return done(came ? BookingStatus.COMPLETED : BookingStatus.EXPIRED);
    }

    // ---------- putting a wrong answer right ----------
    const fresh =
      booking.visitAnsweredAt !== null &&
      booking.visitAnsweredAt.getTime() >
        Date.now() - VISIT_ANSWER_CHANGE_HOURS * 3_600_000;
    if (came && booking.status === BookingStatus.NO_SHOW) {
      const { status } = await this.noShow.correctToCompleted(userId, bookingId);
      await this.prisma.booking.update({
        where: { id: bookingId },
        data: { visitCame: true, visitAnsweredAt: new Date() },
      });
      return done(status);
    }
    if (!fresh || booking.visitCame === null)
      throw notPossible('This appointment is already closed.');
    if (came && booking.creditsRedeemedAmount !== null) {
      throw notPossible(
        'The customer already got the FastQue Credits of this booking back, so it can no longer be changed.',
      );
    }
    if (!came && (booking.reviews.length > 0 || booking.invoices.length > 0)) {
      throw notPossible(
        'This visit already has a bill or a review, so it can no longer be changed.',
      );
    }
    await this.close(userId, booking, came, [
      came ? BookingStatus.EXPIRED : BookingStatus.COMPLETED,
    ]);
    return done(came ? BookingStatus.COMPLETED : BookingStatus.EXPIRED);
  }

  private async close(
    userId: string,
    booking: {
      id: string;
      salonId: string;
      customerId: string | null;
      status: BookingStatus;
      creditsRedeemedAmount: Prisma.Decimal | null;
    },
    came: boolean,
    from: BookingStatus[],
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // The state is checked again inside the write: a check-in or a second answer that came first wins.
      const claim = await tx.booking.updateMany({
        where: {
          id: booking.id,
          status: { in: from },
          queueEntries: NOT_IN_LINE,
        },
        data: {
          status: came ? BookingStatus.COMPLETED : BookingStatus.EXPIRED,
          visitCame: came,
          visitAnsweredAt: new Date(),
        },
      });
      if (claim.count === 0) {
        throw notPossible(
          'This appointment was changed a moment ago. Please look at it again.',
        );
      }
      // Nobody came and nothing is charged: what the customer paid with FastQue Credits goes back.
      if (!came && booking.customerId && booking.creditsRedeemedAmount !== null) {
        await this.credits.restoreForCancelledBooking(
          tx,
          booking.customerId,
          booking.id,
          decimalStringToPaise(booking.creditsRedeemedAmount.toString()),
        );
        await tx.platformShopSubsidyEntry.updateMany({
          where: {
            bookingId: booking.id,
            status: SubsidyLedgerStatus.OUTSTANDING,
          },
          data: { status: SubsidyLedgerStatus.VOIDED, voidedAt: new Date() },
        });
      }
      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: came ? 'BOOKING_VISIT_CAME' : 'BOOKING_VISIT_NOT_CAME',
          entityType: 'Booking',
          entityId: booking.id,
          metadata: { salonId: booking.salonId, previousStatus: booking.status },
        },
      });
    });
    this.realtime.emitBookingVisitAnswered(
      booking.salonId,
      booking.id,
      booking.customerId,
    );
  }

  // ---------- the message to the shop ----------

  private waiting(now: Date): Prisma.BookingWhereInput {
    return {
      status: BookingStatus.CONFIRMED,
      visitCheckSentAt: null,
      slotEnd: {
        gt: new Date(now.getTime() - VISIT_CHECK_MAX_AGE_HOURS * 3_600_000),
      },
      queueEntries: NOT_IN_LINE,
    };
  }

  async findNextDueAt(now: Date = new Date()): Promise<Date | null> {
    const next = await this.prisma.booking.findFirst({
      where: this.waiting(now),
      orderBy: { slotEnd: 'asc' },
      select: { slotEnd: true },
    });
    return next
      ? new Date(next.slotEnd.getTime() + VISIT_CHECK_DELAY_MINUTES * 60_000)
      : null;
  }

  /** Returns how many shops were asked. */
  async sendDue(now: Date = new Date()): Promise<number> {
    const due: Prisma.BookingWhereInput = {
      AND: [
        this.waiting(now),
        {
          slotEnd: {
            lte: new Date(now.getTime() - VISIT_CHECK_DELAY_MINUTES * 60_000),
          },
        },
      ],
    };
    const bookings = await this.prisma.booking.findMany({
      where: due,
      orderBy: { slotStart: 'asc' },
      select: {
        id: true,
        salonId: true,
        slotStart: true,
        salon: {
          select: {
            ownerUserId: true,
            timezone: true,
            city: { select: { countryCode: true } },
            owner: { select: { preferredLanguage: true } },
          },
        },
        ...servicesSelect,
      },
    });
    const shops = new Map<string, typeof bookings>();
    for (const b of bookings)
      shops.set(b.salonId, [...(shops.get(b.salonId) ?? []), b]);

    let asked = 0;
    for (const [salonId, group] of shops) {
      const [first] = group;
      const ownerId = first.salon.ownerUserId;
      const serviceName = names(first);
      const told = await this.prisma.$transaction(async (tx) => {
        const recent = await tx.booking.findFirst({
          where: {
            salonId,
            visitCheckSentAt: {
              gt: new Date(now.getTime() - VISIT_CHECK_QUIET_HOURS * 3_600_000),
            },
          },
          select: { id: true },
        });
        const claim = await tx.booking.updateMany({
          where: { AND: [{ id: { in: group.map((b) => b.id) } }, due] },
          data: { visitCheckSentAt: now },
        });
        if (claim.count === 0 || recent) return false;
        await this.notifications.notifyInTransaction(
          tx,
          ownerId,
          'owner.booking.visit_check',
          {
            salonId,
            bookingId: first.id,
            serviceName,
            count: group.length,
            slotStart: first.slotStart.toISOString(),
          },
          `dashboard/salons/${salonId}/bookings`,
        );
        return true;
      });
      if (!told) continue;
      asked += 1;
      if (
        !(await this.push.isPushAllowed(
          ownerId,
          NotificationCategory.BOOKING_UPDATES,
        ))
      )
        continue;
      const zone = resolveSalonTimeZone({
        timezone: first.salon.timezone,
        countryCode: first.salon.city.countryCode,
      });
      await this.push.dispatchToUser(ownerId, {
        ...pushCopyFor(first.salon.owner?.preferredLanguage).visitCheck({
          count: group.length,
          serviceName,
          timeText: zone ? shopClock(first.slotStart, zone) : null,
        }),
        data: { type: 'booking.visit_check', salonId, bookingId: first.id },
        channelId: 'booking-updates',
        sound: 'default',
        priority: 'high',
        expiresAt: new Date(now.getTime() + 12 * 3_600_000),
      });
    }
    return asked;
  }
}
