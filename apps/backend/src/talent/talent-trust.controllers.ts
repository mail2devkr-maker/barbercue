import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import {
  Role,
  talentAppealDecisionSchema,
  talentAppealSchema,
  talentBulkSchema,
  talentCheckDecisionSchema,
  talentCheckRequestSchema,
  talentFeeConfigSchema,
  talentFieldConfirmSchema,
  talentFieldSubmissionSchema,
  talentInvoiceAdjustSchema,
  talentInvoicePaymentSchema,
  talentManualInvoiceSchema,
  talentModerateSchema,
  talentRangeSchema,
  talentReviewResponseSchema,
  talentReviewSchema,
  type AuthenticatedUser,
  type TalentFeeConfig,
  type TalentFieldSubmissionInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe as Zod } from '../common/pipes/zod-validation.pipe';
import { TalentAdminService } from './talent-admin.service';
import { TalentGuard } from './talent-core';
import { TalentFeesService } from './talent-fees.service';
import { TalentFieldService } from './talent-field.service';
import { TalentInsightsService } from './talent-insights.service';
import { TalentTrustService } from './talent-trust.service';

type User = AuthenticatedUser;
type Range = z.infer<typeof talentRangeSchema>;
const WRITE = { default: { ttl: 60_000, limit: 20 } };
const pageQuery = z.object({
  status: z.string().max(30).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
const auditQuery = z.object({
  entityType: z.string().max(20).optional(),
  entityId: z.string().max(80).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
const issueSchema = z.object({
  dueInDays: z.number().int().min(0).max(90).default(15),
});
const reasonSchema = z.object({ reason: z.string().trim().min(5).max(500) });
const featureSchema = z.object({ vacancyId: z.string().uuid() });

/** Professional: own checks, reviews, appeals and field registrations waiting for consent. */
@Controller('talent/me')
@UseGuards(TalentGuard)
export class TalentMyTrustController {
  constructor(
    private readonly trust: TalentTrustService,
    private readonly field: TalentFieldService,
  ) {}
  @Get('checks')
  checks(@CurrentUser() u: User) {
    return this.trust.myChecks(u.id);
  }
  @Post('checks')
  @Throttle(WRITE)
  requestCheck(
    @CurrentUser() u: User,
    @Body(new Zod(talentCheckRequestSchema))
    b: z.infer<typeof talentCheckRequestSchema>,
  ) {
    return this.trust.requestForMe(u.id, b);
  }
  @Get('reviews')
  reviews(@CurrentUser() u: User) {
    return this.trust.mine(u.id, null);
  }
  @Post('reviews')
  @Throttle(WRITE)
  review(
    @CurrentUser() u: User,
    @Body(new Zod(talentReviewSchema)) b: z.infer<typeof talentReviewSchema>,
  ) {
    return this.trust.submit(u.id, null, b);
  }
  @Post('reviews/:id/response')
  @HttpCode(200)
  respond(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentReviewResponseSchema))
    b: z.infer<typeof talentReviewResponseSchema>,
  ) {
    return this.trust.respond(u.id, null, id, b.response);
  }
  @Get('appeals')
  appeals(@CurrentUser() u: User) {
    return this.trust.myAppeals(u.id);
  }
  @Post('appeals')
  @Throttle({ default: { ttl: 3_600_000, limit: 10 } })
  appeal(
    @CurrentUser() u: User,
    @Body(new Zod(talentAppealSchema)) b: z.infer<typeof talentAppealSchema>,
  ) {
    return this.trust.appeal(u.id, b);
  }
  @Get('field-invites')
  invites(@CurrentUser() u: User) {
    return this.field.invites(u.id);
  }
  @Post('field-invites/:id/confirm')
  @HttpCode(200)
  confirm(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentFieldConfirmSchema))
    _b: z.infer<typeof talentFieldConfirmSchema>,
  ) {
    void _b;
    return this.field.confirm(u.id, id);
  }
  @Post('field-invites/:id/decline')
  @HttpCode(200)
  decline(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.field.decline(u.id, id);
  }
}

