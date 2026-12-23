import {
  Body,
  Controller,
  StreamableFile,
  Res,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ADMIN_PATHS,
  ADMIN_PERMISSION_ROLES,
  Role,
  decideVerificationSchema,
  updateSalonStatusSchema,
  grantAdminAccessSchema,
  revokeAdminAccessSchema,
  decideSalonLocationProposalSchema,
  type AuthenticatedUser,
  createEmployeeSchema,
  createSpecialEmployeeSchema,
  adminCrmAnalyticsQuerySchema,
  adminCrmFollowUpPageQuerySchema,
  adminCrmLeadPageQuerySchema,
  adminCrmVisitPageQuerySchema,
  adminShopActivityQuerySchema,
  adminAnalyticsRangeQuerySchema,
  adminTimeseriesQuerySchema,
  adminFilterOptionsQuerySchema,
  resetEmployeePasswordSchema,
  updateEmployeeSchema,
  type CreateEmployeeInput,
  type CreateSpecialEmployeeInput,
  type AdminCrmAnalyticsQuery,
  type AdminCrmFollowUpPageQuery,
  type AdminCrmLeadPageQuery,
  type AdminCrmVisitPageQuery,
  type AdminShopActivityQuery,
  type AdminAnalyticsRangeQuery,
  type AdminTimeseriesQuery,
  type AdminFilterOptionsQuery,
  type DecideVerificationInput,
  type ResetEmployeePasswordInput,
  type UpdateEmployeeInput,
  type UpdateSalonStatusInput,
  type GrantAdminAccessInput,
  type RevokeAdminAccessInput,
  type DecideSalonLocationProposalInput,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AdminMonitoringService } from './admin-monitoring.service';
import { AdminVerificationService } from './admin-verification.service';
import { AdminSalonManagementService } from './admin-salon-management.service';
import { SalonActivationService } from '../salon-setup/salon-activation.service';
import { AdminEmployeeManagementService } from './admin-employee-management.service';
import { AdminOwnerPasswordLinkService } from './admin-owner-password-link.service';
import { AdminShopDeletionService } from './admin-shop-deletion.service';
import { Throttle } from '@nestjs/throttler';

import { AdminCrmService } from './admin-crm.service';
import { AdminAccessManagementService } from './admin-access-management.service';
import { SalonLocationService } from '../salon-setup/salon-location.service';
import { AdminShopActivityService } from './admin-shop-activity.service';
import { AdminLiveQueueService } from './admin-live-queue.service';
import { AdminBookingsService } from './admin-bookings.service';
import { z } from 'zod';
import { BookingStatus } from '@barbercue/shared';
import { AdminOnboardingService } from './admin-onboarding.service';
import { AdminExecutiveOverviewService } from './analytics/admin-executive-overview.service';
import { AdminShopStatusService } from './analytics/admin-shop-status.service';
import { AdminTimeseriesService } from './analytics/admin-timeseries.service';
import { AdminFilterOptionsService } from './analytics/admin-filter-options.service';
import { AdminDashboardService } from './analytics/admin-dashboard.service';
import { AdminCustomerAnalyticsService } from './analytics/admin-customer-analytics.service';
import { AdminStaffAnalyticsService } from './analytics/admin-staff-analytics.service';
import {
  AdminDataExportService,
  type ExportCategory,
} from './analytics/admin-data-export.service';
import type { Response } from 'express';
import { AllowDelegated, delegatedAccessFor } from '../auth/delegated-access';

const shopDeletionRequestSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
const totpBodySchema = z.object({ totpCode: z.string().regex(/^\d{6}$/, 'Enter the 6-digit authenticator code') }).strict();

const ownerPasswordLinkSchema = z
  .object({ totpCode: z.string().regex(/^\d{6}$/, 'Enter the 6-digit authenticator code') })
  .strict();

/** Authentication is global; authorization is admin-role only. Monitoring routes are read-only;
 * the verification routes (Phase 18) and shop deletion are this controller's mutating surfaces —
 * always a human admin's explicit action, never an automated one. */

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const adminBookingsQuerySchema = z.object({
  cursor: z.string().max(400).optional(),
  status: z.nativeEnum(BookingStatus).optional(),
  from: isoDay.optional(),
  to: isoDay.optional(),
  shop: z.string().trim().max(120).optional(),
});

const adminOnboardingQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d) => [30, 90, 365].includes(d), 'Use 30, 90 or 365 days.')
    .default(90),
});

@Controller(ADMIN_PATHS.admin)
@Roles(Role.PLATFORM_ADMIN)
export class AdminController {
  constructor(
    private readonly monitoring: AdminMonitoringService,
    private readonly verification: AdminVerificationService,
    private readonly salonManagement: AdminSalonManagementService,
    private readonly activation: SalonActivationService,
    private readonly employees: AdminEmployeeManagementService,
    private readonly crm: AdminCrmService,
    private readonly access: AdminAccessManagementService,
    private readonly location: SalonLocationService,
    private readonly shopActivity: AdminShopActivityService,
    private readonly executive: AdminExecutiveOverviewService,
    private readonly shopStatus: AdminShopStatusService,
    private readonly timeseries: AdminTimeseriesService,
    private readonly customerAnalytics: AdminCustomerAnalyticsService,
    private readonly staffAnalytics: AdminStaffAnalyticsService,
    private readonly dataExports: AdminDataExportService,
    private readonly liveQueue?: AdminLiveQueueService,
    private readonly allBookings?: AdminBookingsService,
    private readonly onboarding?: AdminOnboardingService,
    private readonly ownerPasswordLinks?: AdminOwnerPasswordLinkService,
    private readonly shopDeletions?: AdminShopDeletionService,
    private readonly filterOptions?: AdminFilterOptionsService,
    private readonly dashboard?: AdminDashboardService,
  ) {}

  @Get(ADMIN_PATHS.overview)
  @Roles(
    Role.PLATFORM_ADMIN,
    Role.CO_FOUNDER,
    Role.HR_ADMIN,
    Role.SALES_ADMIN,
    Role.PLATFORM_VIEWER,
  )
  overview(@CurrentUser() user: AuthenticatedUser) {
    const canViewUnmaskedOverview =
      user.roles.includes(Role.PLATFORM_ADMIN) ||
      user.roles.includes(Role.CO_FOUNDER);
    return this.monitoring.getOverview({ maskPii: !canViewUnmaskedOverview });
  }

  // Counts only (no contact details), so it carries the same read audience as the overview.
  @Get(ADMIN_PATHS.shopActivity)
  @Roles(
    Role.PLATFORM_ADMIN,
    Role.CO_FOUNDER,
    Role.HR_ADMIN,
    Role.SALES_ADMIN,
    Role.PLATFORM_VIEWER,
  )
  @Header('Cache-Control', 'private, no-store')
  shopActivityReport(
    @Query(new ZodValidationPipe(adminShopActivityQuerySchema))
    query: AdminShopActivityQuery,
  ) {
    return this.shopActivity.getActivity(query);
  }

  // Live Queue Monitoring: counts only (no customer data), same audience as shop activity.
  @Get(ADMIN_PATHS.liveQueue)
  @Roles(
    Role.PLATFORM_ADMIN,
    Role.CO_FOUNDER,
    Role.HR_ADMIN,
    Role.SALES_ADMIN,
    Role.PLATFORM_VIEWER,
  )
  @Header('Cache-Control', 'private, no-store')
  liveQueueReport() {
    return this.liveQueue!.getLiveQueue();
  }

  // All Bookings: every shop's bookings, cursor paged, never customer contact data. Leadership and the
  // read-only viewer only (bookings carry shop business detail); HR and Sales use their own workspaces.
  @Get(ADMIN_PATHS.allBookings)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
  @Header('Cache-Control', 'private, no-store')
  allBookingsReport(
    @Query(new ZodValidationPipe(adminBookingsQuerySchema))
    query: z.infer<typeof adminBookingsQuerySchema>,
  ) {
    return this.allBookings!.list(query);
  }

