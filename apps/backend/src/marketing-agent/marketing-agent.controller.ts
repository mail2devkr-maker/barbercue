import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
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
  type RawBodyRequest,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import {
  MKT_ALWAYS_ON,
  Role,
  mktAdActionSchema,
  mktAdSchema,
  mktAnalyticsSchema,
  mktAssetSchema,
  mktBrandSchema,
  mktCampaignActionSchema,
  mktCampaignSchema,
  mktCharacterSchema,
  mktContentQuerySchema,
  mktDecisionSchema,
  mktExperimentSchema,
  mktGenerateSchema,
  mktIdeaActionSchema,
  mktIdeaQuerySchema,
  mktInsightSchema,
  mktMetricSchema,
  mktModeSchema,
  mktPostActionSchema,
  mktProduceSchema,
  mktReplySchema,
  mktScheduleSchema,
  mktSeriesSchema,
  mktSettingsSchema,
  mktStopSchema,
  mktWriteSchema,
  type MktTier,
} from '@barbercue/shared';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { CrmActor } from '../crm/crm-access.service';
import { ffmpegProblems } from '../ai-studio/engine/ffmpeg';
import { listenDir, voiceDir } from './engine/voice';
import { MaConfigService } from './ma-config.service';
import { MaDailyService } from './ma-daily.service';
import { MaGrowthService } from './ma-growth.service';
import { MaIdeasService } from './ma-ideas.service';
import { MaJobsService } from './ma-jobs.service';
import { MaLeadsService } from './ma-leads.service';
import { MaLibraryService } from './ma-library.service';
import { MaLlmService } from './ma-llm.service';
import { MaMediaService } from './ma-media.service';
import { MaPublishService } from './ma-publish.service';
import { MaStudioService } from './ma-studio.service';
import {
  MarketingActor,
  MarketingAgentGuard,
  MarketingPermit,
  maFail,
  maNotFound,
  marketingOn,
  marketingPermissions,
} from './ma-support';

const pipe = <T extends z.ZodTypeAny>(s: T) => new ZodValidationPipe(s);
const editSchema = z
  .object({ script: z.unknown(), note: z.string().trim().min(1).max(300) })
  .strict();
const acceptSchema = z.object({ accept: z.boolean() }).strict();
const activeSchema = z.object({ active: z.boolean() }).strict();
const tierSchema = z
  .enum(['ECONOMY', 'STANDARD', 'PREMIUM'])
  .default('ECONOMY');
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const statusSchema = z
  .enum(['NEW', 'DRAFTED', 'REPLIED', 'IGNORED', 'ESCALATED'])
  .optional();
type In<T extends z.ZodTypeAny> = z.infer<T>;

/** AI Marketing Studio (docs/marketing-agent/API.md). The guard asks the database for the role on every request. */
@Controller('admin/marketing-agent')
@Roles(
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
  Role.SALES_ADMIN,
  Role.PLATFORM_VIEWER,
)
@UseGuards(MarketingAgentGuard)
export class MarketingAgentController {
  constructor(
    private readonly config: MaConfigService,
    private readonly ideas: MaIdeasService,
    private readonly studio: MaStudioService,
    private readonly publish: MaPublishService,
    private readonly leads: MaLeadsService,
    private readonly growth: MaGrowthService,
    private readonly library: MaLibraryService,
    private readonly jobs: MaJobsService,
    private readonly llm: MaLlmService,
    private readonly media: MaMediaService,
    private readonly daily: MaDailyService,
  ) {}

  @Get('me')
  @MarketingPermit('view')
  async me(@MarketingActor() a: CrmActor) {
    const s = await this.config.state();
    return {
      can: marketingPermissions(a),
      mode: s.mode,
      stopped: s.stopped,
      stoppedReason: s.stoppedReason,
      features: s.settings.features,
      alwaysOn: MKT_ALWAYS_ON,
    };
  }
  @Get('overview')
  @MarketingPermit('view')
  overview() {
    return this.growth.overview();
  }

