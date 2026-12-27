import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import {
  Role,
  SALON_PHOTO_UPLOAD,
  TIP_SETTLEMENT_STATUSES,
  payVerifyCheckoutSchema,
  paySimulatorCompleteSchema,
  tipAdjustmentSchema,
  tipCashSchema,
  tipCreateOrderSchema,
  tipLinkChannelSchema,
  tipDecisionSchema,
  tipDestinationDecisionSchema,
  tipDestinationSchema,
  tipDisputeDecisionSchema,
  tipDisputeSchema,
  tipNoteSchema,
  tipPlatformConfigSchema,
  tipRefundSchema,
  tipReportDirectSchema,
  tipReportQuerySchema,
  tipSalonAccessSchema,
  tipSalonSettingsSchema,
  tipStaffSettingsSchema,
  tipVisitStaffSchema,
  type AuthenticatedUser,
  type PaySimulatorCompleteInput,
  type PayVerifyCheckoutInput,
  type TipAdjustmentInput,
  type TipCashInput,
  type TipDestinationDecisionInput,
  type TipDestinationInput,
  type TipDisputeDecisionInput,
  type TipDisputeInput,
  type TipPlatformConfigInput,
  type TipPublicConfigDto,
  type TipRefundInput,
  type TipReportDirectInput,
  type TipSalonSettingsInput,
  type TipStaffSettingsInput,
  type TipVisitStaffInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { PAY_GATEWAY, type PayGateway } from '../pay/gateway/pay-gateway';
import { SimulatorPayGateway } from '../pay/gateway/simulator.gateway';
import { PayIntentsService } from '../pay/pay-intents.service';
import { PrismaService } from '../prisma/prisma.service';
import { TipAdminService } from './tip-admin.service';
import { TipDestinationsService } from './tip-destinations.service';
import { TipOrdersService } from './tip-orders.service';
import { TipReconcileService } from './tip-reconcile.service';
import { TipReportsService } from './tip-reports.service';
import { TipSettingsService } from './tip-settings.service';
import { TipSettlementService } from './tip-settlement.service';
import { TipVisitsService } from './tip-visits.service';
import { TipsEnabledGuard, tipConflict, tipNotFound, tipsEnabled } from './tips-config';

const uuid = new ParseUUIDPipe();
const id = z.string().uuid();
const zod = <T extends z.ZodType>(s: T) => new ZodValidationPipe(s);
const CHANNEL = z.enum(['CHECKOUT', 'DASHBOARD']).default('DASHBOARD');

/** One of the customer's own things. */
const sourceShape = z.object({ bookingId: id.optional(), queueEntryId: id.optional(), invoiceId: id.optional() });
const oneOf = (v: { bookingId?: string; queueEntryId?: string; invoiceId?: string }) => [v.bookingId, v.queueEntryId, v.invoiceId].filter(Boolean).length === 1;
const sourceQuery = sourceShape.refine(oneOf, 'Name one booking, visit or invoice.');
const visitQuery = z.object({ bookingId: id.optional(), queueEntryId: id.optional() }).refine((v) => !!v.bookingId !== !!v.queueEntryId, 'Name one booking or visit.');
const createMine = z.object({ source: sourceQuery, channel: CHANNEL, tip: tipCreateOrderSchema });
const linkBody = z.object({ link: z.string().max(60) });
const createGuest = linkBody.extend({ channel: tipLinkChannelSchema, tip: tipCreateOrderSchema });
const eligibleBody = z.object({ bookingIds: z.array(id).max(50).default([]), queueEntryIds: z.array(id).max(50).default([]) });
const adminQuery = tipReportQuerySchema.extend({ salonId: id.optional(), settlement: z.enum(TIP_SETTLEMENT_STATUSES).optional() });
const pageQuery = z.object({ cursor: id.optional() });
type VisitRef = { bookingId?: string; queueEntryId?: string };

const PAYING = { default: { ttl: 60_000, limit: 20 } };
const READING = { default: { ttl: 60_000, limit: 60 } };

const file = (buffer: Buffer, type: 'csv' | 'pdf', name: string) =>
  new StreamableFile(buffer, { type: type === 'csv' ? 'text/csv; charset=utf-8' : 'application/pdf', disposition: `attachment; filename="${name}.${type}"` });
const today = () => new Date().toISOString().slice(0, 10);

/** The screens ask this first, so nothing about tips shows while it is off. */
@Controller('tips')
export class TipsPublicController {
  constructor(private readonly settings: TipSettingsService) {}

  @Public()
  @Get('config')
  async config(): Promise<TipPublicConfigDto> {
    return { enabled: tipsEnabled() && (await this.settings.config()).enabled };
  }
}

/** Invoice QR without an account. The link opens one visit; the order key opens one order. */
@Public()
@Controller('tips/guest')
@UseGuards(TipsEnabledGuard)
export class TipsGuestController {
  constructor(private readonly orders: TipOrdersService) {}

  /** POST, so the link never lands in an access log. */
  @Throttle(READING)
  @Post('visit')
  @HttpCode(HttpStatus.OK)
  visit(@Body(zod(linkBody)) b: z.infer<typeof linkBody>) {
    return this.orders.view({ link: b.link }, null);
  }

  @Throttle(PAYING)
  @Post('orders')
  create(@Headers('idempotency-key') key: string | undefined, @Body(zod(createGuest)) b: z.infer<typeof createGuest>) {
    return this.orders.create({ link: b.link }, b.channel, b.tip, null, key);
  }

  @Throttle(READING)
  @Get('orders/:id')
  get(@Param('id', uuid) orderId: string, @Headers('x-tip-key') key?: string) {
    return this.orders.get(orderId, null, key);
  }

  @Throttle(PAYING)
  @Post('orders/:id/retry')
  @HttpCode(HttpStatus.OK)
  retry(@Param('id', uuid) orderId: string, @Headers('x-tip-key') key?: string) {
    return this.orders.retry(orderId, null, key);
  }

  @Throttle(PAYING)
  @Post('orders/:id/verify')
  @HttpCode(HttpStatus.OK)
  verify(@Param('id', uuid) orderId: string, @Body(zod(payVerifyCheckoutSchema)) b: PayVerifyCheckoutInput, @Headers('x-tip-key') key?: string) {
    return this.orders.verify(orderId, b, null, key);
  }

  @Throttle(PAYING)
  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id', uuid) orderId: string, @Headers('x-tip-key') key?: string) {
    return this.orders.cancel(orderId, null, key);
  }

  @Throttle(PAYING)
  @Post('orders/:id/report')
  @HttpCode(HttpStatus.OK)
  report(@Param('id', uuid) orderId: string, @Body(zod(tipReportDirectSchema)) b: TipReportDirectInput, @Headers('x-tip-key') key?: string) {
    return this.orders.reportDirect(orderId, b, null, key);
  }
}

