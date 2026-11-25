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
  talentAssessmentResultSchema,
  talentAssessmentSchema,
  talentContestSchema,
  talentInterviewCloseSchema,
  talentInterviewReplySchema,
  talentInterviewSchema,
  talentInviteReplySchema,
  talentInviteSchema,
  talentJoinSchema,
  talentManagedRequestSchema,
  talentManagedUpdateSchema,
  talentNoteSchema,
  talentOfferReplySchema,
  talentOfferSchema,
  talentProSearchSchema,
  talentReasonSchema,
  talentStaffSchema,
  TALENT_INTERVIEW_STATUS,
  TALENT_PLACEMENT_STATUS,
  TALENT_REQUEST_STATUS,
  type AuthenticatedUser,
  type TalentInterviewInput,
  type TalentManagedRequestInput,
  type TalentManagedUpdate,
  type TalentOfferInput,
  type TalentProSearch,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe as Zod } from '../common/pipes/zod-validation.pipe';
import { TalentFeature, TalentGuard } from './talent-core';
import { TalentHiringService } from './talent-hiring.service';
import { TalentManagedService } from './talent-managed.service';

const WRITE = { default: { ttl: 60_000, limit: 30 } };
type User = AuthenticatedUser;
const boardQuery = z.object({ vacancyId: z.string().uuid().optional() });
const page = z.coerce.number().int().min(1).max(500).default(1);
const decide = z.object({
  approve: z.boolean(),
  note: z.string().trim().min(5).max(1000),
});
const noteOnly = z.object({ note: z.string().trim().min(5).max(600) });

/** Candidate side of hiring. Only the candidate can confirm attendance, an offer and their start date. */
@Controller('talent/me/hiring')
@UseGuards(TalentGuard)
export class TalentMyHiringController {
  constructor(
    private readonly hiring: TalentHiringService,
    private readonly managed: TalentManagedService,
  ) {}
  @Get()
  mine(@CurrentUser() u: User) {
    return this.hiring.mine(u.id);
  }
  @Post('interviews/:id/reply')
  @HttpCode(200)
  reply(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentInterviewReplySchema))
    b: z.infer<typeof talentInterviewReplySchema>,
  ) {
    return this.hiring.replyInterview(u.id, id, b.reply, b.note ?? null);
  }
  @Post('interviews/:id/attended')
  @HttpCode(200)
  attended(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.hiring.confirmAttended(u.id, id);
  }
  @Post('interviews/:id/contest')
  @HttpCode(200)
  contest(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentContestSchema)) b: z.infer<typeof talentContestSchema>,
  ) {
    return this.hiring.contestNoShow(u.id, id, b.reason);
  }
  @Post('offers/:id/reply')
  @HttpCode(200)
  offer(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentOfferReplySchema))
    b: z.infer<typeof talentOfferReplySchema>,
  ) {
    return this.hiring.replyOffer(u.id, id, b.accept, b.reason ?? null);
  }
  @Post('placements/:id/start')
  @HttpCode(200)
  start(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentJoinSchema)) b: z.infer<typeof talentJoinSchema>,
  ) {
    return this.hiring.professionalStart(u.id, id, b.startDate);
  }
  @Post('placements/:id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentReasonSchema)) b: z.infer<typeof talentReasonSchema>,
  ) {
    return this.hiring.professionalCancelJoining(u.id, id, b.reason);
  }
  @Post('invitations/:id/reply')
  @HttpCode(200)
  invitation(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentInviteReplySchema))
    b: z.infer<typeof talentInviteReplySchema>,
  ) {
    return this.managed.replyInvitation(u.id, id, b);
  }
}