@Controller('talent/public')
@UseGuards(TalentGuard)
@Public()
export class TalentPublicTrustController {
  constructor(private readonly trust: TalentTrustService) {}
  @Get('professionals/:id/reviews')
  pro(@Param('id', ParseUUIDPipe) id: string) {
    return this.trust.publicReviews({ professionalId: id });
  }
  @Get('employers/:id/reviews')
  employer(@Param('id', ParseUUIDPipe) id: string) {
    return this.trust.publicReviews({ employerId: id });
  }
}

/** Employer side. Membership is checked in each service call. */
@Controller('talent/employers/:id')
@UseGuards(TalentGuard)
export class TalentEmployerTrustController {
  constructor(
    private readonly trust: TalentTrustService,
    private readonly fees: TalentFeesService,
    private readonly insights: TalentInsightsService,
    private readonly admin: TalentAdminService,
  ) {}
  @Get('checks')
  checks(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.trust.employerChecks(u.id, id);
  }
  @Post('checks')
  @Throttle(WRITE)
  requestCheck(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentCheckRequestSchema))
    b: z.infer<typeof talentCheckRequestSchema>,
  ) {
    return this.trust.requestForEmployer(u.id, id, b);
  }
  @Get('reviews')
  reviews(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.trust.mine(u.id, id);
  }
  @Post('reviews')
  @Throttle(WRITE)
  review(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentReviewSchema)) b: z.infer<typeof talentReviewSchema>,
  ) {
    return this.trust.submit(u.id, id, b);
  }
  @Post('reviews/:rid/response')
  @HttpCode(200)
  respond(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('rid', ParseUUIDPipe) rid: string,
    @Body(new Zod(talentReviewResponseSchema))
    b: z.infer<typeof talentReviewResponseSchema>,
  ) {
    return this.trust.respond(u.id, id, rid, b.response);
  }
  @Get('invoices')
  invoices(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.fees.employerInvoices(u.id, id);
  }
  @Post('featured')
  @Throttle(WRITE)
  featured(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(featureSchema)) b: z.infer<typeof featureSchema>,
  ) {
    return this.fees.requestFeatured(u.id, id, b.vacancyId);
  }
  @Post('subscription')
  @Throttle(WRITE)
  subscription(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.fees.requestSubscription(u.id, id);
  }
  @Get('analytics')
  async analytics(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new Zod(talentRangeSchema)) q: Range,
  ) {
    await this.admin.requireMember(u.id, id);
    return this.insights.analytics(q, id);
  }
}

/** Field executives (EMPLOYEE login). The person confirms everything themself. */
@Controller('talent/field')
@UseGuards(TalentGuard)
@Roles(Role.FIELD_EXECUTIVE)
export class TalentFieldController {
  constructor(private readonly field: TalentFieldService) {}
  @Get('submissions')
  mine(@CurrentUser() u: User) {
    return this.field.mine(u);
  }
  @Post('submissions')
  @Throttle(WRITE)
  submit(
    @CurrentUser() u: User,
    @Body(new Zod(talentFieldSubmissionSchema)) b: TalentFieldSubmissionInput,
  ) {
    return this.field.submit(u, b);
  }
}