@Controller('tips/me')
@UseGuards(TipsEnabledGuard)
export class TipsCustomerController {
  constructor(
    private readonly orders: TipOrdersService,
    private readonly reports: TipReportsService,
  ) {}

  @Get('visit')
  visit(@CurrentUser() user: AuthenticatedUser, @Query(zod(sourceQuery)) q: z.infer<typeof sourceQuery>) {
    return this.orders.view(q, user);
  }

  /** An invoice QR opened by someone who is signed in. */
  @Throttle(READING)
  @Post('visit-by-link')
  @HttpCode(HttpStatus.OK)
  byLink(@CurrentUser() user: AuthenticatedUser, @Body(zod(linkBody)) b: z.infer<typeof linkBody>) {
    return this.orders.view({ link: b.link }, user);
  }

  @Post('eligible')
  @HttpCode(HttpStatus.OK)
  eligible(@CurrentUser() user: AuthenticatedUser, @Body(zod(eligibleBody)) b: z.infer<typeof eligibleBody>) {
    return this.orders.eligible(user, b);
  }

  @Throttle(PAYING)
  @Post('orders')
  create(@CurrentUser() user: AuthenticatedUser, @Headers('idempotency-key') key: string | undefined, @Body(zod(createMine)) b: z.infer<typeof createMine>) {
    return this.orders.create(b.source, b.channel, b.tip, user, key);
  }

