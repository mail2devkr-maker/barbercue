import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  Role,
  talentAvailableNowSchema,
  talentBookingReasonSchema,
  talentCorrectionSchema,
  talentDecisionSchema,
  talentDisputeSchema,
  talentExtensionSchema,
  talentHoursSchema,
  talentIncentiveSchema,
  talentInstantProfileSchema,
  talentPaySchema,
  talentResolveSchema,
  talentScanSchema,
  talentShiftApplySchema,
  talentShiftSchema,
  talentShiftSearchSchema,
  talentTimeOffSchema,
  TALENT_BOOKING_STATUS,
  type AuthenticatedUser,
  type TalentInstantProfileInput,
  type TalentShiftInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe as Zod } from '../common/pipes/zod-validation.pipe';
import { TalentAttendanceService } from './talent-attendance.service';
import { TalentFeature, TalentGuard } from './talent-core';
import { TalentInstantService } from './talent-instant.service';

type User = AuthenticatedUser;
const WRITE = { default: { ttl: 60_000, limit: 30 } };
const profession = z.object({ profession: z.string().max(60).optional() });

/** Professional side. Finding new shifts needs the flag; shifts already agreed do not. */
@Controller('talent/me/instant')
@UseGuards(TalentGuard)
export class TalentMyInstantController {
  constructor(private readonly instant: TalentInstantService) {}
  @Get()
  profile(@CurrentUser() u: User) {
    return this.instant.profile(u.id);
  }
  @Put()
  @TalentFeature('instantHiring')
  save(
    @CurrentUser() u: User,
    @Body(new Zod(talentInstantProfileSchema)) b: TalentInstantProfileInput,
  ) {
    return this.instant.saveProfile(u.id, b);
  }
  @Put('now')
  @TalentFeature('instantHiring')
  now(
    @CurrentUser() u: User,
    @Body(new Zod(talentAvailableNowSchema))
    b: z.infer<typeof talentAvailableNowSchema>,
  ) {
    return this.instant.availableNow(u.id, b.hours);
  }
  @Post('time-off')
  @Throttle(WRITE)
  timeOff(
    @CurrentUser() u: User,
    @Body(new Zod(talentTimeOffSchema)) b: z.infer<typeof talentTimeOffSchema>,
  ) {
    return this.instant.addTimeOff(u.id, b.startsAt, b.endsAt);
  }
  @Delete('time-off/:id')
  removeTimeOff(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.instant.removeTimeOff(u.id, id);
  }
  @Get('shifts')
  @TalentFeature('instantHiring')
  shifts(
    @CurrentUser() u: User,
    @Query(new Zod(talentShiftSearchSchema))
    q: z.infer<typeof talentShiftSearchSchema>,
  ) {
    return this.instant.search(u.id, q);
  }
  @Post('shifts/:id/take')
  @TalentFeature('instantHiring')
  @Throttle(WRITE)
  take(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentShiftApplySchema))
    b: z.infer<typeof talentShiftApplySchema>,
  ) {
    return this.instant.take(u.id, id, b);
  }
  @Get('bookings')
  bookings(@CurrentUser() u: User) {
    return this.instant.myBookings(u.id);
  }
  @Get('earnings')
  earnings(@CurrentUser() u: User) {
    return this.instant.earnings(u.id);
  }
}

@Controller('talent/employers/:id/instant')
@UseGuards(TalentGuard)
export class TalentEmployerInstantController {
  constructor(private readonly instant: TalentInstantService) {}
  @Get()
  list(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.instant.employerShifts(u.id, id);
  }
  @Post()
  @TalentFeature('instantHiring')
  @Throttle(WRITE)
  create(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentShiftSchema)) b: TalentShiftInput,
  ) {
    return this.instant.createShift(u.id, id, b);
  }
  @Get('nearby')
  @TalentFeature('instantHiring')
  nearby(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new Zod(profession)) q: z.infer<typeof profession>,
  ) {
    return this.instant.nearby(u.id, id, q.profession);
  }
  @Get(':sid')
  one(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sid', ParseUUIDPipe) sid: string,
  ) {
    return this.instant.employerShift(u.id, id, sid);
  }
  @Post(':sid/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sid', ParseUUIDPipe) sid: string,
    @Body(new Zod(talentBookingReasonSchema))
    b: z.infer<typeof talentBookingReasonSchema>,
  ) {
    return this.instant.cancelShift(u.id, id, sid, b.reason);
  }
}

