import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  BookingStatus,
  NotificationCategory,
  pushCopyFor,
  summarizeServiceNames,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PushDispatchService } from '../push-notifications/push-dispatch.service';
import { resolveEffectiveBookingServices } from '../bookings/effective-booking-services';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import {
  resolveSalonTimeZone,
  utcToZonedDateStr,
  zonedHourOf,
} from '../common/timezone/timezone';
import { shopClock } from '../common/timezone/shop-clock';

type Stage = 'day' | 'soon';
/** Minutes before the appointment: when a reminder is due, and from when on it would be too late for it. */
export const COMING_REMINDERS: Record<Stage, { due: number; late: number }> = {
  day: { due: 24 * 60, late: 18 * 60 },
  soon: { due: 2 * 60, late: 45 },
};
/** Nobody is woken for a reminder: before this hour of the shop's day it is left out. */
export const QUIET_UNTIL_HOUR = 7;
/** The buttons "I'm coming" and "Change time" the app registers under this name. */
export const COMING_CATEGORY_ID = 'booking_coming';

const STAGES: Stage[] = ['day', 'soon'];
const unsent = (stage: Stage): Prisma.BookingWhereInput =>
  stage === 'day' ? { dayReminderSentAt: null } : { soonReminderSentAt: null };
const sent = (stage: Stage, at: Date): Prisma.BookingUpdateManyMutationInput =>
  stage === 'day' ? { dayReminderSentAt: at } : { soonReminderSentAt: at };

const reminderSelect = {
  id: true,
  customerId: true,
  salonId: true,
  slotStart: true,
  customerComingAt: true,
  salon: {
    select: {
      name: true,
      timezone: true,
      city: { select: { countryCode: true } },
    },
  },
  customer: { select: { preferredLanguage: true } },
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

/**
 * "Your appointment is tomorrow. Are you coming?" - one day and two hours before, each once per booking.
 * The short reminder a quarter of an hour before stays RemindersService's job. Same durable claim as
 * there: the mark is set first, inside the transaction that writes the notification, so two servers can
 * never remind twice; a reminder that is left out (at night) is marked as well, so it is not looked at again.
 */
@Injectable()
export class ComingRemindersService {
  private readonly logger = new Logger(ComingRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly push: PushDispatchService,
    @Optional() private readonly deadlineScheduler?: DbDeadlineSchedulerService,
  ) {}

  onModuleInit(): void {
    this.deadlineScheduler?.register({
      name: 'booking-coming-reminders',
      domain: 'booking',
      nextDueAt: () => this.findNextDueAt(),
      runDue: async () => {
        const count = await this.sendDue();
        if (count > 0) this.logger.log(`Sent ${count} early reminder(s).`);
      },
    });
  }

  /** Bookings of a stage that are not too late for it yet. The timer and the sweep must agree on this. */
  private open(stage: Stage, now: Date): Prisma.BookingWhereInput {
    return {
      status: BookingStatus.CONFIRMED,
      // An appointment typed in by the shop has no account to remind.
      customerId: { not: null },
      ...unsent(stage),
      slotStart: {
        gt: new Date(now.getTime() + COMING_REMINDERS[stage].late * 60_000),
      },
    };
  }

  async findNextDueAt(now: Date = new Date()): Promise<Date | null> {
    const next = await Promise.all(
      STAGES.map((stage) =>
        this.prisma.booking.findFirst({
          where: this.open(stage, now),
          orderBy: { slotStart: 'asc' },
          select: { slotStart: true },
        }),
      ),
    );
    const times = next.flatMap((row, i) =>
      row
        ? [row.slotStart.getTime() - COMING_REMINDERS[STAGES[i]].due * 60_000]
        : [],
    );
    return times.length ? new Date(Math.min(...times)) : null;
  }

  async sendDue(now: Date = new Date()): Promise<number> {
    let count = 0;
    for (const stage of STAGES) {
      const due: Prisma.BookingWhereInput = {
        AND: [
          this.open(stage, now),
          {
            slotStart: {
              lte: new Date(now.getTime() + COMING_REMINDERS[stage].due * 60_000),
            },
          },
        ],
      };
      const bookings = await this.prisma.booking.findMany({
        where: due,
        select: reminderSelect,
      });
      for (const booking of bookings) {
        if (await this.remind(stage, booking, due, now)) count += 1;
      }
    }
    return count;
  }

  private async remind(
    stage: Stage,
    booking: Prisma.BookingGetPayload<{ select: typeof reminderSelect }>,
    due: Prisma.BookingWhereInput,
    now: Date,
  ): Promise<boolean> {
    const customerId = booking.customerId;
    if (!customerId) return false;
    const zone = resolveSalonTimeZone({
      timezone: booking.salon.timezone,
      countryCode: booking.salon.city.countryCode,
    });
    const quiet = zone !== null && zonedHourOf(now, zone) < QUIET_UNTIL_HOUR;
    const serviceName = summarizeServiceNames(
      resolveEffectiveBookingServices(booking).map((s) => s.serviceName),
    );
    const claimed = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.booking.updateMany({
        where: { AND: [{ id: booking.id }, due] },
        data: sent(stage, now),
      });
      if (claim.count === 0 || quiet) return false;
      await this.notifications.notifyInTransaction(
        tx,
        customerId,
        'booking.reminder',
        {
          salonId: booking.salonId,
          bookingId: booking.id,
          salonName: booking.salon.name,
          serviceName,
          slotStart: booking.slotStart.toISOString(),
        },
        `account/bookings#booking-${booking.id}`,
      );
      return true;
    });
    if (!claimed) return false;
    if (!(await this.push.isPushAllowed(customerId, NotificationCategory.REMINDERS)))
      return true;
    const { title, body } = pushCopyFor(
      booking.customer?.preferredLanguage,
    ).appointmentComing({
      day:
        zone &&
        utcToZonedDateStr(now, zone) !== utcToZonedDateStr(booking.slotStart, zone)
          ? 'tomorrow'
          : 'today',
      shopName: booking.salon.name,
      serviceName,
      timeText: zone ? shopClock(booking.slotStart, zone) : null,
      answered: booking.customerComingAt !== null,
    });
    await this.push.dispatchToUser(customerId, {
      title,
      body,
      data: {
        type: 'booking.reminder',
        bookingId: booking.id,
        salonId: booking.salonId,
      },
      // Someone who already said "I'm coming" is only reminded, not asked again.
      ...(booking.customerComingAt ? {} : { categoryId: COMING_CATEGORY_ID }),
      channelId: 'booking-updates',
      sound: 'default',
      priority: 'high',
      expiresAt: booking.slotStart,
    });
    return true;
  }
}
