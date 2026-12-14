import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { z } from 'zod';
import {
  Role,
  talentApplySchema,
  talentAvailabilitySchema,
  talentEmployerSchema,
  talentFileMetaSchema,
  talentFilePatchSchema,
  talentHistorySchema,
  talentJobSearchSchema,
  talentPrivacySchema,
  talentProfileSchema,
  talentProSearchSchema,
  talentReferenceSchema,
  talentReportSchema,
  talentSkillsSchema,
  talentStageSchema,
  talentVacancySchema,
  TALENT_EMPLOYER_STATUS,
  TALENT_LIMITS,
  TALENT_STAGES,
  type AuthenticatedUser,
  type TalentEmployerInput,
  type TalentJobSearch,
  type TalentPrivacyInput,
  type TalentProfileInput,
  type TalentProSearch,
  type TalentVacancyInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe as Zod } from '../common/pipes/zod-validation.pipe';
import { TalentAdminService } from './talent-admin.service';
import { TalentFeature, TalentGuard, talentFlags } from './talent-core';
import { TalentEmployersService } from './talent-employers.service';
import { TalentJobsService } from './talent-jobs.service';
import { TalentProfessionalsService } from './talent-professionals.service';

const WRITE = { default: { ttl: 60_000, limit: 20 } };
const candidateQuery = z.object({
  vacancyId: z.string().uuid().optional(),
  stage: z.enum(TALENT_STAGES).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
const actionSchema = z.object({
  action: z.enum(['PUBLISH', 'PAUSE', 'REOPEN', 'CLOSE']),
});

function send(
  res: Response,
  f: { body: Buffer; mimeType: string },
  cache: string,
) {
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Cache-Control', cache);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Disposition', 'inline');
  res.send(f.body);
}

/** Anonymous browsing: live jobs from approved employers, and profiles made public by their owner. */
@Controller('talent/public')
@UseGuards(TalentGuard)
@Public()
export class TalentPublicController {
  constructor(
    private readonly jobs: TalentJobsService,
    private readonly pros: TalentProfessionalsService,
  ) {}

  @Get('flags')
  flags() {
    return talentFlags();
  }
  @Get('landing')
  landing() {
    return this.jobs.landing();
  }
  @Get('jobs')
  @TalentFeature('jobSearch')
  search(@Query(new Zod(talentJobSearchSchema)) q: TalentJobSearch) {
    return this.jobs.search(q);
  }
  @Get('jobs/:id')
  @TalentFeature('jobSearch')
  job(@Param('id', ParseUUIDPipe) id: string) {
    return this.jobs.publicVacancy(id);
  }
  @Get('professionals')
  @TalentFeature('publicProfiles')
  professionals(@Query(new Zod(talentProSearchSchema)) q: TalentProSearch) {
    return this.pros.search(this.pros.publicScope(), q);
  }
  @Get('professionals/:slug')
  @TalentFeature('publicProfiles')
  professional(@Param('slug') slug: string) {
    return this.pros.publicBySlug(slug.slice(0, 80));
  }
  @Get('files/:id')
  @TalentFeature('publicProfiles')
  @Throttle({ default: { ttl: 60_000, limit: 300 } })
  async file(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    // Short cache: switching a profile back to private takes effect within minutes everywhere.
    send(res, await this.pros.publicFile(id), 'public, max-age=300');
  }
}

/** Any signed-in account. Everything is scoped to the caller. */
@Controller('talent')
@UseGuards(TalentGuard)
export class TalentProfessionalController {
  constructor(
    private readonly pros: TalentProfessionalsService,
    private readonly jobs: TalentJobsService,
    private readonly admin: TalentAdminService,
  ) {}

  @Get('me')
  me(@CurrentUser() u: AuthenticatedUser) {
    return this.pros.mine(u.id);
  }
  @Put('me')
  @Throttle(WRITE)
  save(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new Zod(talentProfileSchema)) b: TalentProfileInput,
  ) {
    return this.pros.save(u.id, b);
  }
  @Delete('me')
  remove(@CurrentUser() u: AuthenticatedUser) {
    return this.pros.deleteProfile(u.id);
  }
  @Get('me/export')
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  exportData(@CurrentUser() u: AuthenticatedUser) {
    return this.pros.exportData(u.id);
  }
  @Put('me/availability')
  availability(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new Zod(talentAvailabilitySchema))
    b: z.infer<typeof talentAvailabilitySchema>,
  ) {
    return this.pros.setAvailability(u.id, b.availability);
  }
  @Put('me/privacy')
  privacy(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new Zod(talentPrivacySchema)) b: TalentPrivacyInput,
  ) {
    return this.pros.setPrivacy(u.id, b);
  }
  @Put('me/skills')
  skills(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new Zod(talentSkillsSchema)) b: z.infer<typeof talentSkillsSchema>,
  ) {
    return this.pros.setSkills(u.id, b.skills);
  }
  @Post('me/history')
  addHistory(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new Zod(talentHistorySchema)) b: z.infer<typeof talentHistorySchema>,
  ) {
    return this.pros.addHistory(u.id, b);
  }
  @Delete('me/history/:id')
  removeHistory(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pros.removeHistory(u.id, id);
  }
  @Post('me/references')
  addReference(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new Zod(talentReferenceSchema))
    b: z.infer<typeof talentReferenceSchema>,
  ) {
    return this.pros.addReference(u.id, b);
  }
  @Delete('me/references/:id')
  removeReference(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pros.removeReference(u.id, id);
  }
  @Put('me/blocks/:employerId')
  block(
    @CurrentUser() u: AuthenticatedUser,
    @Param('employerId', ParseUUIDPipe) id: string,
  ) {
    return this.pros.block(u.id, id, true);
  }
  @Delete('me/blocks/:employerId')
  unblock(
    @CurrentUser() u: AuthenticatedUser,
    @Param('employerId', ParseUUIDPipe) id: string,
  ) {
    return this.pros.block(u.id, id, false);
  }
  @Post('me/files')
  @Throttle(WRITE)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: TALENT_LIMITS.videoBytes, files: 1 },
    }),
  )
  upload(
    @CurrentUser() u: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new Zod(talentFileMetaSchema))
    b: z.infer<typeof talentFileMetaSchema>,
  ) {
    return this.pros.upload(u.id, file, b);
  }
  @Patch('me/files/:id')
  patchFile(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentFilePatchSchema))
    b: z.infer<typeof talentFilePatchSchema>,
  ) {
    return this.pros.patchFile(u.id, id, b);
  }
  @Delete('me/files/:id')
  removeFile(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pros.removeFile(u.id, id);
  }
  @Get('files/:id')
  @Throttle({ default: { ttl: 60_000, limit: 300 } })
  async file(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    send(res, await this.pros.privateFile(u.id, id), 'private, no-store');
  }

  @Get('me/jobs/:id')
  jobState(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.jobState(u.id, id);
  }
  @Get('me/saved')
  saved(@CurrentUser() u: AuthenticatedUser) {
    return this.jobs.savedJobs(u.id);
  }
  @Put('me/saved/:id')
  @TalentFeature('jobSearch')
  saveJob(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.saveJob(u.id, id, true);
  }
  @Delete('me/saved/:id')
  unsaveJob(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.saveJob(u.id, id, false);
  }
  @Post('jobs/:id/apply')
  @TalentFeature('jobSearch')
  @Throttle(WRITE)
  apply(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentApplySchema)) b: z.infer<typeof talentApplySchema>,
  ) {
    return this.jobs.apply(u.id, id, b);
  }
  // Existing applications stay manageable even when job search is switched off.
  @Get('me/applications')
  applications(@CurrentUser() u: AuthenticatedUser) {
    return this.jobs.myApplications(u.id);
  }
  @Post('me/applications/:id/withdraw')
  @HttpCode(200)
  withdraw(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.withdraw(u.id, id);
  }
  @Post('me/applications/:id/request-interview')
  @HttpCode(200)
  requestInterview(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.requestInterview(u.id, id);
  }
  @Post('reports')
  @Throttle({ default: { ttl: 3_600_000, limit: 10 } })
  report(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new Zod(talentReportSchema)) b: z.infer<typeof talentReportSchema>,
  ) {
    return this.admin.report(u.id, b);
  }
}

