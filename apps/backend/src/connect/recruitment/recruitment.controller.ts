import {
  Body,
  CanActivate,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  recruitAgreementActionSchema,
  recruitAvailabilitySchema,
  recruitConnectionDecisionSchema,
  recruitConnectionRequestSchema,
  recruitContactSchema,
  recruitCounterSchema,
  recruitDiscoverQuerySchema,
  recruitFeedbackSchema,
  recruitInterviewDecisionSchema,
  recruitInterviewProposeSchema,
  recruitJobPostSchema,
  recruitJobQuerySchema,
  recruitOfferCreateSchema,
  recruitOfferDecisionSchema,
  recruitParticipantPatchSchema,
  recruitProProfileSchema,
  recruitShiftCreateSchema,
  RECRUIT_STARTERS,
  Role,
  type AuthenticatedUser,
} from '@barbercue/shared';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { ConnectAccessService } from '../connect-access.service';
import { connectFlag, connectNotFound } from '../connect-config';
import { videoInterviewsAvailable } from './recruitment-interviews.service';
import { ConnectRecruitmentInterviewsService } from './recruitment-interviews.service';
import { ConnectRecruitmentOffersService } from './recruitment-offers.service';
import { ConnectRecruitmentOpsService } from './recruitment-ops.service';
import { ConnectRecruitmentService } from './recruitment.service';

/** Same 404 as a missing route unless Connect and Connect Recruitment are both on. */
@Injectable()
export class RecruitEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (!connectFlag('CONNECT_RECRUITMENT_ENABLED')) throw connectNotFound();
    return true;
  }
}

const ADMIN_READ = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER];
const appStatusSchema = z.object({
  status: z.enum(['SHORTLISTED', 'REJECTED', 'ACKNOWLEDGED']),
});
const blockSchema = z.object({ on: z.boolean() });
const rangeSchema = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
const hiringSchema = z.object({ city: z.string().trim().max(80).optional() });
const appsQuery = z.object({ jobPostId: z.string().uuid().optional() });
const reschedule = recruitInterviewProposeSchema.omit({ applicationId: true });

function range(q: z.infer<typeof rangeSchema>, days = 30) {
  const to = q.to
    ? new Date(`${q.to}T23:59:59.999+05:30`)
    : new Date(Date.now() + 60 * 86_400_000);
  const from = q.from
    ? new Date(`${q.from}T00:00:00+05:30`)
    : new Date(to.getTime() - (days + 60) * 86_400_000);
  return { from, to };
}

/** Public, no sign-in: browse jobs. Returns post and salon public facts only. */
@Controller('connect/recruitment')
@UseGuards(RecruitEnabledGuard)
export class RecruitPublicController {
  constructor(private readonly core: ConnectRecruitmentService) {}

  @Public()
  @Get('status')
  status() {
    return {
      enabled: true,
      starters: RECRUIT_STARTERS,
      videoInterviews: videoInterviewsAvailable(),
      aiSuggestions: connectFlag('CONNECT_AI_ENABLED'),
    };
  }

  @Public()
  @Get('jobs')
  jobs(
    @Query(new ZodValidationPipe(recruitJobQuerySchema))
    q: z.infer<typeof recruitJobQuerySchema>,
  ) {
    return this.core.publicJobs(q, null);
  }

  @Public()
  @Get('jobs/:id')
  job(@Param('id', ParseUUIDPipe) id: string) {
    return this.core.publicJob(id, null);
  }
}

/** The professional's side. Any signed-in user can be a professional; no second account. */
@Controller('connect/recruitment/me')
@UseGuards(RecruitEnabledGuard)
export class RecruitMeController {
  constructor(
    private readonly core: ConnectRecruitmentService,
    private readonly offers: ConnectRecruitmentOffersService,
    private readonly ops: ConnectRecruitmentOpsService,
  ) {}

  @Get('profile')
  profile(@CurrentUser() u: AuthenticatedUser) {
    return this.core.myProfile(u.id);
  }