  // ---------- Idea Lab ----------
  @Get('ideas')
  @MarketingPermit('view')
  listIdeas(@Query(pipe(mktIdeaQuerySchema)) q: In<typeof mktIdeaQuerySchema>) {
    return this.ideas.list(q);
  }
  @Post('ideas/generate')
  @HttpCode(200)
  @MarketingPermit('manage')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  generate(
    @Body(pipe(mktGenerateSchema)) b: In<typeof mktGenerateSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.ideas.generate(b, a.userId);
  }
  @Post('ideas/:id')
  @HttpCode(200)
  @MarketingPermit('manage')
  actIdea(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktIdeaActionSchema)) b: In<typeof mktIdeaActionSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.ideas.act(id, b, a.userId);
  }
  @Post('ideas/:id/write')
  @HttpCode(200)
  @MarketingPermit('manage')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  write(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktWriteSchema)) b: In<typeof mktWriteSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.studio
      .write(id, b, a.userId)
      .then((c) => ({ id: c.id, title: c.title }));
  }

  // ---------- AI Video Studio ----------
  @Get('contents')
  @MarketingPermit('view')
  contents(
    @Query(pipe(mktContentQuerySchema)) q: In<typeof mktContentQuerySchema>,
  ) {
    return this.studio.list(q);
  }
  @Get('contents/:id')
  @MarketingPermit('view')
  content(@Param('id', ParseUUIDPipe) id: string) {
    return this.studio.detail(id);
  }
  @Get('contents/:id/versions/:version')
  @MarketingPermit('view')
  version(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', pipe(z.coerce.number().int().min(1).max(10_000)))
    version: number,
  ) {
    return this.studio.version(id, version);
  }
  @Get('contents/:id/subtitles')
  @MarketingPermit('view')
  @Header('Content-Type', 'application/x-subrip; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="fastque-subtitles.srt"')
  subtitles(@Param('id', ParseUUIDPipe) id: string) {
    return this.studio.subtitles(id);
  }
  @Get('contents/:id/estimate')
  @MarketingPermit('view')
  estimate(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('tier', pipe(tierSchema)) tier: MktTier,
  ) {
    return this.studio.estimate(id, tier);
  }
  @Put('contents/:id')
  @MarketingPermit('manage')
  edit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(editSchema)) b: In<typeof editSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.studio.edit(id, b.script, b.note, a.userId);
  }
  @Post('contents/:id/variant')
  @HttpCode(200)
  @MarketingPermit('manage')
  variant(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktWriteSchema)) b: In<typeof mktWriteSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.studio
      .variant(id, b, a.userId)
      .then((c) => ({ id: c.id, title: c.title }));
  }
  @Post('contents/:id/produce')
  @HttpCode(200)
  @MarketingPermit('manage')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  produce(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktProduceSchema)) b: In<typeof mktProduceSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.studio.produce(id, b, a.userId);
  }
  @Post('contents/:id/cancel')
  @HttpCode(200)
  @MarketingPermit('manage')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @MarketingActor() a: CrmActor,
  ) {
    return this.studio.cancel(id, a.userId);
  }
  @Post('contents/:id/decision')
  @HttpCode(200)
  @MarketingPermit('manage')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktDecisionSchema)) b: In<typeof mktDecisionSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.studio.decide(
      id,
      b,
      a.userId,
      marketingPermissions(a).configure,
    );
  }
  @Post('contents/:id/archive')
  @HttpCode(200)
  @MarketingPermit('manage')
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @MarketingActor() a: CrmActor,
  ) {
    return this.studio.archive(id, a.userId);
  }

  // ---------- Calendar ----------
  @Get('calendar')
  @MarketingPermit('view')
  calendar(
    @Query('from', pipe(daySchema)) from: string,
    @Query('to', pipe(daySchema)) to: string,
  ) {
    return this.publish.calendar(from, to);
  }
  @Get('platforms')
  @MarketingPermit('view')
  platforms() {
    return this.publish.platforms();
  }
  @Post('posts')
  @HttpCode(200)
  @MarketingPermit('manage')
  schedule(
    @Body(pipe(mktScheduleSchema)) b: In<typeof mktScheduleSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.publish.schedule(b, a.userId);
  }
  @Post('posts/:id')
  @HttpCode(200)
  @MarketingPermit('manage')
  actPost(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktPostActionSchema)) b: In<typeof mktPostActionSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.publish.act(id, b, a.userId);
  }

  // ---------- Campaigns, adverts, comparisons ----------
  @Get('campaigns')
  @MarketingPermit('view')
  campaigns() {
    return this.growth.campaigns();
  }
  @Post('campaigns')
  @HttpCode(200)
  @MarketingPermit('manage')
  createCampaign(
    @Body(pipe(mktCampaignSchema)) b: In<typeof mktCampaignSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.growth.createCampaign(b, a.userId);
  }
  @Post('campaigns/:id')
  @HttpCode(200)
  @MarketingPermit('manage')
  actCampaign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktCampaignActionSchema)) b: In<typeof mktCampaignActionSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.growth.actCampaign(id, b, a.userId);
  }
  @Get('ads')
  @MarketingPermit('view')
  ads() {
    return this.growth.ads();
  }
  @Post('ads')
  @HttpCode(200)
  @MarketingPermit('manage')
  proposeAd(
    @Body(pipe(mktAdSchema)) b: In<typeof mktAdSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.growth.proposeAd(b, a.userId);
  }
  /** Spends money, so it needs the highest right. Pausing does not. */
  @Post('ads/:id')
  @HttpCode(200)
  @MarketingPermit('manage')
  actAd(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktAdActionSchema)) b: In<typeof mktAdActionSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    if (
      !['pause', 'stop'].includes(b.action) &&
      !marketingPermissions(a).configure
    )
      throw maFail(
        'FORBIDDEN',
        'Only an admin may approve or start adverts.',
        403,
      );
    return this.growth.actAd(id, b, a.userId);
  }
  @Get('experiments')
  @MarketingPermit('view')
  experiments() {
    return this.growth.experiments();
  }
  @Post('experiments')
  @HttpCode(200)
  @MarketingPermit('manage')
  experiment(
    @Body(pipe(mktExperimentSchema)) b: In<typeof mktExperimentSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.growth.createExperiment(b, a.userId);
  }

  // ---------- Brand Kit, characters, series, pictures ----------
  @Get('brand')
  @MarketingPermit('view')
  async brand() {
    const [brand, characters, series, assets, claims] = await Promise.all([
      this.config.brand(),
      this.library.characters(),
      this.library.series(),
      this.library.assets(),
      this.config.claims(),
    ]);
    return { brand, characters, series, assets, prices: claims.prices };
  }
  @Put('brand')
  @MarketingPermit('configure')
  saveBrand(
    @Body(pipe(mktBrandSchema)) b: In<typeof mktBrandSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.config.saveBrand(b, a.userId);
  }
  @Put('characters')
  @MarketingPermit('manage')
  character(
    @Body(pipe(mktCharacterSchema)) b: In<typeof mktCharacterSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.library.saveCharacter(b, a.userId);
  }
  @Put('series')
  @MarketingPermit('manage')
  series(
    @Body(pipe(mktSeriesSchema)) b: In<typeof mktSeriesSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.library.saveSeries(b, a.userId);
  }
  @Post('assets')
  @HttpCode(200)
  @MarketingPermit('manage')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 12 * 1024 * 1024, files: 1 },
    }),
  )
  asset(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('meta') meta: unknown,
    @MarketingActor() a: CrmActor,
  ) {
    if (!file || typeof meta !== 'string')
      throw maFail('INVALID', 'Choose a picture.');
    let raw: unknown;
    try {
      raw = JSON.parse(meta);
    } catch {
      throw maFail('INVALID', 'The details are not readable.');
    }
    const r = mktAssetSchema.safeParse(raw);
    if (!r.success) throw maFail('INVALID', r.error.issues[0].message);
    return this.library.addAsset(r.data, file.buffer, a.userId);
  }
  @Post('assets/:key')
  @HttpCode(200)
  @MarketingPermit('manage')
  setAsset(
    @Param('key') key: string,
    @Body(pipe(activeSchema)) b: In<typeof activeSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.library.setAsset(key, b.active, a.userId);
  }

  // ---------- Marketing Intelligence ----------
  @Get('insights')
  @MarketingPermit('view')
  insights() {
    return this.ideas.insights();
  }
  @Post('insights')
  @HttpCode(200)
  @MarketingPermit('manage')
  insight(
    @Body(pipe(mktInsightSchema)) b: In<typeof mktInsightSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.ideas.addInsight(b, a.userId);
  }
  @Post('research')
  @HttpCode(200)
  @MarketingPermit('manage')
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  research() {
    return this.ideas.research();
  }
  @Get('learnings')
  @MarketingPermit('view')
  learnings() {
    return this.growth.learnings();
  }
  @Post('learnings/run')
  @HttpCode(200)
  @MarketingPermit('manage')
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  learn() {
    return this.growth.learn().then((made) => ({ made }));
  }
  @Post('learnings/:id')
  @HttpCode(200)
  @MarketingPermit('configure')
  decideLearning(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(acceptSchema)) b: In<typeof acceptSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.growth.decideLearning(id, b.accept, a.userId);
  }

  // ---------- Results and leads ----------
  @Get('analytics')
  @MarketingPermit('view')
  analytics(@Query(pipe(mktAnalyticsSchema)) q: In<typeof mktAnalyticsSchema>) {
    return this.growth.analytics(q);
  }
  @Post('metrics')
  @HttpCode(200)
  @MarketingPermit('manage')
  metric(
    @Body(pipe(mktMetricSchema)) b: In<typeof mktMetricSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.growth.addMetric(b, a.userId);
  }
  @Get('leads')
  @MarketingPermit('view')
  attribution(
    @Query('days', pipe(z.coerce.number().int().min(1).max(365).default(90)))
    days: number,
  ) {
    return this.leads.attribution(days);
  }
  @Post('leads/collect')
  @HttpCode(200)
  @MarketingPermit('manage')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  collect() {
    return this.leads.collect();
  }
  @Get('comments')
  @MarketingPermit('view')
  comments(@Query('status', pipe(statusSchema)) status?: string) {
    return this.leads.comments(status);
  }
  @Post('comments/:id')
  @HttpCode(200)
  @MarketingPermit('manage')
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe(mktReplySchema)) b: In<typeof mktReplySchema>,
    @MarketingActor() a: CrmActor,
  ) {
    return this.leads.answer(id, b, a.userId);
  }

  // ---------- Settings & Feature Controls ----------
  @Get('settings')
  @MarketingPermit('view')
  async settings() {
    const [state, platforms, spent, ads, dead, video] = await Promise.all([
      this.config.state(),
      this.publish.platforms(),
      this.config.spent({ kind: { not: 'AD' } }),
      this.config.spent({ kind: 'AD' }),
      this.jobs.dead(),
      ffmpegProblems(),
    ]);
    return {
      ...state,
      platforms,
      dead,
      checks: await this.config.goLive(platforms),
      spent: {
        todayUsd: spent.today.micro / 1e6,
        monthUsd: spent.month.micro / 1e6,
        tokensToday: spent.today.tokens,
        adsMonthUsd: ads.month.micro / 1e6,
      },
      services: [
        {
          name: 'Video (FFmpeg)',
          ok: !video.length,
          text: video.join(' ') || 'Ready',
        },
        {
          name: 'File storage',
          ok: this.library.storageReady(),
          text: this.library.storageReady()
            ? 'Ready'
            : 'Set PRIVATE_STORAGE_DIR',
        },
        {
          name: 'Voice',
          ok: !!voiceDir(),
          text: voiceDir()
            ? 'Local voices are installed'
            : 'Set MARKETING_VOICE_DIR',
        },
        {
          name: 'Listening check',
          ok: !!listenDir(),
          text: listenDir()
            ? 'Every video is listened to after rendering'
            : 'Set MARKETING_LISTEN_DIR; without it speech is checked by its length only',
        },
        {
          name: 'Language model',
          ok: this.llm.health().on,
          text:
            [this.llm.health().fast, this.llm.health().strong]
              .filter(Boolean)
              .join(', ') ||
            'Not connected: ideas and scripts come from the built-in story blocks',
        },
        {
          name: 'AI pictures',
          ok: this.media.health().images,
          text: this.media.health().images
            ? 'Connected'
            : 'Not connected: scenes are drawn',
        },
        {
          name: 'AI video',
          ok: this.media.health().video,
          text: this.media.health().video
            ? 'Connected'
            : 'Not connected: scenes are drawn',
        },
      ],
    };
  }
  @Put('settings')
  @MarketingPermit('configure')
  async save(
    @Body(pipe(mktSettingsSchema)) b: In<typeof mktSettingsSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    const s = await this.config.save(b, a.userId);
    if (!s.settings.features.paidAds || !s.settings.features.master)
      await this.growth.pauseAds({}, 'PAUSED', 'Switched off in the settings');
    if (!s.settings.features.master) this.jobs.abortAll();
    return s;
  }
  @Post('mode')
  @HttpCode(200)
  @MarketingPermit('configure')
  async mode(
    @Body(pipe(mktModeSchema)) b: In<typeof mktModeSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    const s = await this.config.setMode(
      b.mode,
      a.userId,
      b.mode === 'LIVE'
        ? await this.config.goLive(await this.publish.platforms())
        : [],
    );
    if (b.mode !== 'LIVE')
      await this.growth.pauseAds({}, 'PAUSED', 'Back to draft mode');
    return s;
  }
  /** Everybody who works here may stop everything. Only an admin starts it again. */
  @Post('stop')
  @HttpCode(200)
  @MarketingPermit('manage')
  async stop(
    @Body(pipe(mktStopSchema)) b: In<typeof mktStopSchema>,
    @MarketingActor() a: CrmActor,
  ) {
    if (!b.stopped && !marketingPermissions(a).configure)
      throw maFail(
        'FORBIDDEN',
        'Only an admin can start the agent again.',
        403,
      );
    const s = await this.config.stop(b.stopped, b.reason ?? null, a.userId);
    if (!b.stopped) {
      await this.jobs.wake();
      return { ...s, adsStillRunning: [] };
    }
    this.jobs.abortAll();
    return {
      ...s,
      adsStillRunning: await this.growth.pauseAds(
        {},
        'PAUSED',
        'Emergency stop',
      ),
    };
  }
  @Post('jobs/:id/retry')
  @HttpCode(200)
  @MarketingPermit('manage')
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.jobs.retry(id);
  }
  /** Runs today's plan now instead of at six in the morning. */
  @Post('daily')
  @HttpCode(200)
  @MarketingPermit('manage')
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  async today() {
    await this.config.assertOn();
    return this.daily.run();
  }
}

/** Tracking links, the public list of films and Meta's webhook. */
@Controller('marketing')
@Public()
export class MarketingPublicController {
  constructor(
    private readonly leads: MaLeadsService,
    private readonly publish: MaPublishService,
  ) {}

  @Get('go/:code')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  go(@Param('code') code: string) {
    if (!marketingOn()) throw maNotFound();
    return this.leads.go(code.toUpperCase().slice(0, 12));
  }
  @Get('stories')
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  stories() {
    if (!marketingOn()) throw maNotFound();
    return this.publish.stories();
  }
  @Get('meta/webhook')
  challenge(
    @Query() q: Record<string, string | undefined>,
    @Res() res: Response,
  ) {
    if (!marketingOn()) throw maNotFound();
    res.type('text/plain').send(this.leads.challenge(q));
  }
  @Post('meta/webhook')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 600 } })
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature?: string,
  ) {
    if (!marketingOn()) throw maNotFound();
    return this.leads.webhook(req.rawBody, signature);
  }
}