  @Throttle(PAYING)
  @Post('orders-by-link')
  createByLink(@CurrentUser() user: AuthenticatedUser, @Headers('idempotency-key') key: string | undefined, @Body(zod(createGuest)) b: z.infer<typeof createGuest>) {
    return this.orders.create({ link: b.link }, b.channel, b.tip, user, key);
  }

  @Get('orders')
  mine(@CurrentUser() user: AuthenticatedUser, @Query(zod(pageQuery)) q: z.infer<typeof pageQuery>) {
    return this.orders.mine(user, q.cursor);
  }

  @Get('orders/:id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) orderId: string) {
    return this.orders.get(orderId, user);
  }

  @Throttle(PAYING)
  @Get('orders/:id/receipt.pdf')
  async receipt(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) orderId: string) {
    const r = await this.orders.receipt(orderId, user);
    return file(r.pdf, 'pdf', `tip-receipt-${r.reference}`);
  }

  @Throttle(PAYING)
  @Post('orders/:id/retry')
  @HttpCode(HttpStatus.OK)
  retry(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) orderId: string) {
    return this.orders.retry(orderId, user);
  }

  @Throttle(PAYING)
  @Post('orders/:id/web-pay')
  @HttpCode(HttpStatus.OK)
  webPay(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) orderId: string) {
    return this.orders.webPay(orderId, user);
  }

  @Throttle(PAYING)
  @Post('orders/:id/verify')
  @HttpCode(HttpStatus.OK)
  verify(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) orderId: string, @Body(zod(payVerifyCheckoutSchema)) b: PayVerifyCheckoutInput) {
    return this.orders.verify(orderId, b, user);
  }

  @Throttle(PAYING)
  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) orderId: string) {
    return this.orders.cancel(orderId, user);
  }

  @Throttle(PAYING)
  @Post('orders/:id/report')
  @HttpCode(HttpStatus.OK)
  report(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) orderId: string, @Body(zod(tipReportDirectSchema)) b: TipReportDirectInput) {
    return this.orders.reportDirect(orderId, b, user);
  }

  @Throttle(PAYING)
  @Post('allocations/:id/disputes')
  dispute(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) allocationId: string, @Body(zod(tipDisputeSchema)) b: TipDisputeInput) {
    return this.reports.disputeAsCustomer(user.id, allocationId, b);
  }

  @Get('disputes')
  disputes(@CurrentUser() user: AuthenticatedUser) {
    return this.reports.disputesOf(user.id);
  }
}

/** "My Tips". Every route finds the staff row from the signed-in user, never from the request. */
@Controller('tips/staff/:salonId')
@UseGuards(TipsEnabledGuard)
export class TipsStaffController {
  constructor(
    private readonly reports: TipReportsService,
    private readonly destinations: TipDestinationsService,
  ) {}

  @Get('dashboard')
  dashboard(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string) {
    return this.reports.staffDashboard(u.id, salonId);
  }

  @Get('transactions')
  transactions(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Query(zod(tipReportQuerySchema)) q: z.infer<typeof tipReportQuerySchema>) {
    return this.reports.staffTransactions(u.id, salonId, q);
  }

  @Throttle(PAYING)
  @Get('statement.csv')
  async csv(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Query(zod(tipReportQuerySchema)) q: z.infer<typeof tipReportQuerySchema>) {
    return file(await this.reports.staffCsv(u.id, salonId, q), 'csv', `my-tips-${today()}`);
  }

  @Throttle(PAYING)
  @Get('statement.pdf')
  async pdf(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Query(zod(tipReportQuerySchema)) q: z.infer<typeof tipReportQuerySchema>) {
    return file(await this.reports.staffPdf(u.id, salonId, q), 'pdf', `my-tips-${today()}`);
  }

  @Post('transactions/:id/acknowledge')
  @HttpCode(HttpStatus.NO_CONTENT)
  acknowledge(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Param('id', uuid) allocationId: string, @Body(zod(z.object({ received: z.boolean() }))) b: { received: boolean }) {
    return this.reports.acknowledge(u.id, salonId, allocationId, b.received);
  }

  @Throttle(PAYING)
  @Post('transactions/:id/disputes')
  dispute(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Param('id', uuid) allocationId: string, @Body(zod(tipDisputeSchema)) b: TipDisputeInput) {
    return this.reports.disputeAsStaff(u.id, salonId, allocationId, b);
  }