  @Put('profile')
  saveProfile(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitProProfileSchema))
    b: z.infer<typeof recruitProProfileSchema>,
  ) {
    return this.core.saveProfile(u.id, b);
  }

  @Put('availability')
  availability(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitAvailabilitySchema))
    b: z.infer<typeof recruitAvailabilitySchema>,
  ) {
    return this.core.setAvailability(u.id, b.availability, b.availableUntil);
  }

  @Get('jobs/:id')
  job(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.core.publicJob(id, u.id);
  }

  @Post('jobs/:id/contact')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  contact(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(recruitContactSchema))
    b: z.infer<typeof recruitContactSchema>,
  ) {
    return this.core.contactFromJob(u.id, id, b);
  }

  @Get('saved')
  saved(@CurrentUser() u: AuthenticatedUser) {
    return this.core.savedJobs(u.id);
  }

  @Post('saved/:jobId')
  @HttpCode(HttpStatus.OK)
  save(
    @CurrentUser() u: AuthenticatedUser,
    @Param('jobId', ParseUUIDPipe) id: string,
  ) {
    return this.core.toggleSave(u.id, id, true);
  }

  @Delete('saved/:jobId')
  unsave(
    @CurrentUser() u: AuthenticatedUser,
    @Param('jobId', ParseUUIDPipe) id: string,
  ) {
    return this.core.toggleSave(u.id, id, false);
  }

  @Get('hiring-salons')
  hiring(
    @CurrentUser() u: AuthenticatedUser,
    @Query(new ZodValidationPipe(hiringSchema)) q: z.infer<typeof hiringSchema>,
  ) {
    return this.core.hiringSalons(u.id, q.city);
  }

  @Post('follows/:salonId')
  @HttpCode(HttpStatus.OK)
  follow(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.core.follow(u.id, salonId, true);
  }

  @Delete('follows/:salonId')
  unfollow(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.core.follow(u.id, salonId, false);
  }

  @Get('requests')
  requests(@CurrentUser() u: AuthenticatedUser) {
    return this.core.myRequests(u.id);
  }

  @Post('requests/:id/decision')
  @HttpCode(HttpStatus.OK)
  decide(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(recruitConnectionDecisionSchema))
    b: z.infer<typeof recruitConnectionDecisionSchema>,
  ) {
    return this.core.decideRequest(u.id, id, b.decision);
  }

  @Get('schedule')
  schedule(@CurrentUser() u: AuthenticatedUser) {
    return this.offers.mySchedule(u.id);
  }

  @Get('analytics')
  analytics(@CurrentUser() u: AuthenticatedUser) {
    return this.ops.proAnalytics(u.id);
  }
}

/** The salon's hiring workspace. Owner or Connect manager only. */
@Controller('connect/recruitment/salons/:salonId')
@UseGuards(RecruitEnabledGuard)
export class RecruitSalonController {
  constructor(
    private readonly core: ConnectRecruitmentService,
    private readonly offers: ConnectRecruitmentOffersService,
    private readonly ops: ConnectRecruitmentOpsService,
  ) {}

  @Get('access')
  async access(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return { role: await this.core.salonRole(u.id, salonId) };
  }

  @Get('jobs')
  jobs(@Param('salonId') salonId: string, @CurrentUser() u: AuthenticatedUser) {
    return this.core.salonJobs(salonId, u.id);
  }