/** Employer side. Stays available when new posting is switched off, so running hires can finish. */
@Controller('talent/employers/:id')
@UseGuards(TalentGuard)
export class TalentEmployerHiringController {
  constructor(
    private readonly hiring: TalentHiringService,
    private readonly managed: TalentManagedService,
  ) {}
  @Get('board')
  board(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new Zod(boardQuery)) q: z.infer<typeof boardQuery>,
  ) {
    return this.hiring.board(u.id, id, q.vacancyId);
  }
  @Get('hiring')
  lists(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.hiring.employerLists(u.id, id);
  }
  @Get('applications/:aid')
  detail(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
  ) {
    return this.hiring.detail(u.id, id, aid);
  }
  @Post('applications/:aid/notes')
  @Throttle(WRITE)
  note(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @Body(new Zod(talentNoteSchema)) b: z.infer<typeof talentNoteSchema>,
  ) {
    return this.hiring.addNote(u.id, id, aid, b.body);
  }
  @Post('applications/:aid/interviews')
  @Throttle(WRITE)
  schedule(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @Body(new Zod(talentInterviewSchema)) b: TalentInterviewInput,
  ) {
    return this.hiring.scheduleInterview(u.id, id, aid, b);
  }
  @Put('interviews/:iid')
  reschedule(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('iid', ParseUUIDPipe) iid: string,
    @Body(new Zod(talentInterviewSchema)) b: TalentInterviewInput,
  ) {
    return this.hiring.reschedule(u.id, id, iid, b);
  }
  @Post('interviews/:iid/close')
  @HttpCode(200)
  close(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('iid', ParseUUIDPipe) iid: string,
    @Body(new Zod(talentInterviewCloseSchema))
    b: z.infer<typeof talentInterviewCloseSchema>,
  ) {
    return this.hiring.closeInterview(u.id, id, iid, b);
  }
  @Post('applications/:aid/assessments')
  @Throttle(WRITE)
  assessment(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @Body(new Zod(talentAssessmentSchema))
    b: z.infer<typeof talentAssessmentSchema>,
  ) {
    return this.hiring.addAssessment(u.id, id, aid, b);
  }
  @Post('assessments/:xid/result')
  @HttpCode(200)
  assess(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('xid', ParseUUIDPipe) xid: string,
    @Body(new Zod(talentAssessmentResultSchema))
    b: z.infer<typeof talentAssessmentResultSchema>,
  ) {
    return this.hiring.assess(u.id, id, xid, b);
  }
  @Post('applications/:aid/offers')
  @Throttle(WRITE)
  offer(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @Body(new Zod(talentOfferSchema)) b: TalentOfferInput,
  ) {
    return this.hiring.makeOffer(u.id, id, aid, b);
  }
  @Post('offers/:oid/withdraw')
  @HttpCode(200)
  withdraw(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('oid', ParseUUIDPipe) oid: string,
    @Body(new Zod(talentReasonSchema)) b: z.infer<typeof talentReasonSchema>,
  ) {
    return this.hiring.withdrawOffer(u.id, id, oid, b.reason);
  }
  @Post('applications/:aid/start')
  @HttpCode(200)
  start(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @Body(new Zod(talentJoinSchema)) b: z.infer<typeof talentJoinSchema>,
  ) {
    return this.hiring.employerStart(u.id, id, aid, b.startDate);
  }
  @Post('applications/:aid/cancel-joining')
  @HttpCode(200)
  cancelJoining(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @Body(new Zod(talentReasonSchema)) b: z.infer<typeof talentReasonSchema>,
  ) {
    return this.hiring.employerCancelJoining(u.id, id, aid, b.reason);
  }
  @Post('invitations')
  @TalentFeature('employerHiring')
  @Throttle(WRITE)
  invite(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentInviteSchema)) b: z.infer<typeof talentInviteSchema>,
  ) {
    return this.managed.employerInvite(u.id, id, b);
  }
  @Get('managed')
  requests(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.managed.employerRequests(u.id, id);
  }
  @Post('managed')
  @TalentFeature('employerHiring')
  @Throttle(WRITE)
  request(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentManagedRequestSchema)) b: TalentManagedRequestInput,
  ) {
    return this.managed.createRequest(u.id, id, b);
  }
  @Post('managed/:rid/cancel')
  @HttpCode(200)
  cancelRequest(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('rid', ParseUUIDPipe) rid: string,
    @Body(new Zod(talentReasonSchema)) b: z.infer<typeof talentReasonSchema>,
  ) {
    return this.managed.employerCancel(u.id, id, rid, b.reason);
  }
  @Post('placements/:pid/replacement')
  @HttpCode(200)
  replacement(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pid', ParseUUIDPipe) pid: string,
    @Body(new Zod(talentReasonSchema)) b: z.infer<typeof talentReasonSchema>,
  ) {
    return this.managed.requestReplacement(u.id, id, pid, b.reason);
  }
}

