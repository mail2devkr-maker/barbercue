import {
  Body,
  Controller,
  Get,
  Headers,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import {
  Role,
  SALES_ALWAYS_ON,
  SALES_LANGUAGES,
  SALES_SEGMENT_KEYS,
  salesApprovalSchema,
  salesCampaignActionSchema,
  salesCampaignSchema,
  salesConsentSchema,
  salesControlSchema,
  salesLeadQuerySchema,
  salesMessageSchema,
  salesModeSchema,
  salesOutcomeSchema,
  salesSettingsSchema,
  salesSimulateSchema,
  salesStopSchema,
  salesTemplateSchema,
  type AuthenticatedUser,
  type SalesCampaignInput,
  type SalesConsentInput,
  type SalesControlInput,
  type SalesLanguage,
  type SalesLeadQuery,
  type SalesMode,
  type SalesOutcomeInput,
  type SalesSegment,
  type SalesSettings,
  type SalesTemplateInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { CrmActor } from '../crm/crm-access.service';
import { SaCampaignsService } from './sa-campaigns.service';
import { SaChannelsService } from './sa-channels.service';
import { SaConfigService } from './sa-config.service';
import { SaConversationService } from './sa-conversation.service';
import { SaHandoverService } from './sa-handover.service';
import { SaJobsService } from './sa-jobs.service';
import { SaLeadsService } from './sa-leads.service';
import { SaOutboxService } from './sa-outbox.service';
import { SaPlaybookService } from './sa-playbook.service';
import { SaReportsService } from './sa-reports.service';
import {
  SalesActor,
  SalesAgentGuard,
  SalesPermit,
  saNotFound,
  salesOn,
  salesPermissions,
} from './sa-support';

const pipe = (s: z.ZodTypeAny) => new ZodValidationPipe(s);
const draftSchema = z
  .object({
    fromId: z.string().uuid().optional(),
    note: z.string().trim().min(1).max(300),
  })
  .strict();
const contentSchema = z.object({ content: z.unknown() }).strict();
const practiceSchema = z
  .object({
    scenario: z.string().max(80),
    segment: z.enum(SALES_SEGMENT_KEYS),
    language: z.enum(SALES_LANGUAGES),
  })
  .strict();
const daysSchema = z
  .object({ days: z.coerce.number().int().min(1).max(365).default(30) })
  .strict();
const eventSchema = z
  .object({
    type: z
      .string()
      .regex(/^[A-Z_]{2,30}$/)
      .optional(),
  })
  .strict();
const timeSchema = z
  .object({ at: z.string().datetime({ offset: true }) })
  .strict();
const noteSchema = z
  .object({ note: z.string().trim().min(3).max(300) })
  .strict();
const tokenSchema = z
  .object({ token: z.string().regex(/^[\w-]{20,60}$/) })
  .strict();
const id = () => new ParseUUIDPipe();

/** Admin screen: every route checks the server flag and the caller's own role again. */
@Controller('admin/sales-agent')
@Roles(
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
  Role.SALES_ADMIN,
  Role.PLATFORM_VIEWER,
)
@UseGuards(SalesAgentGuard)
export class SalesAgentController {
  constructor(
    private readonly config: SaConfigService,
    private readonly leads: SaLeadsService,
    private readonly reports: SaReportsService,
    private readonly playbooks: SaPlaybookService,
    private readonly campaigns: SaCampaignsService,
    private readonly outbox: SaOutboxService,
    private readonly chat: SaConversationService,
    private readonly handover: SaHandoverService,
    private readonly channels: SaChannelsService,
    private readonly jobs: SaJobsService,
  ) {}

  @Get('me') @SalesPermit('view') async me(@SalesActor() a: CrmActor) {
    const s = await this.config.state();
    const { view, manage, configure } = salesPermissions(a);
    return {
      can: { view, manage, configure },
      mode: s.mode,
      stopped: s.stopped,
      stoppedReason: s.stoppedReason,
      alwaysOn: SALES_ALWAYS_ON,
    };
  }
  @Get('overview') @SalesPermit('view') overview() {
    return this.reports.overview();
  }
  @Get('analytics') @SalesPermit('view') analytics(
    @Query(pipe(daysSchema)) q: { days: number },
  ) {
    return this.reports.analytics(q.days);
  }
  @Get('health') @SalesPermit('view') health() {
    return this.reports.health();
  }
  @Get('events') @SalesPermit('view') events(
    @Query(pipe(eventSchema)) q: { type?: string },
  ) {
    return this.reports.events(q.type);
  }

  // ---------- Switches ----------
  @Get('settings') @SalesPermit('view') settings() {
    return this.config.state();
  }
  @Put('settings') @SalesPermit('configure') async save(
    @SalesActor() a: CrmActor,
    @Body(pipe(salesSettingsSchema)) s: SalesSettings,
  ) {
    return this.config.save(s, a.userId);
  }
  @Post('mode') @HttpCode(200) @SalesPermit('configure') mode(
    @SalesActor() a: CrmActor,
    @Body(pipe(salesModeSchema)) b: { mode: SalesMode },
  ) {
    return this.config.setMode(b.mode, a, this.channels.whatsappProblem());
  }
  /** Stopping is open to sales managers too; only an admin can start again. */
  @Post('stop') @HttpCode(200) @SalesPermit('manage') stop(
    @SalesActor() a: CrmActor,
    @Body(pipe(salesStopSchema))
    b: { stopped: boolean; reason?: string | null },
  ) {
    if (!b.stopped && a.kind !== 'ADMIN') throw saNotFound();
    return this.config.stop(b.stopped, b.reason ?? null, a.userId);
  }
  @Post('jobs/:id/retry') @HttpCode(200) @SalesPermit('configure') retry(
    @Param('id', id()) i: string,
  ) {
    return this.jobs.retry(i);
  }

  // ---------- Leads ----------
  @Get('leads') @SalesPermit('view') list(
    @Query(pipe(salesLeadQuerySchema)) q: SalesLeadQuery,
  ) {
    return this.leads.list(q);
  }
  @Post('leads/pickup') @HttpCode(200) @SalesPermit('manage') async pickup() {
    const taken = await this.leads.pickup(new Date(), true);
    return { taken, onboarding: await this.leads.syncOnboarding() };
  }
  @Get('leads/:id') @SalesPermit('view') lead(@Param('id', id()) i: string) {
    return this.leads.detail(i);
  }
  @Get('leads/:id/people') @SalesPermit('manage') async people(
    @Param('id', id()) i: string,
  ) {
    const l = await this.leads.one(i);
    return this.handover.candidates(l, l.meetingAt);
  }
  @Post('leads/:id/consent') @HttpCode(200) @SalesPermit('manage') consent(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(salesConsentSchema)) b: SalesConsentInput,
  ) {
    return this.leads.addConsent(i, b, a);
  }
  @Post('leads/:id/control') @HttpCode(200) @SalesPermit('manage') control(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(salesControlSchema)) b: SalesControlInput,
  ) {
    return this.handover.control(i, b, a);
  }
  @Post('leads/:id/message')
  @HttpCode(200)
  @SalesPermit('manage')
  async message(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(salesMessageSchema)) b: { text: string },
  ) {
    await this.outbox.human(await this.leads.one(i), b.text, a.userId);
    return this.leads.detail(i);
  }
  @Post('leads/:id/ready') @HttpCode(200) @SalesPermit('manage') ready(
    @Param('id', id()) i: string,
  ) {
    return this.handover.ready(i);
  }
  @Get('approvals') @SalesPermit('view') approvals() {
    return this.outbox.waiting();
  }
  @Post('approvals') @HttpCode(200) @SalesPermit('manage') approve(
    @SalesActor() a: CrmActor,
    @Body(pipe(salesApprovalSchema)) b: { ids: string[]; approve: boolean },
  ) {
    return this.outbox.approve(b.ids, b.approve, a.userId);
  }

  // ---------- Campaigns ----------
  @Get('campaigns') @SalesPermit('view') campaignList() {
    return this.campaigns.list();
  }
  @Post('campaigns') @SalesPermit('manage') campaignAdd(
    @SalesActor() a: CrmActor,
    @Body(pipe(salesCampaignSchema)) b: SalesCampaignInput,
  ) {
    return this.campaigns.save(null, b, a);
  }
  @Put('campaigns/:id') @SalesPermit('manage') campaignSave(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(salesCampaignSchema)) b: SalesCampaignInput,
  ) {
    return this.campaigns.save(i, b, a);
  }
  @Get('campaigns/:id') @SalesPermit('view') campaign(
    @Param('id', id()) i: string,
  ) {
    return this.campaigns.figures(i);
  }
  @Get('campaigns/:id/preview') @SalesPermit('view') campaignPreview(
    @Param('id', id()) i: string,
  ) {
    return this.campaigns.preview(i);
  }
  /** Approving spends money and writes to real owners, so it is the admin's decision. */
  @Post('campaigns/:id/action')
  @HttpCode(200)
  @SalesPermit('configure')
  campaignAct(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(salesCampaignActionSchema))
    b: { action: 'approve' | 'pause' | 'resume' | 'finish' },
  ) {
    return this.campaigns.act(i, b.action, a);
  }
  @Get('templates') @SalesPermit('view') templates() {
    return this.campaigns.templates();
  }
  @Post('templates') @SalesPermit('configure') template(
    @SalesActor() a: CrmActor,
    @Body(pipe(salesTemplateSchema)) b: SalesTemplateInput,
  ) {
    return this.campaigns.addTemplate(b, a.userId);
  }
  @Post('templates/sync') @HttpCode(200) @SalesPermit('manage') sync() {
    return this.campaigns.syncTemplates();
  }

  // ---------- Playbook and practice ----------
  @Get('playbooks') @SalesPermit('view') playbookList() {
    return this.playbooks.list();
  }
  @Get('playbooks/:id') @SalesPermit('view') playbook(
    @Param('id', id()) i: string,
  ) {
    return this.playbooks.get(i);
  }
  @Get('playbooks/:id/scenarios') @SalesPermit('view') scenarios(
    @Param('id', id()) i: string,
  ) {
    return this.playbooks.scenarios(i);
  }
  @Post('playbooks') @SalesPermit('manage') draft(
    @SalesActor() a: CrmActor,
    @Body(pipe(draftSchema)) b: { fromId?: string; note: string },
  ) {
    return this.playbooks.draft(b.fromId ?? null, b.note, a.userId);
  }
  @Put('playbooks/:id') @SalesPermit('manage') playbookSave(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(contentSchema)) b: { content?: unknown },
  ) {
    return this.playbooks.save(i, b.content, a.userId);
  }
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  @Post('playbooks/:id/test')
  @HttpCode(200)
  @SalesPermit('manage')
  test(@SalesActor() a: CrmActor, @Param('id', id()) i: string) {
    return this.playbooks.test(i, a.userId);
  }
  @Post('playbooks/:id/practice') @HttpCode(200) @SalesPermit('view') practice(
    @Param('id', id()) i: string,
    @Body(pipe(practiceSchema))
    b: { scenario: string; segment: SalesSegment; language: SalesLanguage },
  ) {
    return this.playbooks.practice(i, b.scenario, b.segment, b.language);
  }
  @Post('playbooks/:id/approve')
  @HttpCode(200)
  @SalesPermit('configure')
  playbookApprove(@SalesActor() a: CrmActor, @Param('id', id()) i: string) {
    return this.playbooks.approve(i, a.userId);
  }
  @Post('playbooks/:id/publish')
  @HttpCode(200)
  @SalesPermit('configure')
  playbookPublish(@SalesActor() a: CrmActor, @Param('id', id()) i: string) {
    return this.playbooks.publish(i, a.userId);
  }
  @Post('practice') @HttpCode(200) @SalesPermit('manage') practise(
    @Body(pipe(salesSimulateSchema))
    b: {
      text: string;
      leadId?: string;
      segment: SalesSegment;
      language: SalesLanguage;
    },
  ) {
    return this.chat.practise(b);
  }
}