  @Get('account')
  account(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string) {
    return this.destinations.account(u.id, salonId);
  }

  @Put('account')
  setAccount(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Body(zod(tipStaffSettingsSchema)) b: TipStaffSettingsInput) {
    return this.destinations.setOwnSettings(u.id, salonId, b);
  }

  @Throttle({ default: { ttl: 3_600_000, limit: 10 } })
  @Post('account/destinations')
  submit(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Body(zod(tipDestinationSchema)) b: TipDestinationInput) {
    return this.destinations.submitOwn(u.id, salonId, b);
  }

  @Post('account/destinations/:id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Param('id', uuid) destinationId: string, @Body(zod(z.object({ accept: z.boolean() }))) b: { accept: boolean }) {
    return this.destinations.confirmProposal(u.id, salonId, destinationId, b.accept);
  }

  /** Reads a picture of the person's own UPI QR into the form. Nothing is saved by this. */
  @Throttle(PAYING)
  @Post('account/read-qr')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('image', { storage: memoryStorage(), limits: { fileSize: SALON_PHOTO_UPLOAD.maxBytes, files: 1 } }))
  async readQr(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @UploadedFile() f: Express.Multer.File | undefined) {
    await this.destinations.ownStaff(u.id, salonId);
    return this.destinations.readQr(f);
  }

  @Get('account/qr')
  qr(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string) {
    return this.destinations.ownQr(u.id, salonId);
  }

  @Get('cash')
  cash(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string) {
    return this.reports.listCash(u.id, salonId);
  }

  @Post('cash')
  addCash(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Body(zod(tipCashSchema)) b: TipCashInput) {
    return this.reports.addCash(u.id, salonId, b);
  }

  @Delete('cash/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeCash(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Param('id', uuid) cashId: string) {
    return this.reports.removeCash(u.id, salonId, cashId);
  }
}

/** The shop's side: the invoice QR, who did the work, and the owner's sums and switches. */
@Controller('tips/salons/:salonId')
@UseGuards(TipsEnabledGuard)
export class TipsSalonController {
  constructor(
    private readonly visits: TipVisitsService,
    private readonly settings: TipSettingsService,
    private readonly reports: TipReportsService,
    private readonly destinations: TipDestinationsService,
    private readonly access: SalonAccessService,
    private readonly prisma: PrismaService,
  ) {}

  /** For the bill screen, the printed receipt and the WhatsApp message. Null when it cannot be tipped. */
  @Get('link')
  async link(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Query(zod(sourceQuery)) q: z.infer<typeof sourceQuery>) {
    await this.access.assertAccessOrAdminAccess(u.id, salonId);
    const ref = await this.inSalon(salonId, q);
    return { link: await this.visits.linkFor(ref) };
  }

  private async inSalon(salonId: string, q: { bookingId?: string; queueEntryId?: string; invoiceId?: string }): Promise<{ bookingId?: string | null; queueEntryId?: string | null }> {
    const select = { bookingId: true, queueEntryId: true };
    const ref = q.invoiceId
      ? await this.prisma.invoice.findFirst({ where: { id: q.invoiceId, salonId, status: 'ISSUED' }, select })
      : q.bookingId
        ? (await this.prisma.booking.findFirst({ where: { id: q.bookingId, salonId }, select: { id: true } })) && { bookingId: q.bookingId }
        : (await this.prisma.queueEntry.findFirst({ where: { id: q.queueEntryId, salonId }, select: { id: true } })) && { queueEntryId: q.queueEntryId };
    if (!ref) throw tipNotFound('Visit');
    return ref;
  }

  @Post('link/revoke')
  @HttpCode(HttpStatus.OK)
  async revoke(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Query(zod(visitQuery)) q: VisitRef, @Body(zod(z.object({ replace: z.boolean().default(false) }))) b: { replace: boolean }) {
    await this.access.assertOwnerOrAdminAccess(u.id, salonId);
    return this.visits.revokeLink(u.id, salonId, q, b.replace);
  }

