import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  availabilityQuerySchema,
  staffListQuerySchema,
  type AvailabilityQueryInput,
  type StaffListQueryInput,
} from '@barbercue/shared';
import { Public } from '../auth/decorators/public.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AvailabilityService } from './availability.service';
import { CancellationPolicyService } from './cancellation-policy.service';
import { BookingPaymentInfoService } from './booking-payment-info.service';
import { ServicePopularityService } from './service-popularity.service';

/**
 * Mounted at `salons/:salonId/booking/...` — deliberately NOT a bare `salons/:salonId/staff`
 * shape. SalonsController's public discovery route (`GET salons/:countryCode/:citySlug/:salonSlug`,
 * three dynamic segments as of B9) sits under the same `salons` prefix and is a fully-wildcard
 * 3-segment pattern, so it structurally matches ANY 3-segment `salons/*` path — including this
 * controller's own routes (`salons/:salonId/booking/staff` etc. are also exactly 3 segments after
 * `salons/`). The literal `booking` segment does NOT make the two shapes non-overlapping (a
 * previous version of this comment claimed it did — that was wrong and caused a real production
 * bug: Nest/Express matches routes in registration order, not by pattern specificity, so whichever
 * controller's module is imported first in AppModule wins for ANY 3-segment `salons/*` path).
 * BookingsModule is now imported before SalonsModule in app.module.ts specifically so these routes
 * are tried first — see the comment there. If you add another `salons/:salonId/...` sub-resource,
 * either keep it behind a module imported before SalonsModule, or give it a different arity.
 *
 * Issue #13 Mission E: all three endpoints below are @Public() — browsing staff/availability/
 * cancellation terms is exactly the "see price + availability" step the desired customer journey
 * wants reachable before sign-in, and none of them return anything customer-specific (staff
 * names/working hours, open slots, policy terms — no booking, no PII). Only the actual booking
 * CREATE (BookingsController) still requires an authenticated customer.
 */
@Controller('salons/:salonId/booking')
export class BookingInfoController {
  constructor(
    private readonly availability: AvailabilityService,
    private readonly cancellationPolicyService: CancellationPolicyService,
    private readonly paymentInfoService: BookingPaymentInfoService,
    private readonly popularity: ServicePopularityService,
  ) {}

  // The zod pipe is scoped to the @Query() parameter specifically, not applied via a method-level
  // @UsePipes() — a method-level pipe runs against EVERY parameter, including @Param('salonId')
  // (a plain string), which fails these object-shaped query schemas with a confusing "Expected
  // object, received string" error.
  @Public()
  @Get('staff')
  listStaff(
    @Param('salonId') salonId: string,
    @Query(new ZodValidationPipe(staffListQuerySchema))
    query: StaffListQueryInput,
  ) {
    return this.availability.listQualifiedStaffForServices(salonId, query.serviceIds);
  }

  @Public()
  @Get('availability')
  getAvailability(
    @Param('salonId') salonId: string,
    @Query(new ZodValidationPipe(availabilityQuerySchema))
    query: AvailabilityQueryInput,
  ) {
    return this.availability.getAvailability(
      salonId,
      query.serviceIds,
      query.date,
      query.staffId,
      query.staffAware === 'true',
    );
  }

  @Public()
  @Get('cancellation-policy')
  getCancellationPolicy(@Param('salonId') salonId: string) {
    return this.cancellationPolicyService.getEffectivePolicy(salonId);
  }

  // Issue #13 Mission H — the public salon profile's "last 30 minutes" activity ticker.
  @Public()
  @Get('payment-info')
  getPaymentInfo(@Param('salonId') salonId: string) {
    return this.paymentInfoService.get(salonId);
  }

  /** Quick Picks and Popular badges on the service-selection step: ids only, never visit counts. */
  @Public()
  @Get('popular-services')
  getPopularServices(@Param('salonId') salonId: string) {
    return this.popularity.popularForSalon(salonId);
  }

  @Public()
  @Get('recent-activity')
  getRecentActivity(@Param('salonId') salonId: string) {
    return this.availability.getRecentActivity(salonId);
  }
}
