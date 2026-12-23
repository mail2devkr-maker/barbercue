import { Injectable } from '@nestjs/common';
import { POPULARITY_WINDOW_DAYS, rankPopular } from '@barbercue/shared';
import type { PopularServicesDto } from '@barbercue/shared';
import { BookingStatus, Prisma, QueueEntryStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Visits that did not (or will not) happen say nothing about what customers choose. */
const NOT_A_VISIT_BOOKING = [
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
  BookingStatus.EXPIRED,
];
const NOT_A_VISIT_QUEUE = [
  QueueEntryStatus.CANCELLED,
  QueueEntryStatus.NO_SHOW,
  QueueEntryStatus.EXPIRED,
];

/**
 * What customers really chose recently: appointments plus Live Queue walk-ins. An appointment that
 * was checked in also has a queue entry, so queue entries linked to a booking are skipped rather
 * than counted twice.
 */
@Injectable()
export class ServicePopularityService {
  constructor(private readonly prisma: PrismaService) {}

  /** Visits per service id in the last POPULARITY_WINDOW_DAYS, for the salons matching `salon`. */
  async countVisits(
    salon: Prisma.SalonWhereInput,
  ): Promise<Map<string, number>> {
    const since = new Date(Date.now() - POPULARITY_WINDOW_DAYS * 86_400_000);
    const walkIn: Prisma.QueueEntryWhereInput = {
      salon,
      bookingId: null,
      joinedAt: { gte: since },
      status: { notIn: NOT_A_VISIT_QUEUE },
    };
    const [booked, joined, addOns] = await Promise.all([
      this.prisma.bookingService.groupBy({
        by: ['serviceId'],
        where: {
          booking: {
            salon,
            createdAt: { gte: since },
            status: { notIn: NOT_A_VISIT_BOOKING },
          },
        },
        _count: { _all: true },
      }),
      this.prisma.queueEntry.groupBy({
        by: ['serviceId'],
        where: { ...walkIn, serviceId: { not: null } },
        _count: { _all: true },
      }),
      // Every walk-in service after the first is stored as an add-on.
      this.prisma.queueEntryAddOn.groupBy({
        by: ['serviceId'],
        where: { queueEntry: walkIn },
        _count: { _all: true },
      }),
    ]);
    const counts = new Map<string, number>();
    for (const row of [...booked, ...joined, ...addOns]) {
      if (row.serviceId)
        counts.set(
          row.serviceId,
          (counts.get(row.serviceId) ?? 0) + row._count._all,
        );
    }
    return counts;
  }

  /** One salon's popular services: ids only, so its visit numbers are never published. */
  async popularForSalon(salonId: string): Promise<PopularServicesDto> {
    const [counts, active] = await Promise.all([
      this.countVisits({ id: salonId }),
      this.prisma.service.findMany({
        where: { salonId, isActive: true },
        select: { id: true },
      }),
    ]);
    const offered = new Set(active.map((service) => service.id));
    return {
      serviceIds: rankPopular(
        new Map([...counts].filter(([id]) => offered.has(id))),
      ),
      windowDays: POPULARITY_WINDOW_DAYS,
    };
  }
}
