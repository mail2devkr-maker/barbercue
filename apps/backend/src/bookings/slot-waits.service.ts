import {
  HttpStatus,
  Injectable,
  Logger,
  type OnModuleInit,
} from '@nestjs/common';
import {
  BookingErrorCode,
  Language,
  NotificationCategory,
  SLOT_WAITS_PER_PERSON,
  SLOT_WAIT_MESSAGES,
  SLOT_WAIT_TELL_AT_ONCE,
  formatZonedDateTime,
  pushCopyFor,
  type AvailabilitySlotDto,
  type SlotWaitDto,
  type SlotWaitInput,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import {
  addZonedCalendarDays,
  utcToZonedDateStr,
} from '../common/timezone/timezone';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushDispatchService } from '../push-notifications/push-dispatch.service';
import {
  AvailabilityService,
  MAX_BOOKING_DAYS_AHEAD,
} from './availability.service';
import { BookingsService, type FreedTime } from './bookings.service';

const waitSelect = {
  id: true,
  day: true,
  serviceIds: true,
  staffId: true,
} as const;

/** The first free time that touches the freed one and that this person did not see as free before. */
export function openedSlot(
  slots: readonly AvailabilitySlotDto[],
  freed: Pick<FreedTime, 'slotStart' | 'slotEnd'>,
  known: readonly Date[],
): AvailabilitySlotDto | null {
  const seen = new Set(known.map((k) => k.getTime()));
  return (
    slots.find(
      (s) =>
        s.available &&
        new Date(s.slotStart) < freed.slotEnd &&
        new Date(s.slotEnd) > freed.slotStart &&
        !seen.has(new Date(s.slotStart).getTime()),
    ) ?? null
  );
}

@Injectable()
export class SlotWaitsService implements OnModuleInit {
  private readonly logger = new Logger(SlotWaitsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
    private readonly bookings: BookingsService,
    private readonly notifications: NotificationsService,
    private readonly push: PushDispatchService,
  ) {}

  onModuleInit(): void {
    this.bookings.onTimeFreed = (freed) => {
      void this.timeFreed(freed).catch((err: unknown) =>
        this.logger.warn(
          `Could not tell waiting customers about an opened time: ${err instanceof Error ? err.message : 'unknown error'}`,
        ),
      );
    };
    this.bookings.onTimeTaken = (taken) => {
      void this.timeTaken(taken).catch((err: unknown) =>
        this.logger.warn(
          `Could not take a customer off the waiting list: ${err instanceof Error ? err.message : 'unknown error'}`,
        ),
      );
    };
  }

  /** They booked a time themselves (or moved their booking): no longer waiting for one on that day. */
  async timeTaken({
    salonId,
    slotStart,
    customerId,
  }: Pick<FreedTime, 'salonId' | 'slotStart' | 'customerId'>): Promise<void> {
    if (!customerId) return;
    const zone = await this.availability.getSalonTimeZone(salonId);
    if (!zone) return;
    await this.prisma.slotWait.deleteMany({
      where: { salonId, customerId, day: utcToZonedDateStr(slotStart, zone) },
    });
  }

  /** My coming days at this shop. */
  async mine(customerId: string, salonId: string): Promise<SlotWaitDto[]> {
    const zone = await this.availability.resolveTimeZoneOrThrow(salonId);
    const rows = await this.prisma.slotWait.findMany({
      where: {
        customerId,
        salonId,
        day: { gte: utcToZonedDateStr(new Date(), zone) },
      },
      orderBy: { day: 'asc' },
      select: waitSelect,
    });
    return rows.map(toDto);
  }

  async join(customerId: string, input: SlotWaitInput): Promise<SlotWaitDto> {
    const { salonId, date, serviceIds, staffId } = input;
    const zone = await this.availability.resolveTimeZoneOrThrow(salonId);
    const now = new Date();
    const today = utcToZonedDateStr(now, zone);
    // Checks the shop, the services and the barber, and says which times this person can already see.
    const slots = await this.availability.getAvailability(
      salonId,
      serviceIds,
      date,
      staffId,
    );
    if (
      date < today ||
      date > addZonedCalendarDays(today, MAX_BOOKING_DAYS_AHEAD) ||
      slots.length === 0
    ) {
      throw new AppException(
        BookingErrorCode.OUTSIDE_OPERATING_HOURS,
        'No time can open on this day. Please choose another day.',
        HttpStatus.CONFLICT,
      );
    }
    // Days that are over have no use any more. One day of slack: the person's other shops can be in other zones.
    await this.prisma.slotWait.deleteMany({
      where: { customerId, day: { lt: addZonedCalendarDays(today, -1) } },
    });
    const others = await this.prisma.slotWait.count({
      where: {
        customerId,
        day: { gte: today },
        NOT: { salonId, day: date },
      },
    });
    if (others >= SLOT_WAITS_PER_PERSON) {
      throw new AppException(
        BookingErrorCode.INVALID_FILTER,
        `You can wait for ${SLOT_WAITS_PER_PERSON} days at a time. Leave one of them first.`,
        HttpStatus.CONFLICT,
      );
    }
    const data = {
      serviceIds,
      staffId: staffId ?? null,
      knownStarts: slots
        .filter((s) => s.available)
        .map((s) => new Date(s.slotStart)),
    };
    const row = await this.prisma.slotWait.upsert({
      where: {
        salonId_day_customerId: { salonId, day: date, customerId },
      },
      create: { salonId, customerId, day: date, ...data },
      update: data, // keeps the place in the line and the number of messages sent
      select: waitSelect,
    });
    return toDto(row);
  }