  @Post('jobs')
  createJob(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitJobPostSchema))
    b: z.infer<typeof recruitJobPostSchema>,
  ) {
    return this.core.createJob(salonId, u.id, b);
  }

  @Post('jobs/:jobId/close')
  @HttpCode(HttpStatus.OK)
  closeJob(
    @Param('salonId') salonId: string,
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.core.closeJob(salonId, u.id, jobId);
  }

  @Get('applications')
  applications(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
    @Query(new ZodValidationPipe(appsQuery)) q: z.infer<typeof appsQuery>,
  ) {
    return this.core.applications(salonId, u.id, q.jobPostId);
  }

  @Post('applications/:aid/status')
  @HttpCode(HttpStatus.OK)
  appStatus(
    @Param('salonId') salonId: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(appStatusSchema))
    b: z.infer<typeof appStatusSchema>,
  ) {
    return this.core.setApplicationStatus(salonId, u.id, aid, b.status);
  }

  @Get('discover')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  discover(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
    @Query(new ZodValidationPipe(recruitDiscoverQuerySchema))
    q: z.infer<typeof recruitDiscoverQuerySchema>,
  ) {
    return this.core.discover(salonId, u.id, q);
  }

  @Get('professionals/:proId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  profile(
    @Param('salonId') salonId: string,
    @Param('proId') proId: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.core.viewProfile(salonId, u.id, proId);
  }

  @Post('reach-out')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  reachOut(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitConnectionRequestSchema))
    b: z.infer<typeof recruitConnectionRequestSchema>,
  ) {
    return this.core.reachOut(salonId, u.id, b);
  }

  @Get('requests')
  requests(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.core.salonRequests(salonId, u.id);
  }

  @Get('shifts')
  shifts(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.offers.salonShifts(salonId, u.id);
  }

  @Post('shifts')
  createShift(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitShiftCreateSchema))
    b: z.infer<typeof recruitShiftCreateSchema>,
  ) {
    return this.offers.createShift(salonId, u.id, b);
  }

  @Get('schedule')
  schedule(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
    @Query(new ZodValidationPipe(rangeSchema)) q: z.infer<typeof rangeSchema>,
  ) {
    const r =
      q.from || q.to
        ? range(q)
        : {
            from: new Date(Date.now() - 7 * 86_400_000),
            to: new Date(Date.now() + 60 * 86_400_000),
          };
    return this.offers.salonSchedule(salonId, u.id, r.from, r.to);
  }

  @Get('past-hires')
  pastHires(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.offers.pastHires(salonId, u.id);
  }

  @Get('analytics')
  analytics(
    @Param('salonId') salonId: string,
    @CurrentUser() u: AuthenticatedUser,
    @Query(new ZodValidationPipe(rangeSchema)) q: z.infer<typeof rangeSchema>,
  ) {
    const to = q.to ? new Date(`${q.to}T23:59:59.999+05:30`) : new Date();
    const from = q.from
      ? new Date(`${q.from}T00:00:00+05:30`)
      : new Date(to.getTime() - 30 * 86_400_000);
    return this.ops.salonAnalytics(salonId, u.id, from, to);
  }
}

/** One recruitment conversation, either side. Every handler starts at the access gate. */
@Controller('connect/recruitment/conversations/:id')
@UseGuards(RecruitEnabledGuard)
export class RecruitConversationController {
  constructor(
    private readonly core: ConnectRecruitmentService,
    private readonly offers: ConnectRecruitmentOffersService,
    private readonly interviews: ConnectRecruitmentInterviewsService,
    private readonly ops: ConnectRecruitmentOpsService,
  ) {}

  private v(id: string, u: AuthenticatedUser) {
    return this.core.viewer(id, u.id);
  }

  @Get('context')
  async context(@Param('id') id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.core.context(await this.v(id, u));
  }