/** Employee portal: only the caller's own leads. */
@Controller('employee/sales-visits')
@Roles(
  Role.FIELD_EXECUTIVE,
  Role.SALES_ADMIN,
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
)
@UseGuards(SalesAgentGuard)
@SalesPermit('field')
export class SalesVisitsController {
  constructor(private readonly handover: SaHandoverService) {}
  @Get() mine(@SalesActor() a: CrmActor) {
    return this.handover.mine(a);
  }
  @Get(':id/conversation') conversation(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
  ) {
    return this.handover.conversation(a, i);
  }
  @Post(':id/accept') @HttpCode(200) accept(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
  ) {
    return this.handover.accept(a, i);
  }
  @Post(':id/reschedule') @HttpCode(200) reschedule(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(timeSchema)) b: { at: string },
  ) {
    return this.handover.reschedule(a, i, new Date(b.at));
  }
  @Post(':id/escalate') @HttpCode(200) escalate(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(noteSchema)) b: { note: string },
  ) {
    return this.handover.escalate(a, i, b.note);
  }
  @Post(':id/outcome') @HttpCode(200) outcome(
    @SalesActor() a: CrmActor,
    @Param('id', id()) i: string,
    @Body(pipe(salesOutcomeSchema)) b: SalesOutcomeInput,
  ) {
    return this.handover.outcome(a, i, b);
  }
}