  // New Shop Onboarding funnel: shop names and setup counts only (no owner contact). Leadership,
  // Sales (onboarding is their pipeline) and the read-only viewer.
  @Get(ADMIN_PATHS.onboarding)
  @Roles(
    Role.PLATFORM_ADMIN,
    Role.CO_FOUNDER,
    Role.SALES_ADMIN,
    Role.PLATFORM_VIEWER,
  )
  @Header('Cache-Control', 'private, no-store')
  onboardingReport(
    @Query(new ZodValidationPipe(adminOnboardingQuerySchema))
    query: z.infer<typeof adminOnboardingQuerySchema>,
  ) {
    return this.onboarding!.getOnboarding(query.days);
  }

  // Executive Command Center: company-wide business figures (service value included), so the
  // audience is leadership plus the read-only viewer — not HR or Sales (docs/admin-dashboard-2.0).
  @Get(`${ADMIN_PATHS.analytics}/${ADMIN_PATHS.overview}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
  @Header('Cache-Control', 'private, no-store')
  executiveOverview(
    @Query(new ZodValidationPipe(adminAnalyticsRangeQuerySchema))
    query: AdminAnalyticsRangeQuery,
  ) {
    return this.executive.getOverview(query);
  }

  // Chart builder: the same business figures as the Command Center, bucketed over time.
  @Get(`${ADMIN_PATHS.analytics}/${ADMIN_PATHS.timeseries}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
  @Header('Cache-Control', 'private, no-store')
  analyticsTimeseries(
    @Query(new ZodValidationPipe(adminTimeseriesQuerySchema))
    query: AdminTimeseriesQuery,
  ) {
    return this.timeseries.getSeries(query);
  }

  // Type-ahead for the analytics filters: salon names / Shop IDs and places, never contact details.
  @Get(`${ADMIN_PATHS.analytics}/${ADMIN_PATHS.salonOptions}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
  @Header('Cache-Control', 'private, no-store')
  salonOptions(
    @Query(new ZodValidationPipe(adminFilterOptionsQuerySchema))
    query: AdminFilterOptionsQuery,
  ) {
    return this.filterOptions!.salons(query);
  }

  @Get(`${ADMIN_PATHS.analytics}/${ADMIN_PATHS.locationOptions}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
  @Header('Cache-Control', 'private, no-store')
  locationOptions(
    @Query(new ZodValidationPipe(adminFilterOptionsQuerySchema))
    query: AdminFilterOptionsQuery,
  ) {
    return this.filterOptions!.locations(query);
  }

  // Home dashboard: outcomes, cities, top services and growth, counts only (same audience as above).
  @Get(`${ADMIN_PATHS.analytics}/${ADMIN_PATHS.dashboard}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
  @Header('Cache-Control', 'private, no-store')
  dashboardSummary(
    @Query(new ZodValidationPipe(adminAnalyticsRangeQuerySchema))
    query: AdminAnalyticsRangeQuery,
  ) {
    return this.dashboard!.getDashboard(query);
  }

  @Get(`${ADMIN_PATHS.analytics}/${ADMIN_PATHS.today}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
  @Header('Cache-Control', 'private, no-store')
  dashboardToday() {
    return this.dashboard!.getToday();
  }

  // Live scheduled open/closed status. Counts and shop names only — the same read audience as the
  // overview (no contact details), so field and support roles can see which shops are open.
  @Get(`${ADMIN_PATHS.shops}/${ADMIN_PATHS.shopStatus}`)
  @Roles(
    Role.PLATFORM_ADMIN,
    Role.CO_FOUNDER,
    Role.HR_ADMIN,
    Role.SALES_ADMIN,
    Role.PLATFORM_VIEWER,
  )
  @Header('Cache-Control', 'private, no-store')
  shopStatusReport() {
    return this.shopStatus.getStatus();
  }

  // ---- Customers & salon staff (Admin Dashboard 2.1, phase C) ----------------------------------
  // Analytics responses never contain contact details. Each export is its own route so a role that
  // may download the report can never reach the contact file by changing a query parameter.

  @Get(ADMIN_PATHS.customers)
  @Roles(...ADMIN_PERMISSION_ROLES.viewCustomerAnalytics)
  @Header('Cache-Control', 'private, no-store')
  customerOverview(
    @Query(new ZodValidationPipe(adminAnalyticsRangeQuerySchema))
    query: AdminAnalyticsRangeQuery,
  ) {
    return this.customerAnalytics.getOverview(query);
  }

  @Get(ADMIN_PATHS.salonStaff)
  @Roles(...ADMIN_PERMISSION_ROLES.viewStaffAnalytics)
  @Header('Cache-Control', 'private, no-store')
  staffOverview(
    @Query(new ZodValidationPipe(adminAnalyticsRangeQuerySchema))
    query: AdminAnalyticsRangeQuery,
  ) {
    return this.staffAnalytics.getOverview(query);
  }

  @Get(`${ADMIN_PATHS.exports}/${ADMIN_PATHS.customers}`)
  @Roles(...ADMIN_PERMISSION_ROLES.exportCustomerReport)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  exportCustomerReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(adminAnalyticsRangeQuerySchema))
    query: AdminAnalyticsRangeQuery,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.sendExport(user, 'CUSTOMER_REPORT', query, res);
  }

  @Get(`${ADMIN_PATHS.exports}/${ADMIN_PATHS.customers}/${ADMIN_PATHS.contact}`)
  @Roles(...ADMIN_PERMISSION_ROLES.exportCustomerContacts)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  exportCustomerContacts(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(adminAnalyticsRangeQuerySchema))
    query: AdminAnalyticsRangeQuery,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.sendExport(user, 'CUSTOMER_CONTACTS', query, res);
  }