/** Employer side. Membership is resolved per request and every query is scoped by employerId. */
@Controller('talent/employers')
@UseGuards(TalentGuard)
export class TalentEmployerController {
  constructor(
    private readonly employers: TalentEmployersService,
    private readonly jobs: TalentJobsService,
    private readonly pros: TalentProfessionalsService,
  ) {}

  @Get()
  mine(@CurrentUser() u: AuthenticatedUser) {
    return this.employers.mine(u.id);
  }
  @Post()
  @TalentFeature('employerHiring')
  @Throttle({ default: { ttl: 3_600_000, limit: 10 } })
  register(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new Zod(talentEmployerSchema)) b: TalentEmployerInput,
  ) {
    return this.employers.register(u.id, b);
  }
  @Post('salon/:salonId')
  @HttpCode(200)
  @Roles(Role.SALON_OWNER)
  forSalon(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) id: string,
  ) {
    return this.employers.forSalon(u.id, id);
  }
  @Get(':id')
  get(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.employers.get(u.id, id);
  }
  @Put(':id')
  update(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentEmployerSchema)) b: TalentEmployerInput,
  ) {
    return this.employers.update(u.id, id, b);
  }
  @Get(':id/overview')
  overview(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.overview(u.id, id);
  }
  @Get(':id/vacancies')
  vacancies(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.employerVacancies(u.id, id);
  }
  @Post(':id/vacancies')
  @TalentFeature('employerHiring')
  @Throttle(WRITE)
  create(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentVacancySchema)) b: TalentVacancyInput,
  ) {
    return this.jobs.createVacancy(u.id, id, b);
  }
  @Put(':id/vacancies/:vid')
  edit(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vid', ParseUUIDPipe) vid: string,
    @Body(new Zod(talentVacancySchema)) b: TalentVacancyInput,
  ) {
    return this.jobs.updateVacancy(u.id, id, vid, b);
  }
  @Post(':id/vacancies/:vid/action')
  @HttpCode(200)
  action(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vid', ParseUUIDPipe) vid: string,
    @Body(new Zod(actionSchema)) b: z.infer<typeof actionSchema>,
  ) {
    return this.jobs.vacancyAction(u.id, id, vid, b.action);
  }
  @Post(':id/vacancies/:vid/duplicate')
  @TalentFeature('employerHiring')
  duplicate(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vid', ParseUUIDPipe) vid: string,
  ) {
    return this.jobs.duplicate(u.id, id, vid);
  }
  @Get(':id/professionals')
  @TalentFeature('employerHiring')
  async professionals(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new Zod(talentProSearchSchema)) q: TalentProSearch,
  ) {
    await this.jobs.requireApproved(u.id, id);
    return this.pros.search(
      await this.pros.discoverable(id),
      q,
      'talent/files',
    );
  }
  @Get(':id/applications')
  applications(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new Zod(candidateQuery)) q: z.infer<typeof candidateQuery>,
  ) {
    return this.jobs.candidates(u.id, id, q);
  }
  @Post(':id/applications/:aid/stage')
  @HttpCode(200)
  stage(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aid', ParseUUIDPipe) aid: string,
    @Body(new Zod(talentStageSchema)) b: z.infer<typeof talentStageSchema>,
  ) {
    return this.jobs.setStage(u.id, id, aid, b.stage, b.reason ?? null);
  }
}