  @Post('block')
  @HttpCode(HttpStatus.OK)
  async block(
    @Param('id') id: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(blockSchema)) b: z.infer<typeof blockSchema>,
  ) {
    return this.core.setBlocked(await this.v(id, u), b.on);
  }

  @Get('offers')
  async listOffers(
    @Param('id') id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.offers.list(await this.v(id, u));
  }

  @Post('offers')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async createOffer(
    @Param('id') id: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitOfferCreateSchema))
    b: z.infer<typeof recruitOfferCreateSchema>,
  ) {
    return this.offers.create(await this.v(id, u), b);
  }

  @Get('offers/:oid')
  async offer(
    @Param('id') id: string,
    @Param('oid', ParseUUIDPipe) oid: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.offers.dto(await this.v(id, u), oid);
  }

  @Post('offers/:oid/counter')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async counter(
    @Param('id') id: string,
    @Param('oid', ParseUUIDPipe) oid: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitCounterSchema))
    b: z.infer<typeof recruitCounterSchema>,
  ) {
    return this.offers.counter(
      await this.v(id, u),
      oid,
      b.baseVersion,
      b.terms,
    );
  }

  @Post('offers/:oid/decision')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async decide(
    @Param('id') id: string,
    @Param('oid', ParseUUIDPipe) oid: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitOfferDecisionSchema))
    b: z.infer<typeof recruitOfferDecisionSchema>,
  ) {
    return this.offers.decide(await this.v(id, u), oid, b);
  }

  @Get('agreements/:aid')
  async agreement(
    @Param('id') id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.offers.agreement(await this.v(id, u), aid);
  }

  @Post('agreements/:aid/action')
  @HttpCode(HttpStatus.OK)
  async agreementAction(
    @Param('id') id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitAgreementActionSchema))
    b: z.infer<typeof recruitAgreementActionSchema>,
  ) {
    return this.offers.agreementAction(await this.v(id, u), aid, b);
  }

  @Post('agreements/:aid/feedback')
  @HttpCode(HttpStatus.OK)
  async feedback(
    @Param('id') id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitFeedbackSchema))
    b: z.infer<typeof recruitFeedbackSchema>,
  ) {
    return this.offers.feedback(await this.v(id, u), aid, b);
  }

  @Get('interviews')
  async listInterviews(
    @Param('id') id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.interviews.list(await this.v(id, u));
  }

  @Post('interviews')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async propose(
    @Param('id') id: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitInterviewProposeSchema))
    b: z.infer<typeof recruitInterviewProposeSchema>,
  ) {
    return this.interviews.propose(await this.v(id, u), b);
  }

  @Get('interviews/:iid')
  async interview(
    @Param('id') id: string,
    @Param('iid', ParseUUIDPipe) iid: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.interviews.one(await this.v(id, u), iid);
  }

  @Post('interviews/:iid/reschedule')
  @HttpCode(HttpStatus.OK)
  async reschedule(
    @Param('id') id: string,
    @Param('iid', ParseUUIDPipe) iid: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(reschedule)) b: z.infer<typeof reschedule>,
  ) {
    return this.interviews.reschedule(await this.v(id, u), iid, b);
  }

  @Post('interviews/:iid/decision')
  @HttpCode(HttpStatus.OK)
  async interviewDecision(
    @Param('id') id: string,
    @Param('iid', ParseUUIDPipe) iid: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitInterviewDecisionSchema))
    b: z.infer<typeof recruitInterviewDecisionSchema>,
  ) {
    return this.interviews.decide(await this.v(id, u), iid, b);
  }

  @Get('summary')
  async summary(@Param('id') id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.ops.summary(await this.v(id, u));
  }

  @Get('suggestions')
  async suggestions(
    @Param('id') id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.ops.suggestions(await this.v(id, u));
  }

  @Post('suggestions/:sid/dismiss')
  @HttpCode(HttpStatus.OK)
  async dismiss(
    @Param('id') id: string,
    @Param('sid', ParseUUIDPipe) sid: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.ops.dismissSuggestion(await this.v(id, u), sid);
  }
}

/** Inbox organisation for any Connect conversation the caller is part of (pin, favourite, labels…). */
@Controller('connect/conversations/:id/organise')
export class ConnectOrganiseController {
  constructor(
    private readonly access: ConnectAccessService,
    private readonly core: ConnectRecruitmentService,
  ) {}

  @Patch()
  async patch(
    @Param('id') id: string,
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(recruitParticipantPatchSchema))
    b: z.infer<typeof recruitParticipantPatchSchema>,
  ) {
    if (!connectFlag('FASTQUE_CONNECT_ENABLED')) throw connectNotFound();
    return this.core.patchParticipant(await this.access.load(id, u.id), b);
  }
}

/** Admin: recruitment health. Aggregates only; private content goes through the audited access flow. */
@Controller('connect/recruitment/admin')
@UseGuards(RecruitEnabledGuard)
export class RecruitAdminController {
  constructor(private readonly ops: ConnectRecruitmentOpsService) {}

  @Get('overview')
  @Roles(...ADMIN_READ)
  overview(
    @Query(new ZodValidationPipe(rangeSchema)) q: z.infer<typeof rangeSchema>,
  ) {
    const to = q.to ? new Date(`${q.to}T23:59:59.999+05:30`) : new Date();
    const from = q.from
      ? new Date(`${q.from}T00:00:00+05:30`)
      : new Date(to.getTime() - 30 * 86_400_000);
    return this.ops.adminOverview(from, to);
  }
}
