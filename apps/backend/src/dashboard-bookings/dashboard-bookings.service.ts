import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ARRIVAL_ALERT_LEAD_MINUTES,
  BookingErrorCode,
  BookingAttributionSource,
  BOOKING_ATTRIBUTION_SOURCES,
  BookingSource,
  BookingStatus,
  OWNER_BOOKING_FILTERS,
  decimalStringToPaise,
  paiseToRupees,
  summarizeServiceNames,
  type BookingServiceItemDto,
  type CancellationPolicyDto,
  type OwnerBookingDetailDto,
  type BookingAttributionSource as BookingAttributionSourceType,
  type OwnerBookingFilter,
  type PaginatedResult,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import {
  resolveSalonTimeZone,
  zonedDayBounds,
} from '../common/timezone/timezone';
import { bookingFeedback, queueVisitFeedback } from '../queue/feedback-link';
import { computeArrivalGuidance } from '../bookings/arrival-guidance';
import { resolveEffectiveBookingServices } from '../bookings/effective-booking-services';
import { CancellationPolicyService } from '../bookings/cancellation-policy.service';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

// Shared by list/getOne so the mapping to OwnerBookingDetailDto's fields never drifts across call
// sites — same pattern as bookings.service.ts's bookingDetailInclude. queueEntries is limited to
// the single most recent entry: that's the only one relevant to "who is actually assigned right
// now," and a booking practically only ever produces one check-in.
const ownerBookingInclude = {
  salon: {
    select: {
      name: true,
      slug: true,
      currency: true,
      addressLine: true,
      lat: true,
      lng: true,
      // Part 5: resolved into OwnerBookingDetailDto.salonTimezone below, same as
      // bookings.service.ts's customer-facing bookingDetailInclude.
      timezone: true,
      city: { select: { slug: true, countryCode: true } },
    },
  },
  service: { select: { name: true, durationMinutes: true, price: true } },
  // Multi-service booking core mission — same authoritative, snapshotted, ordered relation as
  // bookings.service.ts's customer-facing bookingDetailInclude; see BookingService's own doc
  // comment.
  services: { orderBy: { sortOrder: 'asc' } },
  preferredStaff: { select: { displayName: true } },
  customer: { select: { phone: true, email: true } },
  queueEntries: {
    select: {
      id: true,
      serviceCompletedAt: true,
      queueFeedback: { select: { rating: true, comment: true } },
      assignedStaffId: true,
      assignedStaff: { select: { displayName: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 1,
  },
  reviews: { select: { id: true, rating: true, comment: true } },
  attributionCampaign: { select: { source: true } },
} satisfies Prisma.BookingInclude;

type OwnerBookingWithDetails = Prisma.BookingGetPayload<{
  include: typeof ownerBookingInclude;
}>;

@Injectable()
export class DashboardBookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
    private readonly cancellationPolicy: CancellationPolicyService,
  ) {}

  async list(
    userId: string,
    salonId: string,
    filterRaw: string | undefined,
    cursor: string | undefined,
    limitRaw: string | undefined,
    from: string | undefined,
    to: string | undefined,
    date?: string,
    sourceRaw?: string,
  ): Promise<PaginatedResult<OwnerBookingDetailDto>> {
    await this.salonAccess.assertOwnerOrAdminAccess(userId, salonId);

    const filter = this.resolveFilter(filterRaw);
    const attributionSource = this.resolveAttributionSource(sourceRaw);
    const limit = this.resolveLimit(limitRaw);
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new AppException(
        BookingErrorCode.INVALID_FILTER,
        'date must be in YYYY-MM-DD form.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const where: Prisma.BookingWhereInput = {
      salonId,
      ...(attributionSource ? this.attributionWhere(attributionSource) : {}),
      ...(await this.filterWhere(filter, salonId)),
    };
    // `date` (the day scheduler) takes precedence over raw from/to — both exist to scope
    // slotStart, and a caller has no reason to send both. Reuses the exact same
    // zonedDayBoundsForSalon the 'today' filter already trusts, generalized to an arbitrary day,
    // so "what day is this in the salon's own timezone" is computed identically everywhere rather
    // than reimplemented (and potentially drifting) in whichever caller needs a specific date.
    if (date) {
      const { start, end } = await this.zonedDayBoundsForSalon(salonId, date);
      where.slotStart = { gte: start, lt: end };
    } else if (from || to) {
      where.slotStart = {
        ...(typeof where.slotStart === 'object' ? where.slotStart : {}),
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to) } : {}),
      };
    }

    // Today/upcoming/a specific date all read soonest-first (operationally "what's next" or "the
    // day's own order"); every outcome/history view reads most-recent-first, same convention as
    // bookings.service.ts's own listMine.
    const ascending = filter === 'today' || filter === 'upcoming' || !!date;

    const bookings = await this.prisma.booking.findMany({
      where,
      orderBy: { slotStart: ascending ? 'asc' : 'desc' },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: ownerBookingInclude,
    });
    const hasMore = bookings.length > limit;
    const page = hasMore ? bookings.slice(0, limit) : bookings;
    // One policy lookup per page, not per booking — same rationale as BookingNoShowService's own
    // per-salon policy cache, just simpler here since every row in one list() call shares a salonId.
    const policy = await this.cancellationPolicy.getEffectivePolicy(salonId);
    return {
      items: page.map((b) => this.toOwnerDetailDto(b, policy)),
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }

  async getOne(
    userId: string,
    salonId: string,
    bookingId: string,
  ): Promise<OwnerBookingDetailDto> {
    await this.salonAccess.assertOwnerOrAdminAccess(userId, salonId);
    // Scoped by salonId, not just id — an owner of salon A must never fetch a booking that
    // belongs to salon B even if they somehow know its id.
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, salonId },
      include: ownerBookingInclude,
    });
    if (!booking) {
      throw new AppException(
        BookingErrorCode.BOOKING_NOT_FOUND,
        'Booking not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    const policy = await this.cancellationPolicy.getEffectivePolicy(salonId);
    return this.toOwnerDetailDto(booking, policy);
  }

  private resolveFilter(filterRaw: string | undefined): OwnerBookingFilter {
    if (!filterRaw) return 'all';
    if (!(OWNER_BOOKING_FILTERS as readonly string[]).includes(filterRaw)) {
      throw new AppException(
        BookingErrorCode.INVALID_FILTER,
        `Unknown filter "${filterRaw}".`,
        HttpStatus.BAD_REQUEST,
      );
    }
    return filterRaw as OwnerBookingFilter;
  }

  private resolveAttributionSource(
    sourceRaw: string | undefined,
  ): BookingAttributionSourceType | undefined {
    if (!sourceRaw) return undefined;
    if (
      !(BOOKING_ATTRIBUTION_SOURCES as readonly string[]).includes(sourceRaw)
    ) {
      throw new AppException(
        BookingErrorCode.INVALID_FILTER,
        'Unknown booking attribution source.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return sourceRaw as BookingAttributionSourceType;
  }

  private attributionWhere(
    source: BookingAttributionSourceType,
  ): Prisma.BookingWhereInput {
    switch (source) {
      case BookingAttributionSource.FASTQUE_WEB:
        return { source: BookingSource.WEB, attributionCampaignId: null };
      case BookingAttributionSource.FASTQUE_APP:
        return { source: BookingSource.APP, attributionCampaignId: null };
      case BookingAttributionSource.WALK_IN:
        return { source: BookingSource.WALK_IN, attributionCampaignId: null };
      case BookingAttributionSource.IN_SHOP:
        return { source: BookingSource.IN_SHOP, attributionCampaignId: null };
      case BookingAttributionSource.FACEBOOK:
      case BookingAttributionSource.INSTAGRAM:
      case BookingAttributionSource.CHATGPT:
      case BookingAttributionSource.OTHER:
        return {
          attributionCampaign: {
            is: {
              source,
            },
          },
        };
      case BookingAttributionSource.UNKNOWN:
        return {
          attributionCampaignId: null,
          source: {
            notIn: [
              BookingSource.APP,
              BookingSource.WEB,
              BookingSource.WALK_IN,
              BookingSource.IN_SHOP,
            ],
          },
        };
    }
  }

  private resolveLimit(limitRaw: string | undefined): number {
    const parsed = limitRaw ? Number(limitRaw) : DEFAULT_PAGE_SIZE;
    if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_PAGE_SIZE;
    return Math.min(parsed, MAX_PAGE_SIZE);
  }

  private async filterWhere(
    filter: OwnerBookingFilter,
    salonId: string,
  ): Promise<Prisma.BookingWhereInput> {
    switch (filter) {
      case 'today': {
        const { start, end } = await this.zonedDayBoundsForSalon(salonId);
        return { slotStart: { gte: start, lt: end } };
      }
      case 'upcoming': {
        // Deliberately excludes today's own remaining slots — those belong to the `today` filter
        // — and only the still-actionable statuses, not a future booking someone already cancelled.
        const { end } = await this.zonedDayBoundsForSalon(salonId);
        return {
          slotStart: { gte: end },
          status: {
            in: [BookingStatus.CONFIRMED, BookingStatus.PENDING_PAYMENT],
          },
        };
      }
      case 'completed':
        return { status: BookingStatus.COMPLETED };
      case 'cancelled':
        return { status: BookingStatus.CANCELLED };
      case 'no_show':
        return { status: BookingStatus.NO_SHOW };
      case 'all':
        return {};
    }
  }

  /** Only queried for the 'today'/'upcoming' filters and the day scheduler's `date` param — every
   * other filter needs no timezone at all, so this stays a separate lookup rather than something
   * list() always pays for. `dateStr` (YYYY-MM-DD) picks an arbitrary day instead of today; noon
   * UTC on that calendar date is always safely inside it regardless of the salon's own offset, so
   * zonedDayBounds (which only uses the reference instant to derive which local date it falls on)
   * resolves the *requested* day, not whatever day that instant happens to be in UTC. */
  private async zonedDayBoundsForSalon(
    salonId: string,
    dateStr?: string,
  ): Promise<{ start: Date; end: Date }> {
    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: { timezone: true, city: { select: { countryCode: true } } },
    });
    const timeZone = salon
      ? resolveSalonTimeZone({
          timezone: salon.timezone,
          countryCode: salon.city.countryCode,
        })
      : null;
    const reference = dateStr ? new Date(`${dateStr}T12:00:00Z`) : new Date();
    const bounds = timeZone ? zonedDayBounds(reference, timeZone) : null;
    if (!bounds) {
      throw new AppException(
        BookingErrorCode.SALON_TIMEZONE_REQUIRED,
        'This salon has not set a timezone yet, so today/upcoming cannot be computed safely.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return { start: bounds.start, end: bounds.end };
  }

  private toOwnerDetailDto(
    booking: OwnerBookingWithDetails,
    policy: CancellationPolicyDto,
  ): OwnerBookingDetailDto {
    const latestEntry = booking.queueEntries[0];
    const hasCheckedIn = booking.queueEntries.length > 0;
    // P0 arrival-alert mission — server-computed so the owner UI never re-implements grace-period
    // math itself. Both flags are only ever true for a still-open, not-yet-arrived CONFIRMED
    // booking; see OwnerBookingDetailDto's own doc comment.
    const arrivalAlertDue =
      booking.status === BookingStatus.CONFIRMED &&
      !hasCheckedIn &&
      booking.slotStart.getTime() - ARRIVAL_ALERT_LEAD_MINUTES * 60_000 <=
        Date.now();
    const noShowEligible =
      booking.status === BookingStatus.CONFIRMED &&
      !hasCheckedIn &&
      booking.slotStart.getTime() +
        policy.appointmentArrivalGraceMinutes * 60_000 <=
        Date.now();
    // Production-safety hardening (P0 #2): falls back to the live Service join for a booking a
    // rolling-deploy old backend created with zero BookingService rows — see
    // resolveEffectiveBookingServices's own doc comment. The owner view must never show 0
    // duration, 0 price, or an empty service list/summary for such a booking.
    const effectiveServices = resolveEffectiveBookingServices(booking);
    return {
      id: booking.id,
      salonId: booking.salonId,
      customerId: booking.customerId,
      serviceId: booking.serviceId,
      slotStart: booking.slotStart.toISOString(),
      slotEnd: booking.slotEnd.toISOString(),
      status: booking.status,
      source: booking.source,
      attributionSource:
        booking.attributionCampaign?.source ??
        this.projectBookingSource(booking.source),
      preferredStaffId: booking.preferredStaffId,
      prepaymentRequiredAmount:
        booking.prepaymentRequiredAmount !== null
          ? Number(booking.prepaymentRequiredAmount)
          : null,
      cancellationChargeAmount:
        booking.cancellationChargeAmount !== null
          ? Number(booking.cancellationChargeAmount)
          : null,
      selectedStyleName: booking.selectedStyleName,
      styleLookId: booking.styleLookId ?? null,
      creditsRedeemedAmount:
        booking.creditsRedeemedAmount !== null
          ? Number(booking.creditsRedeemedAmount)
          : null,
      currency: booking.salon.currency,
      salonName: booking.salon.name,
      salonSlug: booking.salon.slug,
      citySlug: booking.salon.city.slug,
      salonCountryCode: booking.salon.city.countryCode,
      salonAddress: booking.salon.addressLine,
      salonLat: booking.salon.lat,
      salonLng: booking.salon.lng,
      salonTimezone: resolveSalonTimeZone({
        timezone: booking.salon.timezone,
        countryCode: booking.salon.city.countryCode,
      }),
      ...computeArrivalGuidance({
        status: booking.status,
        slotStart: booking.slotStart,
        checkInOpensMinutesBefore: booking.checkInOpensMinutesBefore,
        checkInDueGraceMinutes: booking.checkInDueGraceMinutes,
        hasCheckedIn: booking.queueEntries.length > 0,
      }),
      // Multi-service booking core mission — same combined-total/summary semantics as
      // bookings.service.ts's customer-facing toDetailDto; owner views must never show only the
      // first selected service (see this mission's explicit "owner booking views" requirement).
      serviceName: summarizeServiceNames(
        effectiveServices.map((s) => s.serviceName),
      ),
      serviceDurationMinutes: effectiveServices.reduce(
        (sum, s) => sum + s.durationMinutes,
        0,
      ),
      servicePrice: paiseToRupees(
        effectiveServices.reduce(
          (sum, s) => sum + decimalStringToPaise(s.price.toString()),
          0,
        ),
      ),
      services: effectiveServices.map((s): BookingServiceItemDto => ({
        serviceId: s.serviceId,
        name: s.serviceName,
        durationMinutes: s.durationMinutes,
        price: Number(s.price),
      })),
      payableAmount: paiseToRupees(
        Math.max(
          0,
          effectiveServices.reduce(
            (sum, s) => sum + decimalStringToPaise(s.price.toString()),
            0,
          ) -
            decimalStringToPaise(
              (booking.creditsRedeemedAmount ?? '0').toString(),
            ),
        ),
      ),
      preferredStaffName: booking.preferredStaff?.displayName ?? null,
      customerPhone: booking.customer?.phone ?? booking.guestPhone ?? null,
      customerEmail: booking.customer?.email ?? null,
      guestName: booking.guestName,
      guestPhone: booking.guestPhone,
      internalNote: booking.internalNote,
      cancelledByActor: booking.cancelledByActor,
      cancellationReason: booking.cancellationReason,
      assignedStaffId: latestEntry?.assignedStaffId ?? null,
      assignedStaffName: latestEntry?.assignedStaff?.displayName ?? null,
      createdAt: booking.createdAt.toISOString(),
      updatedAt: booking.updatedAt.toISOString(),
      cancelledAt: booking.cancelledAt
        ? booking.cancelledAt.toISOString()
        : null,
      hasReview: booking.reviews.length > 0,
      hasCheckedIn,
      arrivalAlertDue,
      noShowEligible,
      customerComingAt: booking.customerComingAt?.toISOString() ?? null,
      visitCame: booking.visitCame,
      ...(booking.status === 'COMPLETED'
        ? {
            feedback: booking.customerId
              ? bookingFeedback(booking.reviews[0])
              : latestEntry
                ? queueVisitFeedback(latestEntry)
                : undefined,
          }
        : {}),
    };
  }

  private projectBookingSource(source: string): BookingAttributionSourceType {
    switch (source) {
      case BookingSource.WEB:
        return BookingAttributionSource.FASTQUE_WEB;
      case BookingSource.APP:
        return BookingAttributionSource.FASTQUE_APP;
      case BookingSource.WALK_IN:
        return BookingAttributionSource.WALK_IN;
      case BookingSource.IN_SHOP:
        return BookingAttributionSource.IN_SHOP;
      default:
        return BookingAttributionSource.UNKNOWN;
    }
  }
}