/** One booking, both sides. Each service method decides which side may act. */
@Controller('talent/bookings')
@UseGuards(TalentGuard)
export class TalentBookingController {
  constructor(
    private readonly instant: TalentInstantService,
    private readonly att: TalentAttendanceService,
  ) {}
  @Post('scan')
  @HttpCode(200)
  // Guessing is hopeless (50 bits) and slow.
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  scan(
    @CurrentUser() u: User,
    @Body(new Zod(talentScanSchema)) b: z.infer<typeof talentScanSchema>,
  ) {
    return this.att.scan(u.id, b);
  }
  @Post('changes/:id')
  @HttpCode(200)
  decide(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentDecisionSchema))
    b: z.infer<typeof talentDecisionSchema>,
  ) {
    return this.att.decide(u.id, id, b.approve);
  }
  @Post('payments/:id')
  @HttpCode(200)
  answerPayment(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentDecisionSchema))
    b: z.infer<typeof talentDecisionSchema>,
  ) {
    return this.att.answerPayment(u.id, id, b.approve);
  }
  @Post(':id/answer')
  @HttpCode(200)
  answer(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentDecisionSchema))
    b: z.infer<typeof talentDecisionSchema>,
  ) {
    return this.instant.answer(u.id, id, b.approve);
  }
  @Post(':id/withdraw')
  @HttpCode(200)
  withdraw(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.instant.withdraw(u.id, id);
  }
  @Post(':id/select')
  @HttpCode(200)
  select(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.instant.select(u.id, id);
  }
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentBookingReasonSchema))
    b: z.infer<typeof talentBookingReasonSchema>,
  ) {
    return this.instant.cancel(u.id, id, b.reason);
  }
  @Post(':id/no-show')
  @HttpCode(200)
  noShow(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.instant.noShow(u.id, id);
  }
  @Post(':id/replacement')
  @HttpCode(200)
  replacement(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.instant.replacement(u.id, id);
  }
  @Post(':id/code/in')
  @HttpCode(200)
  @Throttle(WRITE)
  codeIn(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.att.issue(u.id, id, 'IN');
  }
  @Post(':id/code/out')
  @HttpCode(200)
  @Throttle(WRITE)
  codeOut(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.att.issue(u.id, id, 'OUT');
  }
  @Post(':id/start')
  @HttpCode(200)
  start(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.att.confirmStart(u.id, id);
  }
  @Post(':id/hours')
  @HttpCode(200)
  hours(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentHoursSchema)) b: z.infer<typeof talentHoursSchema>,
  ) {
    return this.att.confirmHours(u.id, id, b.breakMinutes);
  }
  @Post(':id/extension')
  @Throttle(WRITE)
  extension(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentExtensionSchema))
    b: z.infer<typeof talentExtensionSchema>,
  ) {
    return this.att.proposeExtension(u.id, id, b.minutes);
  }
  @Post(':id/correction')
  @Throttle(WRITE)
  correction(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentCorrectionSchema))
    b: z.infer<typeof talentCorrectionSchema>,
  ) {
    return this.att.proposeCorrection(u.id, id, b);
  }
  @Post(':id/incentive')
  @HttpCode(200)
  incentive(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentIncentiveSchema))
    b: z.infer<typeof talentIncentiveSchema>,
  ) {
    return this.att.incentive(u.id, id, b.incentivePaise);
  }
  @Post(':id/paid')
  @Throttle(WRITE)
  paid(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentPaySchema)) b: z.infer<typeof talentPaySchema>,
  ) {
    return this.att.markPaid(u.id, id, b);
  }
  @Post(':id/dispute')
  @Throttle(WRITE)
  dispute(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentDisputeSchema)) b: z.infer<typeof talentDisputeSchema>,
  ) {
    return this.att.dispute(u.id, id, b);
  }
}

const listQuery = z.object({
  status: z.enum(TALENT_BOOKING_STATUS).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
/** Not behind the flags: disputes and payments must stay resolvable. */
@Controller('talent/admin/instant')
@Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
export class TalentInstantAdminController {
  constructor(private readonly att: TalentAttendanceService) {}
  @Get('bookings')
  bookings(@Query(new Zod(listQuery)) q: z.infer<typeof listQuery>) {
    return this.att.adminBookings(q);
  }
  @Get('urgent')
  urgent() {
    return this.att.adminUrgent();
  }
  @Post('disputes/:id/resolve')
  @HttpCode(200)
  @Roles(Role.PLATFORM_ADMIN)
  resolve(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentResolveSchema)) b: z.infer<typeof talentResolveSchema>,
  ) {
    return this.att.resolve(u.id, id, b.payablePaise, b.note);
  }
}