  async leave(customerId: string, id: string): Promise<void> {
    await this.prisma.slotWait.deleteMany({ where: { id, customerId } });
  }

  /** A booking was cancelled or moved. Returns how many people were told. */
  async timeFreed(freed: FreedTime, now: Date = new Date()): Promise<number> {
    if (freed.slotEnd <= now) return 0;
    const salon = await this.prisma.salon.findUnique({
      where: { id: freed.salonId },
      select: {
        name: true,
        slug: true,
        bookingsPaused: true,
        city: { select: { slug: true, countryCode: true } },
      },
    });
    const zone = await this.availability.getSalonTimeZone(freed.salonId);
    if (!salon || salon.bookingsPaused || !zone) return 0;
    const day = utcToZonedDateStr(freed.slotStart, zone);
    // Everyone's days that are over leave here too, so nothing is kept for long.
    await this.prisma.slotWait.deleteMany({
      where: {
        day: { lt: addZonedCalendarDays(utcToZonedDateStr(now, zone), -2) },
      },
    });
    const waiting = await this.prisma.slotWait.findMany({
      where: {
        salonId: freed.salonId,
        day,
        toldCount: { lt: SLOT_WAIT_MESSAGES },
        ...(freed.customerId ? { customerId: { not: freed.customerId } } : {}),
        customer: { deletedAt: null },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
      select: {
        ...waitSelect,
        customerId: true,
        toldCount: true,
        knownStarts: true,
        customer: { select: { preferredLanguage: true } },
      },
    });

    let told = 0;
    for (const wait of waiting) {
      if (told >= SLOT_WAIT_TELL_AT_ONCE) break;
      // A service or barber that is gone since then must not cost the next person their message.
      const slots = await this.availability
        .getAvailability(
          freed.salonId,
          wait.serviceIds,
          day,
          wait.staffId ?? undefined,
        )
        .catch(() => []);
      const slot = openedSlot(slots, freed, wait.knownStarts);
      if (!slot) continue;
      // Two cancellations at the same moment: only one of them may use this message.
      const claim = await this.prisma.slotWait.updateMany({
        where: { id: wait.id, toldCount: wait.toldCount },
        data: {
          toldCount: { increment: 1 },
          knownStarts: { push: new Date(slot.slotStart) },
        },
      });
      if (claim.count === 0) continue;
      await this.tell(wait, slot, freed.salonId, salon, zone, day);
      told += 1;
    }
    return told;
  }

  private async tell(
    wait: {
      customerId: string;
      serviceIds: string[];
      staffId: string | null;
      customer: { preferredLanguage: string | null };
    },
    slot: AvailabilitySlotDto,
    salonId: string,
    salon: {
      name: string;
      slug: string;
      city: { slug: string; countryCode: string };
    },
    zone: string,
    day: string,
  ): Promise<void> {
    const language = wait.customer.preferredLanguage as Language | null;
    const when = formatZonedDateTime(
      slot.slotStart,
      zone,
      language === Language.HI ? 'hi-IN' : 'en-IN',
      { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
    );
    const path = `book/${salon.slug}?${new URLSearchParams({
      country: salon.city.countryCode.toLowerCase(),
      city: salon.city.slug,
      serviceId: wait.serviceIds.join(','),
      ...(wait.staffId ? { staffId: wait.staffId } : {}),
      date: day,
    }).toString()}`;
    await this.notifications.notify(
      wait.customerId,
      'booking.time_open',
      { salonId, salonName: salon.name, serviceName: `${salon.name}, ${when}` },
      path,
    );
    if (
      !(await this.push.isPushAllowed(
        wait.customerId,
        NotificationCategory.BOOKING_UPDATES,
      ))
    )
      return;
    await this.push.dispatchToUser(wait.customerId, {
      ...pushCopyFor(language).timeOpen({ shopName: salon.name, when }),
      data: { type: 'booking.time_open', salonId, path },
      channelId: 'booking-updates',
      sound: 'default',
      priority: 'high',
      expiresAt: new Date(slot.slotStart),
    });
  }
}

const toDto = (row: {
  id: string;
  day: string;
  serviceIds: string[];
  staffId: string | null;
}): SlotWaitDto => ({
  id: row.id,
  date: row.day,
  serviceIds: row.serviceIds,
  staffId: row.staffId,
});