const VIEW = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER];
const STAFF = [...VIEW, Role.HR_ADMIN, Role.SALES_ADMIN];
/** Internal desk. Not behind the flags. Staff roles are checked in the services. */
@Controller('talent/admin/trust')
@Roles(...STAFF)
export class TalentTrustAdminController {
  constructor(
    private readonly trust: TalentTrustService,
    private readonly fees: TalentFeesService,
    private readonly field: TalentFieldService,
    private readonly insights: TalentInsightsService,
    private readonly admin: TalentAdminService,
  ) {}
  @Get('checks')
  checks(
    @CurrentUser() u: User,
    @Query(new Zod(pageQuery)) q: z.infer<typeof pageQuery>,
  ) {
    return this.trust.checkQueue(u, q);
  }
  @Get('checks/:id/evidence')
  async evidence(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const f = await this.trust.evidence(u, id);
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.send(f.body);
  }
  @Post('checks/:id/decide')
  @HttpCode(200)
  decide(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentCheckDecisionSchema))
    b: z.infer<typeof talentCheckDecisionSchema>,
  ) {
    return this.trust.decide(u, id, b);
  }
  @Get('reviews')
  reviews(
    @CurrentUser() u: User,
    @Query(new Zod(pageQuery)) q: z.infer<typeof pageQuery>,
  ) {
    return this.trust.moderationQueue(u, q);
  }
  @Post('reviews/:id/moderate')
  @HttpCode(200)
  moderate(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentModerateSchema))
    b: z.infer<typeof talentModerateSchema>,
  ) {
    return this.trust.moderate(u, id, b.status, b.reason);
  }
  @Get('appeals')
  appeals(
    @CurrentUser() u: User,
    @Query(new Zod(pageQuery)) q: z.infer<typeof pageQuery>,
  ) {
    return this.trust.appealQueue(u, q);
  }
  @Post('appeals/:id/decide')
  @HttpCode(200)
  decideAppeal(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentAppealDecisionSchema))
    b: z.infer<typeof talentAppealDecisionSchema>,
  ) {
    return this.trust.decideAppeal(u, id, b.upheld, b.note);
  }
  @Get('fees')
  @Roles(...VIEW)
  config() {
    return this.fees.config();
  }
  @Put('fees')
  @Roles(Role.PLATFORM_ADMIN)
  saveConfig(
    @CurrentUser() u: User,
    @Body(new Zod(talentFeeConfigSchema)) b: TalentFeeConfig,
  ) {
    return this.fees.saveConfig(u.id, b);
  }
  @Get('invoices')
  invoices(
    @CurrentUser() u: User,
    @Query(new Zod(pageQuery)) q: z.infer<typeof pageQuery>,
  ) {
    return this.fees.list(u, q);
  }
  @Post('invoices')
  manual(
    @CurrentUser() u: User,
    @Body(new Zod(talentManualInvoiceSchema))
    b: z.infer<typeof talentManualInvoiceSchema>,
  ) {
    return this.fees.manual(u, b);
  }
  @Post('invoices/accrue')
  @HttpCode(200)
  accrue(@CurrentUser() u: User) {
    return this.fees.accrue(u);
  }
  @Post('invoices/:id/issue')
  @HttpCode(200)
  issue(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(issueSchema)) b: z.infer<typeof issueSchema>,
  ) {
    return this.fees.issue(u, id, b.dueInDays);
  }
  @Post('invoices/:id/adjust')
  @HttpCode(200)
  adjust(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentInvoiceAdjustSchema))
    b: z.infer<typeof talentInvoiceAdjustSchema>,
  ) {
    return this.fees.adjust(u, id, b);
  }
  @Post('invoices/:id/payments')
  pay(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(talentInvoicePaymentSchema))
    b: z.infer<typeof talentInvoicePaymentSchema>,
  ) {
    return this.fees.pay(u, id, b);
  }
  @Post('invoices/:id/void')
  @HttpCode(200)
  void(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(reasonSchema)) b: z.infer<typeof reasonSchema>,
  ) {
    return this.fees.void(u, id, b.reason);
  }
  @Get('field')
  @Roles(...VIEW, Role.SALES_ADMIN)
  performance(@Query(new Zod(talentRangeSchema)) q: Range) {
    const r = this.insights.range(q);
    return this.field.performance(r.from, r.to);
  }
  @Get('analytics')
  @Roles(...VIEW)
  analytics(@Query(new Zod(talentRangeSchema)) q: Range) {
    return this.insights.analytics(q);
  }
  @Get('export/:entity')
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async export(
    @CurrentUser() u: User,
    @Param('entity') entity: string,
    @Query(new Zod(talentRangeSchema)) q: Range,
    @Res() res: Response,
  ) {
    const csv = await this.insights.export(u.id, entity.slice(0, 20), q);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="fastque-talent-${entity.replace(/[^a-z]/g, '')}.csv"`,
    );
    res.send(csv);
  }
  @Get('audit')
  @Roles(...VIEW)
  audit(@Query(new Zod(auditQuery)) q: z.infer<typeof auditQuery>) {
    return this.insights.audit(q);
  }
  @Post('bulk/:entity')
  @HttpCode(200)
  @Roles(Role.PLATFORM_ADMIN)
  bulk(
    @CurrentUser() u: User,
    @Param('entity') entity: string,
    @Body(new Zod(talentBulkSchema)) b: z.infer<typeof talentBulkSchema>,
  ) {
    return this.admin.bulk(u.id, entity, b.ids, b.status, b.note);
  }
}