  @Get('visit')
  visit(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Query(zod(visitQuery)) q: VisitRef) {
    return this.visits.shopVisit(u, salonId, q);
  }

  @Put('visit/services/:id/staff')
  @HttpCode(HttpStatus.NO_CONTENT)
  setStaff(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Param('id', uuid) creditId: string, @Body(zod(tipVisitStaffSchema)) b: TipVisitStaffInput) {
    return this.visits.setPerformer(u, salonId, creditId, b);
  }

  @Get('dashboard')
  dashboard(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Query(zod(tipReportQuerySchema)) q: z.infer<typeof tipReportQuerySchema>) {
    return this.reports.ownerDashboard(u, salonId, q);
  }

  @Get('exceptions')
  exceptions(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string) {
    return this.reports.ownerExceptions(u, salonId);
  }

  @Throttle(PAYING)
  @Get('report.csv')
  async csv(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Query(zod(tipReportQuerySchema)) q: z.infer<typeof tipReportQuerySchema>) {
    return file(await this.reports.ownerCsv(u, salonId, q), 'csv', `salon-tips-${today()}`);
  }

  @Patch('settings')
  async setSettings(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Body(zod(tipSalonSettingsSchema)) b: TipSalonSettingsInput) {
    await this.access.assertOwnerOrAdminAccess(u.id, salonId);
    return this.settings.setSalon(u.id, salonId, b);
  }

  @Throttle(PAYING)
  @Post('staff/:staffId/destination')
  propose(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Param('staffId', uuid) staffId: string, @Body(zod(tipDestinationSchema)) b: TipDestinationInput) {
    return this.destinations.propose(u, salonId, staffId, b);
  }
}

@Controller('admin/tips')
@UseGuards(TipsEnabledGuard)
@Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER)
export class TipsAdminController {
  constructor(
    private readonly admin: TipAdminService,
    private readonly settings: TipSettingsService,
    private readonly destinations: TipDestinationsService,
    private readonly settlement: TipSettlementService,
    private readonly reconcile: TipReconcileService,
  ) {}

  @Get('overview')
  overview(@Query(zod(tipReportQuerySchema)) q: z.infer<typeof tipReportQuerySchema>) {
    return this.admin.overview(q);
  }

  @Get('transactions')
  transactions(@Query(zod(adminQuery)) q: z.infer<typeof adminQuery>) {
    return this.admin.transactions(q);
  }

  @Throttle(PAYING)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Get('transactions.csv')
  async csv(@CurrentUser() u: AuthenticatedUser, @Query(zod(adminQuery)) q: z.infer<typeof adminQuery>) {
    return file(await this.admin.transactionsCsv(u.id, q), 'csv', `fastque-tips-${today()}`);
  }

