import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import {
  DASHBOARD_PATHS,
  Role,
  respondToReviewSchema,
  updateReviewProfilesSchema,
  type AuthenticatedUser,
  type RespondToReviewInput,
  type UpdateReviewProfilesInput,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DashboardReviewsService } from './dashboard-reviews.service';

// Owner-only for ordinary staff — see DashboardReviewsService's own doc comment
// (customerPhone/customerEmail on every list item, same PII-sensitivity reasoning as
// DashboardBookingsController). PLATFORM_ADMIN is additionally allowed (Part 2 delegated shop
// management) — the service's own assertOwnerOrAdminAccess enforces ACTIVE-only + global-admin.
@Controller(DASHBOARD_PATHS.dashboard)
@Roles(Role.SALON_OWNER, Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
export class DashboardReviewsController {
  constructor(private readonly reviews: DashboardReviewsService) {}

  @Get(`${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.reviews}`)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('source') source?: string,
  ) {
    return this.reviews.list(user.id, salonId, cursor, limit, source);
  }

  @Get(`${DASHBOARD_PATHS.salons}/:salonId/queue-feedback`)
  listQueueFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.reviews.listQueueFeedback(user.id, salonId);
  }

  @Get(`${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.reviewProfiles}`)
  getReviewProfiles(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.reviews.getReviewProfiles(user.id, salonId);
  }

  @Put(`${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.reviewProfiles}`)
  updateReviewProfiles(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Body(new ZodValidationPipe(updateReviewProfilesSchema))
    body: UpdateReviewProfilesInput,
  ) {
    return this.reviews.updateReviewProfiles(user.id, salonId, body);
  }

  @Put(
    `${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.reviews}/:reviewId/${DASHBOARD_PATHS.response}`,
  )
  respond(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Param('reviewId') reviewId: string,
    @Body(new ZodValidationPipe(respondToReviewSchema))
    body: RespondToReviewInput,
  ) {
    return this.reviews.respond(user.id, salonId, reviewId, body.ownerResponse);
  }
}