const READ = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER];
const listQuery = z.object({
  status: z.string().max(30).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
const reason = z.string().trim().min(5).max(1000);
const employerReview = z.object({
  status: z.enum(TALENT_EMPLOYER_STATUS),
  note: reason,
});
const vacancyReview = z.object({
  status: z.enum(['ACTIVE', 'REJECTED', 'PAUSED'] as const),
  note: reason,
});
const proReview = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED'] as const),
  note: reason,
});
const reportReview = z.object({
  status: z.enum(['ACTIONED', 'DISMISSED'] as const),
  note: reason,
});

/** Not behind the feature flags on purpose. Reads for internal viewers, writes PLATFORM_ADMIN only. */
@Controller('talent/admin')
@Roles(...READ)
export class TalentAdminController {
  constructor(private readonly admin: TalentAdminService) {}

  @Get('overview')
  overview() {
    return this.admin.overview();
  }
  @Get('employers')
  employers(@Query(new Zod(listQuery)) q: z.infer<typeof listQuery>) {
    return this.admin.employers(q);
  }
  @Post('employers/:id/review')
  @HttpCode(200)
  @Roles(Role.PLATFORM_ADMIN)
  reviewEmployer(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(employerReview)) b: z.infer<typeof employerReview>,
  ) {
    return this.admin.reviewEmployer(u.id, id, b.status, b.note);
  }
  @Get('vacancies')
  vacancies(@Query(new Zod(listQuery)) q: z.infer<typeof listQuery>) {
    return this.admin.vacancies(q);
  }
  @Post('vacancies/:id/review')
  @HttpCode(200)
  @Roles(Role.PLATFORM_ADMIN)
  reviewVacancy(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(vacancyReview)) b: z.infer<typeof vacancyReview>,
  ) {
    return this.admin.reviewVacancy(u.id, id, b.status, b.note);
  }
  @Get('professionals')
  professionals(@Query(new Zod(listQuery)) q: z.infer<typeof listQuery>) {
    return this.admin.professionals(q);
  }
  @Post('professionals/:id/review')
  @HttpCode(200)
  @Roles(Role.PLATFORM_ADMIN)
  reviewPro(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(proReview)) b: z.infer<typeof proReview>,
  ) {
    return this.admin.reviewProfessional(u.id, id, b.status, b.note);
  }
  @Get('reports')
  reports(@Query(new Zod(listQuery)) q: z.infer<typeof listQuery>) {
    return this.admin.reports(q);
  }
  @Post('reports/:id/resolve')
  @HttpCode(200)
  @Roles(Role.PLATFORM_ADMIN)
  resolve(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(reportReview)) b: z.infer<typeof reportReview>,
  ) {
    return this.admin.resolveReport(u.id, id, b.status, b.note);
  }
}
