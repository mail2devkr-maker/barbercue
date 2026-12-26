import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { createHash } from 'crypto';
import { z } from 'zod';
import {
  ADMIN_PATHS,
  Role,
  leadAreaSchema,
  leadBulkSchema,
  leadDuplicateDecisionSchema,
  leadEnquirySchema,
  leadEraseSchema,
  leadFeedbackSchema,
  leadImportSchema,
  leadKeywordCreateSchema,
  leadKeywordUpdateSchema,
  leadListQuerySchema,
  leadMergeSchema,
  leadPauseSchema,
  leadRunSchema,
  leadSettingsSchema,
  leadSignalCreateSchema,
  leadUpdateSchema,
  leadWeightsProposalSchema,
  type LeadAreaInput,
  type LeadBulkInput,
  type LeadBusinessCategory,
  type LeadEnquiryInput,
  type LeadKeywordCategory,
  type LeadListQuery,
  type LeadMeDto,
  type LeadOutcome,
  type LeadRunInput,
  type LeadScoreWeights,
  type LeadSettings,
  type LeadSignalCreateInput,
  type LeadUpdateInput,
} from '@barbercue/shared';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { CrmActor } from '../crm/crm-access.service';
import { guessLeadField } from '../crm/crm-leads.service';
import { readSpreadsheet } from '../inventory/upload/spreadsheet-reader';
import { PrismaService } from '../prisma/prisma.service';
import { LiAgentService } from './li-agent.service';
import { LiConfigService, MIN_OUTCOMES_EACH } from './li-config.service';
import { LiInboundService } from './li-inbound.service';
import { LiProspectsService } from './li-prospects.service';
import { LiReportsService } from './li-reports.service';
import { LiSignalsService } from './li-signals.service';
import {
  LeadActor,
  LeadIntelGuard,
  LeadPermit,
  clip,
  leadFlag,
  leadPermissions,
  liFail,
} from './li-support';
import { GooglePlacesCheck } from './sources/social.sources';
import type { BusinessRecord } from './sources/source-types';

