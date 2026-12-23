import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  QUEUE_ENTRIES_HISTORY_PATH,
  QUEUE_ENTRIES_PATH,
  Role,
  queueFeedbackSchema,
  type AuthenticatedUser,
  type QueueFeedbackInput,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { QueueService } from './queue.service';
import { QueueFeedbackService } from './queue-feedback.service';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

@Controller(QUEUE_ENTRIES_PATH)
@Roles(Role.CUSTOMER)
export class QueueEntriesController {
  constructor(private readonly queueService: QueueService, private readonly feedback: QueueFeedbackService) {}

  @Get('mine/active')
  getMyActiveEntry(@CurrentUser() user: AuthenticatedUser) {
    return this.queueService.getActiveForCustomer(user.id);
  }

  @Get('mine/feedback-pending')
  getPendingFeedback(@CurrentUser() user: AuthenticatedUser) {
    return this.feedback.pendingForCustomer(user.id);
  }

  @Get(QUEUE_ENTRIES_HISTORY_PATH)
  getMyHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ) {
    const parsed = limit === undefined ? undefined : Number(limit);
    if (parsed !== undefined && !Number.isFinite(parsed)) {
      throw new BadRequestException('limit must be a number.');
    }
    return this.queueService.listHistoryForCustomer(user.id, parsed);
  }

  // Customer self-report is advisory; only shop staff may mark arrivedAt authoritative.
  @Post(':id/arrival-response')
  reportArrival(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { arrived?: unknown },
  ) {
    if (typeof body?.arrived !== 'boolean') {
      throw new BadRequestException('Arrival response must be true or false.');
    }
    return this.queueService.respondArrival(id, body.arrived, { customerId: user.id });
  }

  // Customers may leave a standalone Live Queue while WAITING or CALLED (including
  // assigned-but-not-started). Appointment check-ins use the booking cancellation flow.
  @Post(':id/cancel')
  cancelMyEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.queueService.cancelByCustomer(user.id, id);
  }

  // Feedback for a COMPLETED Live Queue visit (Review needs a booking, so this has its own table).
  @Get(':id/feedback')
  getFeedback(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.feedback.get(id, { customerId: user.id });
  }

  @Post(':id/feedback')
  submitFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(queueFeedbackSchema)) body: QueueFeedbackInput,
  ) {
    return this.feedback.submit(id, { customerId: user.id }, body);
  }
}