  @Get(`${ADMIN_PATHS.exports}/${ADMIN_PATHS.salonStaff}`)
  @Roles(...ADMIN_PERMISSION_ROLES.exportStaffPerformance)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  exportStaffPerformance(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(adminAnalyticsRangeQuerySchema))
    query: AdminAnalyticsRangeQuery,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.sendExport(user, 'STAFF_PERFORMANCE', query, res);
  }

  @Get(
    `${ADMIN_PATHS.exports}/${ADMIN_PATHS.salonStaff}/${ADMIN_PATHS.contact}`,
  )
  @Roles(...ADMIN_PERMISSION_ROLES.exportStaffContacts)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  exportStaffContacts(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(adminAnalyticsRangeQuerySchema))
    query: AdminAnalyticsRangeQuery,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.sendExport(user, 'STAFF_CONTACTS', query, res);
  }

  private async sendExport(
    user: AuthenticatedUser,
    category: ExportCategory,
    query: AdminAnalyticsRangeQuery,
    res: Response,
  ) {
    const file = await this.dataExports.export(user.id, category, query);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(file.body);
  }

  // All-time unique served customers, one row each. A bulk per-customer list, so unlike the overview
  // total it follows the customer report: no read-only viewer, always audited, phones always masked.
  @Get(`${ADMIN_PATHS.analytics}/${ADMIN_PATHS.customersServed}`)
  @Roles(...ADMIN_PERMISSION_ROLES.exportCustomerReport)
  @Header('Cache-Control', 'private, no-store')
  servedCustomers(@CurrentUser() user: AuthenticatedUser) {
    return this.executive.getServedCustomers(user.id);
  }

  @Get(ADMIN_PATHS.verification)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  listVerification(
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.verification.list(status, cursor, limit);
  }

  @Get(`${ADMIN_PATHS.verification}/:id`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  getVerification(@Param('id') id: string) {
    return this.verification.getOne(id);
  }

  @Post(`${ADMIN_PATHS.verification}/:id/${ADMIN_PATHS.startReview}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  startReview(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.verification.startReview(user.id, id);
  }

  @Post(`${ADMIN_PATHS.verification}/:id/${ADMIN_PATHS.decide}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  decide(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(decideVerificationSchema))
    body: DecideVerificationInput,
  ) {
    return this.verification.decide(
      user.id,
      id,
      body.decision,
      body.reviewNotes,
    );
  }

  @Get(ADMIN_PATHS.employees)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN)
  listEmployees() {
    return this.employees.list();
  }

  @Post(ADMIN_PATHS.employees)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN)
  createEmployee(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createEmployeeSchema))
    body: CreateEmployeeInput,
  ) {
    return this.employees.create(user.id, body);
  }

  @Post(`${ADMIN_PATHS.employees}/${ADMIN_PATHS.special}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN)
  createSpecialEmployee(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSpecialEmployeeSchema))
    body: CreateSpecialEmployeeInput,
  ) {
    return this.employees.createSpecial(user.id, body);
  }

  @Patch(`${ADMIN_PATHS.employees}/:id`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN)
  updateEmployee(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateEmployeeSchema))
    body: UpdateEmployeeInput,
  ) {
    return this.employees.update(user.id, id, body);
  }

  @Post(`${ADMIN_PATHS.employees}/:id/${ADMIN_PATHS.password}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN)
  resetEmployeePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(resetEmployeePasswordSchema))
    body: ResetEmployeePasswordInput,
  ) {
    return this.employees.resetPassword(user.id, id, body);
  }

  @Get(`${ADMIN_PATHS.crm}/${ADMIN_PATHS.overview}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN, Role.SALES_ADMIN)
  crmOverview() {
    return this.crm.getOverview();
  }

  @Get(`${ADMIN_PATHS.crm}/${ADMIN_PATHS.leads}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN, Role.SALES_ADMIN)
  crmLeads(
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
  ) {
    return this.crm.listLeads(employeeId, status);
  }

  @Get(`${ADMIN_PATHS.crm}/${ADMIN_PATHS.visits}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN, Role.SALES_ADMIN)
  crmVisits(@Query('employeeId') employeeId?: string) {
    return this.crm.listVisits(employeeId);
  }

  @Get(`${ADMIN_PATHS.crm}/${ADMIN_PATHS.followUps}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.HR_ADMIN, Role.SALES_ADMIN)
  crmFollowUps(
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
  ) {
    return this.crm.listFollowUps(employeeId, status);
  }

  // Cursor-paged CRM reads may traverse the complete field-sales archive and are deliberately
  // restricted to PLATFORM_ADMIN. Legacy bounded array routes above retain their existing RBAC.
  @Get(`${ADMIN_PATHS.crm}/analytics`)
  @Roles(Role.PLATFORM_ADMIN)
  @AllowDelegated('crmAnalytics')
  @Header('Cache-Control', 'private, no-store')
  crmAnalytics(
    @Query(new ZodValidationPipe(adminCrmAnalyticsQuerySchema))
    query: AdminCrmAnalyticsQuery,
  ) {
    return this.crm.getAnalytics(query);
  }

  @Get(`${ADMIN_PATHS.crm}/${ADMIN_PATHS.leads}/page`)
  @Roles(Role.PLATFORM_ADMIN)
  @AllowDelegated('crmAnalytics')
  @Header('Cache-Control', 'private, no-store')
  crmLeadsPage(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(adminCrmLeadPageQuerySchema))
    query: AdminCrmLeadPageQuery,
  ) {
    return this.crm.pageLeads(user.id, query);
  }

  @Get(`${ADMIN_PATHS.crm}/${ADMIN_PATHS.visits}/page`)
  @Roles(Role.PLATFORM_ADMIN)
  @AllowDelegated('crmAnalytics')
  @Header('Cache-Control', 'private, no-store')
  crmVisitsPage(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(adminCrmVisitPageQuerySchema))
    query: AdminCrmVisitPageQuery,
  ) {
    return this.crm.pageVisits(user.id, query);
  }

  @Get(`${ADMIN_PATHS.crm}/${ADMIN_PATHS.followUps}/page`)
  @Roles(Role.PLATFORM_ADMIN)
  @AllowDelegated('crmAnalytics')
  @Header('Cache-Control', 'private, no-store')
  crmFollowUpsPage(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(adminCrmFollowUpPageQuerySchema))
    query: AdminCrmFollowUpPageQuery,
  ) {
    return this.crm.pageFollowUps(user.id, query);
  }

  // Owner decision (10 Dec 2026): co-founders may review shop location proposals too.
  @Get(ADMIN_PATHS.locationVerifications)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  listLocationProposals(
    @CurrentUser() user: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.location.listPending(user.id, cursor, limit);
  }

  @Post(
    `${ADMIN_PATHS.locationVerifications}/:proposalId/${ADMIN_PATHS.decision}`,
  )
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  decideLocationProposal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('proposalId') proposalId: string,
    @Body(new ZodValidationPipe(decideSalonLocationProposalSchema))
    body: DecideSalonLocationProposalInput,
  ) {
    return this.location.decide(user.id, proposalId, body);
  }

  /** The delegated powers the caller holds (owner decision, 10 Dec 2026) — drives the web menu only. */
  @Get('delegated-access')
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Header('Cache-Control', 'private, no-store')
  delegatedAccess(@CurrentUser() user: AuthenticatedUser) {
    return { keys: delegatedAccessFor(user) };
  }

  @Get(ADMIN_PATHS.access)
  @Roles(Role.PLATFORM_ADMIN)
  listAdminAccess() {
    return this.access.list();
  }

  @Post(ADMIN_PATHS.access)
  @Roles(Role.PLATFORM_ADMIN)
  grantAdminAccess(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(grantAdminAccessSchema))
    body: GrantAdminAccessInput,
  ) {
    return this.access.grant(user.id, body.email, body.role);
  }

  @Post(`${ADMIN_PATHS.access}/:userId/${ADMIN_PATHS.revoke}`)
  @Roles(Role.PLATFORM_ADMIN)
  revokeAdminAccess(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(revokeAdminAccessSchema))
    body: RevokeAdminAccessInput,
  ) {
    return this.access.revoke(user.id, userId, body.role);
  }

  @Delete(`${ADMIN_PATHS.shops}/:id`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  deleteShop(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.salonManagement.deleteSalon(user.id, id);
  }

  @Patch(`${ADMIN_PATHS.shops}/:id/${ADMIN_PATHS.status}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  updateShopStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSalonStatusSchema))
    body: UpdateSalonStatusInput,
  ) {
    return this.activation.updateStatusAsAdmin(user.id, id, body);
  }

  /** Issue DropBox #7: single-use owner reset link (platform admin + fresh authenticator code). */
  @Post(`${ADMIN_PATHS.shops}/:id/owner-password-link`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  issueOwnerPasswordLink(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(ownerPasswordLinkSchema)) body: { totpCode: string },
  ) {
    if (!this.ownerPasswordLinks) throw new Error('AdminOwnerPasswordLinkService is not wired');
    return this.ownerPasswordLinks.issue(user.id, id, body.totpCode);
  }

  private deletions(): AdminShopDeletionService {
    if (!this.shopDeletions) throw new Error('AdminShopDeletionService is not wired');
    return this.shopDeletions;
  }

  /** Shop deletion workflow, step 1: a co-founder or platform admin requests deletion. */
  @Post(`${ADMIN_PATHS.shops}/:id/deletion-request`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  requestShopDeletion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(shopDeletionRequestSchema)) body: { reason: string },
  ) {
    return this.deletions().request(user.id, id, body.reason);
  }

  @Get('shop-deletions')
  @Roles(Role.PLATFORM_ADMIN)
  listShopDeletions() {
    return this.deletions().list();
  }

  @Post('shop-deletions/:id/confirm')
  @Roles(Role.PLATFORM_ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  confirmShopDeletion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(totpBodySchema)) body: { totpCode: string },
  ) {
    return this.deletions().confirm(user.id, id, body.totpCode);
  }

  @Post('shop-deletions/:id/cancel')
  @Roles(Role.PLATFORM_ADMIN)
  cancelShopDeletion(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.deletions().cancel(user.id, id);
  }

  @Post('shop-deletions/:id/restore')
  @Roles(Role.PLATFORM_ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  restoreShop(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(totpBodySchema)) body: { totpCode: string },
  ) {
    return this.deletions().restore(user.id, id, body.totpCode);
  }
}