const pipe = (s: z.ZodTypeAny) => new ZodValidationPipe(s);
const uuid = new ParseUUIDPipe({ version: '4' });
const listPipe = pipe(leadListQuerySchema);
const signalQuery = z
  .object({
    status: z.enum(['OPEN', 'DISMISSED']).optional(),
    linked: z.enum(['true', 'false']).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
const linkSchema = z
  .object({
    prospectId: z.string().uuid().optional(),
    businessName: z.string().trim().min(2).max(160).optional(),
    city: z.string().trim().max(80).optional().nullable(),
  })
  .strict()
  .refine(
    (v) => !!v.prospectId !== !!v.businessName,
    'Choose a lead or give the salon name.',
  );
const activateSchema = z
  .object({ acceptUntested: z.boolean().optional() })
  .strict();
const MAX_FILE = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 5000;

/** Lead Intelligence for FastQue staff. It finds and ranks; it has no route that contacts anybody. */
@Controller(`${ADMIN_PATHS.admin}/lead-intelligence`)
@Roles(
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
  Role.SALES_ADMIN,
  Role.PLATFORM_VIEWER,
)
@UseGuards(LeadIntelGuard)
@LeadPermit('view')
export class LeadIntelController {
  places = new GooglePlacesCheck();
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: LiConfigService,
    private readonly prospects: LiProspectsService,
    private readonly signals: LiSignalsService,
    private readonly agent: LiAgentService,
    private readonly inbound: LiInboundService,
    private readonly reports: LiReportsService,
  ) {}

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  async me(@LeadActor() a: CrmActor): Promise<LeadMeDto> {
    const s = await this.config.state();
    return {
      can: leadPermissions(a),
      paused: s.paused,
      pausedReason: s.pausedReason,
      schedulerOn: leadFlag('LEAD_INTEL_SCHEDULER_ENABLED'),
      ai: this.signals.aiStatus(s.settings.aiEnabled),
    };
  }

  @Get('overview')
  overview() {
    return this.reports.overview();
  }

  // ---------- Leads ----------

  @Get('leads')
  @Header('Cache-Control', 'private, no-store')
  leads(@Query(listPipe) q: LeadListQuery) {
    return this.reports.list(q);
  }
  @Get('leads/map')
  @Header('Cache-Control', 'private, no-store')
  map(@Query(listPipe) q: LeadListQuery) {
    return this.reports.map(q);
  }
  @Get('leads/places')
  placesRanking(@Query(listPipe) q: LeadListQuery) {
    return this.reports.places(q);
  }
  @Get('leads/export.:format')
  @LeadPermit('export')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async export(
    @Param('format') format: string,
    @Query(listPipe) q: LeadListQuery,
    @LeadActor() a: CrmActor,
    @Res() res: Response,
  ) {
    if (format !== 'csv' && format !== 'xlsx')
      throw liFail('FORMAT', 'Choose csv or xlsx.');
    const f = await this.reports.export(q, format, a.userId);
    res
      .set({
        'Content-Type': f.type,
        'Content-Disposition': `attachment; filename="${f.name}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(f.body);
  }
  @Post('leads/bulk')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  bulk(@LeadActor() a: CrmActor, @Body(pipe(leadBulkSchema)) b: LeadBulkInput) {
    return this.prospects.bulk(a, b);
  }
  @Post('leads/merge')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  merge(
    @LeadActor() a: CrmActor,
    @Body(pipe(leadMergeSchema)) b: { keepId: string; removeId: string },
  ) {
    return this.prospects.merge(b.keepId, b.removeId, a.userId);
  }
  @Get('leads/:id')
  @Header('Cache-Control', 'private, no-store')
  lead(@Param('id', uuid) id: string) {
    return this.prospects.detail(id);
  }
  @Put('leads/:id')
  @LeadPermit('manage')
  update(
    @Param('id', uuid) id: string,
    @LeadActor() a: CrmActor,
    @Body(pipe(leadUpdateSchema)) b: LeadUpdateInput,
  ) {
    return this.prospects.update(id, b, a.userId);
  }
  @Post('leads/:id/feedback')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  feedback(
    @Param('id', uuid) id: string,
    @LeadActor() a: CrmActor,
    @Body(pipe(leadFeedbackSchema))
    b: { outcome: LeadOutcome; note?: string | null },
  ) {
    return this.prospects.feedback(id, b.outcome, b.note ?? null, a.userId);
  }
  @Post('leads/:id/undo-merge')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  undo(@Param('id', uuid) id: string, @LeadActor() a: CrmActor) {
    return this.prospects.undoMerge(id, a.userId);
  }
  @Post('leads/:id/erase')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('configure')
  erase(
    @Param('id', uuid) id: string,
    @LeadActor() a: CrmActor,
    @Body(pipe(leadEraseSchema)) b: { reason: string },
  ) {
    return this.prospects.erase(id, b.reason, a.userId);
  }

  /** A paid lookup, made only when a person asks for it and the spending limits allow it. */
  @Post('leads/:id/google-check')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async googleCheck(@Param('id', uuid) id: string, @LeadActor() a: CrmActor) {
    const { settings } = await this.config.state();
    if (!settings.sources.GOOGLE_PLACES.enabled || !this.places.configured())
      throw liFail(
        'NOT_CONNECTED',
        'The Google check is not connected or is turned off.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const cost = GooglePlacesCheck.priceMicroUsd()!;
    if ((await this.config.requestsLeft('GOOGLE_PLACES', settings)) < 1)
      throw liFail(
        'LIMIT',
        "Today's limit for Google checks is used up.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const problem = await this.config.budgetProblem(cost);
    if (problem) throw liFail('BUDGET', problem, HttpStatus.PAYMENT_REQUIRED);
    const p = await this.prospects.detail(id);
    const meter = { requests: 0, bytes: 0 };
    let ok = false;
    try {
      const matches = await this.places.find(
        p.name,
        [p.locality, p.city].filter(Boolean).join(' '),
        p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null,
        meter,
      );
      ok = true;
      await this.config.event('PLACES_CHECK', 'Checked on Google', {
        prospectId: id,
        actorUserId: a.userId,
        data: { results: matches.length },
      });
      return { matches, notice: 'Shown live from Google and not saved.' };
    } catch {
      throw liFail(
        'GOOGLE',
        'Google did not answer. Try again later.',
        HttpStatus.BAD_GATEWAY,
      );
    } finally {
      await this.config.usage('GOOGLE_PLACES', meter, {
        costMicroUsd: cost,
        ok,
      });
    }
  }

  // ---------- Duplicates and posts ----------

  @Get('duplicates')
  @Header('Cache-Control', 'private, no-store')
  duplicates() {
    return this.reports.duplicates();
  }
  @Post('duplicates/:id')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  decide(
    @Param('id', uuid) id: string,
    @LeadActor() a: CrmActor,
    @Body(pipe(leadDuplicateDecisionSchema))
    b: { decision: 'MERGE' | 'KEEP_BOTH' },
  ) {
    return this.prospects.decideDuplicate(id, b.decision, a.userId);
  }
  @Get('signals')
  @Header('Cache-Control', 'private, no-store')
  signalList(@Query(pipe(signalQuery)) q: z.infer<typeof signalQuery>) {
    return this.signals.list(q);
  }
  @Post('signals')
  @LeadPermit('manage')
  addSignal(
    @LeadActor() a: CrmActor,
    @Body(pipe(leadSignalCreateSchema)) b: LeadSignalCreateInput,
  ) {
    return this.signals.addManual(b, a.userId);
  }
  @Post('signals/:id/link')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  link(
    @Param('id', uuid) id: string,
    @LeadActor() a: CrmActor,
    @Body(pipe(linkSchema))
    b: { prospectId?: string; businessName?: string; city?: string | null },
  ) {
    return this.signals.link(id, b, a.userId);
  }
  @Post('signals/:id/dismiss')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  dismiss(@Param('id', uuid) id: string, @LeadActor() a: CrmActor) {
    return this.signals.dismiss(id, a.userId);
  }

  // ---------- Control centre ----------

  @Get('settings')
  async settings() {
    const s = await this.config.state();
    return {
      ...s,
      sources: await this.reports.sources(),
      ai: this.signals.aiStatus(s.settings.aiEnabled),
    };
  }
  @Put('settings')
  @LeadPermit('configure')
  saveSettings(
    @LeadActor() a: CrmActor,
    @Body(pipe(leadSettingsSchema)) b: LeadSettings,
  ) {
    return this.config.saveSettings(b, a.userId);
  }
  @Put('pause')
  @LeadPermit('configure')
  pause(
    @LeadActor() a: CrmActor,
    @Body(pipe(leadPauseSchema)) b: { paused: boolean; reason?: string | null },
  ) {
    return this.config.pause(b.paused, b.reason ?? null, a.userId);
  }
  @Get('areas')
  areas() {
    return this.config.areas();
  }
  @Post('areas')
  @LeadPermit('configure')
  addArea(
    @LeadActor() a: CrmActor,
    @Body(pipe(leadAreaSchema)) b: LeadAreaInput,
  ) {
    return this.config.saveArea(null, b, a.userId);
  }
  @Put('areas/:id')
  @LeadPermit('configure')
  saveArea(
    @Param('id', uuid) id: string,
    @LeadActor() a: CrmActor,
    @Body(pipe(leadAreaSchema)) b: LeadAreaInput,
  ) {
    return this.config.saveArea(id, b, a.userId);
  }
  @Get('keywords')
  keywords() {
    return this.reports.keywords();
  }
  @Post('keywords')
  @LeadPermit('configure')
  addKeywords(
    @LeadActor() a: CrmActor,
    @Body(pipe(leadKeywordCreateSchema))
    b: { phrases: string[]; category: LeadKeywordCategory },
  ) {
    return this.config.addKeywords(b.phrases, b.category, a.userId);
  }
  @Put('keywords/:id')
  @LeadPermit('configure')
  setKeyword(
    @Param('id', uuid) id: string,
    @LeadActor() a: CrmActor,
    @Body(pipe(leadKeywordUpdateSchema)) b: { status: string },
  ) {
    return this.config.setKeyword(id, b.status, a.userId);
  }

  /** A list FastQue may use (association, supplier, franchise). Uses the same column names as the CRM import. */
  @Post('import')
  @LeadPermit('configure')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_FILE, files: 1 } }),
  )
  async importList(
    @LeadActor() a: CrmActor,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(pipe(leadImportSchema))
    b: { sourceName: string; sourceUrl?: string | null; city?: string | null },
  ) {
    if (!file?.buffer?.length)
      throw liFail('FILE', 'Choose a .csv or .xlsx file.');
    const rows = (
      readSpreadsheet(file.buffer, file.originalname).sheets[0]?.rows ?? []
    )
      .map((r) => Array.from(r, (c) => (c?.text ?? '').trim()))
      .filter((r) => r.some(Boolean));
    const fields = (rows[0] ?? []).map((h) => guessLeadField(h));
    if (!fields.includes('shopName'))
      throw liFail('FILE', 'The first row needs a "Salon name" column.');
    if (rows.length - 1 > MAX_IMPORT_ROWS)
      throw liFail('FILE', `At most ${MAX_IMPORT_ROWS} rows per file.`);
    const records: BusinessRecord[] = [];
    let unusable = 0;
    for (const r of rows.slice(1)) {
      const v = (f: string) => clip(r[fields.indexOf(f)], 500);
      const name = v('shopName');
      if (!name) {
        unusable += 1;
        continue;
      }
      const num = (f: string, max: number) =>
        v(f) && Math.abs(Number(v(f))) <= max && Number(v(f)) !== 0
          ? Number(v(f))
          : null;
      const [lat, lng] = [num('latitude', 90), num('longitude', 180)];
      const city = v('city') ?? b.city ?? null;
      const type = `${v('businessType') ?? ''} ${name}`.toLowerCase();
      const category: LeadBusinessCategory = /barber/.test(type)
        ? 'BARBER'
        : /nail/.test(type)
          ? 'NAIL_SALON'
          : /\bspa\b/.test(type)
            ? 'SPA'
            : /parlou?r|beauty/.test(type)
              ? 'BEAUTY_SALON'
              : 'UNISEX_SALON';
      records.push({
        source: 'FILE_IMPORT',
        externalId: createHash('sha256')
          .update(
            [b.sourceName, name, v('phone'), city, v('addressLine')]
              .join('|')
              .toLowerCase(),
          )
          .digest('hex'),
        url: b.sourceUrl ?? null,
        license: `List: ${b.sourceName}`.slice(0, 120),
        name,
        category,
        phones: [v('phone'), v('alternatePhone'), v('whatsappPhone')].filter(
          (x): x is string => !!x,
        ),
        email: v('email'),
        website: null,
        socials: [],
        addressLine: v('addressLine'),
        locality: v('locality'),
        city,
        state: v('state'),
        postalCode: v('postalCode'),
        lat: lat != null && lng != null ? lat : null,
        lng: lat != null && lng != null ? lng : null,
        operatingStatus: 'UNKNOWN',
        existence: 0.6,
        // A name in someone's list is a claim about the owner, not proof.
        ownerName: v('ownerName'),
        ownerStatus: v('ownerName') ? 'PROBABLE_OWNER' : undefined,
        data: { list: b.sourceName },
      });
    }
    const { counts } = await this.prospects.ingest(records, null);
    await this.config.event(
      'IMPORT',
      `Imported a list of ${records.length} rows`,
      { actorUserId: a.userId, data: { list: b.sourceName, ...counts } },
    );
    return { ...counts, rejected: counts.rejected + unusable };
  }

  // ---------- Runs, results, scoring ----------

  @Get('monitoring')
  monitoring() {
    return this.reports.monitoring();
  }
  @Post('runs')
  @LeadPermit('manage')
  run(@LeadActor() a: CrmActor, @Body(pipe(leadRunSchema)) b: LeadRunInput) {
    return this.agent.startManual(b, a.userId);
  }
  @Post('runs/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  cancel(@Param('id', uuid) id: string, @LeadActor() a: CrmActor) {
    return this.agent.cancel(id, a.userId);
  }
  @Post('tasks/:id/retry')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('manage')
  retry(@Param('id', uuid) id: string, @LeadActor() a: CrmActor) {
    return this.agent.retry(id, a.userId);
  }
  @Get('campaigns')
  async campaigns() {
    return {
      status: this.inbound.status(),
      rows: await this.inbound.campaigns(),
    };
  }
  @Get('quality')
  quality() {
    return this.reports.quality();
  }
  @Get('history')
  @LeadPermit('configure')
  history() {
    return this.reports.history();
  }

  @Post('scoring')
  @LeadPermit('configure')
  async propose(
    @LeadActor() a: CrmActor,
    @Body(pipe(leadWeightsProposalSchema))
    b: { weights: LeadScoreWeights; note: string },
  ) {
    const active = await this.config.activeWeights();
    const [mine, current] = await Promise.all([
      this.reports.evaluate(b.weights),
      this.reports.evaluate(active.weights),
    ]);
    const last = await this.prisma.liScoreModel.aggregate({
      _max: { version: true },
    });
    const row = await this.prisma.liScoreModel.create({
      data: {
        version: (last._max.version ?? 0) + 1,
        weights: b.weights,
        note: b.note,
        createdByUserId: a.userId,
        evaluation: {
          candidate: mine,
          current: { version: active.version, ...current },
        },
      },
    });
    await this.config.event(
      'SCORING',
      `Scoring version ${row.version} proposed`,
      { actorUserId: a.userId, data: { version: row.version } },
    );
    return row;
  }

  /** Puts a version into use after comparing it with the current one on real sales outcomes. */
  @Post('scoring/:version/activate')
  @HttpCode(HttpStatus.OK)
  @LeadPermit('configure')
  async activate(
    @Param('version') v: string,
    @LeadActor() a: CrmActor,
    @Body(pipe(activateSchema)) b: { acceptUntested?: boolean },
  ) {
    const version = /^\d{1,6}$/.test(v) ? Number(v) : 0;
    const row = await this.prisma.liScoreModel.findUnique({
      where: { version },
    });
    if (!row || row.status === 'ACTIVE')
      throw liFail(
        'NOT_FOUND',
        'Choose a version that is not in use.',
        HttpStatus.NOT_FOUND,
      );
    const active = await this.config.activeWeights();
    const [mine, current] = await Promise.all([
      this.reports.evaluate(row.weights as LeadScoreWeights),
      this.reports.evaluate(active.weights),
    ]);
    if (mine.auc == null && !b.acceptUntested)
      throw liFail(
        'UNTESTED',
        `There are not enough sales results to test this yet (${mine.positives} useful and ${mine.negatives} not useful; ${MIN_OUTCOMES_EACH} of each are needed).`,
        HttpStatus.CONFLICT,
        { canAccept: true },
      );
    if (mine.auc != null && current.auc != null && mine.auc < current.auc)
      throw liFail(
        'WORSE',
        `This version ranks real results worse (${mine.auc}) than the one in use (${current.auc}).`,
        HttpStatus.CONFLICT,
      );
    await this.prisma.$transaction([
      this.prisma.liScoreModel.updateMany({
        where: { status: 'ACTIVE' },
        data: { status: 'RETIRED' },
      }),
      this.prisma.liScoreModel.update({
        where: { version },
        data: {
          status: 'ACTIVE',
          activatedAt: new Date(),
          evaluation: {
            candidate: mine,
            current: { version: active.version, ...current },
          },
        },
      }),
    ]);
    await this.config.event('SCORING', `Scoring version ${version} is in use`, {
      actorUserId: a.userId,
      data: { version, untested: mine.auc == null },
    });
    const rescored = await this.prospects.rescore();
    return { version, rescored };
  }
}

/**
 * Doors for salon owners and ad platforms. No session exists here: the form is rate limited, Meta
 * signs its messages, Google sends the shared key. Each answers 404 until it is switched on.
 */
@Controller('lead-intel')
export class LeadIntelPublicController {
  constructor(private readonly inbound: LiInboundService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('enquiry')
  @HttpCode(HttpStatus.OK)
  enquiry(@Body(pipe(leadEnquirySchema)) b: LeadEnquiryInput) {
    return this.inbound.enquiry(b);
  }

  @Public()
  @Get('meta-webhook')
  verify(@Query() q: Record<string, string>, @Res() res: Response) {
    res.type('text/plain').send(this.inbound.metaChallenge(q));
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('meta-webhook')
  @HttpCode(HttpStatus.OK)
  meta(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-hub-signature-256') signature?: string,
  ) {
    return this.inbound.metaWebhook(req.rawBody, signature);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('google-lead-form')
  @HttpCode(HttpStatus.OK)
  google(@Body() b: Record<string, unknown>) {
    return this.inbound.googleWebhook(b ?? {});
  }
}