/** Meta, the voice worker and owners with a personal link. */
@Controller('sales-agent')
export class SalesAgentPublicController {
  constructor(
    private readonly chat: SaConversationService,
    private readonly leads: SaLeadsService,
  ) {}
  @Public()
  @Get('whatsapp/webhook')
  @Header('Content-Type', 'text/plain')
  challenge(@Query() q: Record<string, unknown>) {
    return this.chat.challenge(q);
  }
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 3000 } })
  @Post('whatsapp/webhook')
  @HttpCode(200)
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') sig?: string,
  ) {
    return this.chat.webhook(req.rawBody, sig);
  }
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 600 } })
  @Post('voice/turn')
  @HttpCode(200)
  voice(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-fastque-signature') sig?: string,
  ) {
    return this.chat.voiceTurn(req.rawBody, sig);
  }
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('join/open')
  @HttpCode(200)
  open(@Body(pipe(tokenSchema)) b: { token: string }) {
    if (!salesOn()) throw saNotFound();
    return this.leads.openJoin(b.token);
  }
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('join/claim')
  @HttpCode(200)
  claim(
    @CurrentUser() u: AuthenticatedUser,
    @Body(pipe(tokenSchema)) b: { token: string },
  ) {
    if (!salesOn()) throw saNotFound();
    return this.leads.claimJoin(b.token, u.id);
  }
}