const VIEW = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER];
const status = <T extends readonly [string, ...string[]]>(v: T) =>
  z.object({ status: z.enum(v).optional(), page });

/** Internal hiring desk. Not behind the flags, so existing hires can always be resolved. */
@Controller('talent/admin/hiring')
@Roles(...VIEW, Role.HR_ADMIN, Role.SALES_ADMIN)
export class TalentHiringAdminController {
  constructor(
    private readonly hiring: TalentHiringService,
    private readonly managed: TalentManagedService,
  ) {}
  @Get('me')
  async me(@CurrentUser() u: User) {
    return this.managed.staff(u).catch(() => ({ all: false, role: null }));
  }
  @Get('requests')
  requests(
    @CurrentUser() u: User,
    @Query(new Zod(status(TALENT_REQUEST_STATUS)))
    q: { status?: string; page: number },
  ) {
    return this.managed.staffList(u, q);
  }
  @Put('requests/:id')
  update(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentManagedUpdateSchema)) b: TalentManagedUpdate,
  ) {
    return this.managed.staffUpdate(u, id, b);
  }
  @Get('requests/:id/pipeline')
  pipeline(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.managed.staffPipeline(u, id);
  }
  @Get('requests/:id/professionals')
  search(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new Zod(talentProSearchSchema)) q: TalentProSearch,
  ) {
    return this.managed.staffSearch(u, id, q);
  }
  @Post('requests/:id/invitations')
  invite(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentInviteSchema)) b: z.infer<typeof talentInviteSchema>,
  ) {
    return this.managed.staffInvite(u, id, b);
  }
  @Post('placements/:id/replacement')
  @HttpCode(200)
  replacement(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(decide)) b: z.infer<typeof decide>,
  ) {
    return this.managed.resolveReplacement(u, id, b.approve, b.note);
  }
  @Get('placements')
  @Roles(...VIEW)
  placements(
    @Query(new Zod(status(TALENT_PLACEMENT_STATUS)))
    q: {
      status?: string;
      page: number;
    },
  ) {
    return this.managed.adminPlacements(q);
  }
  @Post('placements/:id/cancel')
  @HttpCode(200)
  @Roles(Role.PLATFORM_ADMIN)
  cancel(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(noteOnly)) b: z.infer<typeof noteOnly>,
  ) {
    return this.hiring.adminCancelJoining(u.id, id, b.note);
  }
  @Get('interviews')
  @Roles(...VIEW)
  interviews(
    @Query(new Zod(status(TALENT_INTERVIEW_STATUS)))
    q: {
      status?: string;
      page: number;
    },
  ) {
    return this.managed.adminInterviews(q);
  }
  @Get('staff')
  @Roles(Role.PLATFORM_ADMIN)
  staff() {
    return this.managed.staffMembers();
  }
  @Post('staff')
  @Roles(Role.PLATFORM_ADMIN)
  grant(
    @CurrentUser() u: User,
    @Body(new Zod(talentStaffSchema)) b: z.infer<typeof talentStaffSchema>,
  ) {
    return this.managed.grant(u.id, b.email, b.role);
  }
  @Delete('staff/:userId')
  @Roles(Role.PLATFORM_ADMIN)
  revoke(
    @CurrentUser() u: User,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.managed.revoke(u.id, userId);
  }
}