  @Get('config')
  config() {
    return this.settings.config();
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Put('config')
  setConfig(@CurrentUser() u: AuthenticatedUser, @Body(zod(tipPlatformConfigSchema)) b: TipPlatformConfigInput) {
    return this.settings.setConfig(u.id, b);
  }

  @Get('salons')
  salons(@Query('q') q?: string) {
    return this.admin.salons(q?.trim().slice(0, 60) || undefined);
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Put('salons/:salonId')
  allow(@CurrentUser() u: AuthenticatedUser, @Param('salonId', uuid) salonId: string, @Body(zod(tipSalonAccessSchema)) b: { allowed: boolean }) {
    return this.settings.allowSalon(u.id, salonId, b.allowed);
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Get('destinations')
  destinationList() {
    return this.admin.destinationsWaiting();
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('destinations/:id/decision')
  @HttpCode(HttpStatus.OK)
  decide(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) destinationId: string, @Body(zod(tipDestinationDecisionSchema)) b: TipDestinationDecisionInput) {
    return this.destinations.decide(u.id, destinationId, b);
  }

  @Get('disputes')
  disputes(@Query('all') all?: string) {
    return this.admin.disputes(all !== 'true');
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Post('disputes/:id/decision')
  @HttpCode(HttpStatus.NO_CONTENT)
  decideDispute(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) disputeId: string, @Body(zod(tipDisputeDecisionSchema)) b: TipDisputeDecisionInput) {
    return this.admin.decideDispute(u.id, disputeId, b);
  }

  @Get('alerts')
  alerts() {
    return this.admin.alerts();
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Post('alerts/:id/resolve')
  @HttpCode(HttpStatus.NO_CONTENT)
  resolveAlert(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) alertId: string, @Body(zod(tipNoteSchema)) b: { note: string }) {
    return this.admin.resolveAlert(u.id, alertId, b.note);
  }

  @Get('audit')
  audit() {
    return this.admin.auditTrail();
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Post('allocations/:id/refund')
  refund(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) allocationId: string, @Body(zod(tipRefundSchema)) b: TipRefundInput) {
    return this.admin.refundTip(u, allocationId, b);
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Post('orders/:id/refund-bill')
  refundBill(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) orderId: string, @Body(zod(tipRefundSchema)) b: TipRefundInput) {
    return this.admin.refundBill(u, orderId, b);
  }

  @Get('adjustments')
  adjustments() {
    return this.admin.adjustments();
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Post('allocations/:id/adjustments')
  adjust(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) allocationId: string, @Body(zod(tipAdjustmentSchema)) b: TipAdjustmentInput) {
    return this.admin.requestAdjustment(u.id, allocationId, b);
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Post('adjustments/:id/decision')
  @HttpCode(HttpStatus.OK)
  decideAdjustment(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) adjustmentId: string, @Body(zod(tipDecisionSchema)) b: { approve: boolean; note?: string }) {
    return this.admin.decideAdjustment(u.id, adjustmentId, b.approve, b.note);
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('allocations/:id/retry-settlement')
  @HttpCode(HttpStatus.NO_CONTENT)
  retrySettlement(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) allocationId: string, @Body(zod(tipNoteSchema)) b: { note: string }) {
    return this.settlement.retry(u.id, allocationId, b.note);
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('reconcile')
  @HttpCode(HttpStatus.OK)
  async run(@CurrentUser() u: AuthenticatedUser) {
    const r = await this.reconcile.run(u.id);
    if (!r) throw tipConflict('A check is already running.');
    return r;
  }
}

/** LOCAL SIMULATOR ONLY (404 otherwise): plays a guest's checkout and the bank payout of a transfer. */
@Controller('tips/simulator')
@UseGuards(TipsEnabledGuard)
export class TipsSimulatorController {
  constructor(
    private readonly orders: TipOrdersService,
    private readonly prisma: PrismaService,
    private readonly intents: PayIntentsService,
    @Inject(PAY_GATEWAY) private readonly gateway: PayGateway,
  ) {}

  private sim(): SimulatorPayGateway {
    if (!(this.gateway instanceof SimulatorPayGateway)) throw tipNotFound('Simulator');
    return this.gateway;
  }

  @Public()
  @Post('guest-orders/:id/checkout')
  @HttpCode(HttpStatus.OK)
  async checkout(@Param('id', uuid) orderId: string, @Body(zod(paySimulatorCompleteSchema)) b: PaySimulatorCompleteInput, @Headers('x-tip-key') key?: string) {
    const sim = this.sim();
    await this.orders.get(orderId, null, key);
    const o = await this.prisma.tipOrder.findUniqueOrThrow({ where: { id: orderId } });
    const intent = o.payIntentId ? await this.prisma.payIntent.findUnique({ where: { id: o.payIntentId } }) : null;
    if (!intent) throw tipNotFound('Payment');
    const r = sim.simulateCheckout(intent.providerOrderId, b.outcome, b.method);
    for (const w of r.webhooks) await this.intents.handleWebhook(w.rawBody, w.headers);
    return { handler: r.handler, paymentId: r.paymentId };
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('allocations/:id/payout')
  @HttpCode(HttpStatus.OK)
  async payout(@Param('id', uuid) allocationId: string, @Body(zod(z.object({ outcome: z.enum(['settled', 'failed']) }))) b: { outcome: 'settled' | 'failed' }) {
    const sim = this.sim();
    const s = await this.prisma.tipSettlement.findUnique({ where: { allocationId } });
    if (!s?.providerTransferId) throw tipNotFound('Transfer');
    const w = sim.settleTransfer(s.providerTransferId, b.outcome);
    return this.intents.handleWebhook(w.rawBody, w.headers);
  }
}
