import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  Role,
  SITE_METRICS_PATHS,
  appPhoneSchema,
  searchVisitSchema,
  siteVisitSchema,
  webVitalsBatchSchema,
  type AppPhoneInput,
  type SearchVisitInput,
  type SiteVisitInput,
  type WebVitalsBatchInput,
} from '@barbercue/shared';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SiteMetricsService } from './site-metrics.service';

@Controller(SITE_METRICS_PATHS.siteMetrics)
export class SiteMetricsController {
  constructor(private readonly metrics: SiteMetricsService) {}

  @Public()
  @Post(SITE_METRICS_PATHS.visit)
  @HttpCode(HttpStatus.NO_CONTENT)
  async recordVisit(
    @Headers('user-agent') userAgent: string | undefined,
    @Body(new ZodValidationPipe(siteVisitSchema)) body: SiteVisitInput,
  ): Promise<void> {
    await this.metrics.recordUniqueVisitor(body.visitorId, userAgent);
  }

  /** Anonymous real-user speed samples; at most 10 per call, rate limited per IP. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post(SITE_METRICS_PATHS.vitals)
  @HttpCode(HttpStatus.NO_CONTENT)
  async recordVitals(
    @Headers('user-agent') userAgent: string | undefined,
    @Body(new ZodValidationPipe(webVitalsBatchSchema)) body: WebVitalsBatchInput,
  ): Promise<void> {
    await this.metrics.recordVitals(body, userAgent);
  }

  /** One more visit from a search engine: a daily count for each page, nothing about the visitor. */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post(SITE_METRICS_PATHS.searchVisits)
  @HttpCode(HttpStatus.NO_CONTENT)
  async recordSearchVisit(
    @Headers('user-agent') userAgent: string | undefined,
    @Body(new ZodValidationPipe(searchVisitSchema)) body: SearchVisitInput,
  ): Promise<void> {
    await this.metrics.recordSearchVisit(body, userAgent);
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Get(SITE_METRICS_PATHS.searchVisits)
  searchVisits(@Query('days') days?: string) {
    return this.metrics.searchVisitsReport(Number(days) || 28);
  }

  /** The app was opened on a new phone: a daily count, nothing about the phone. */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post(SITE_METRICS_PATHS.appPhones)
  @HttpCode(HttpStatus.NO_CONTENT)
  async recordAppPhone(
    @Body(new ZodValidationPipe(appPhoneSchema)) body: AppPhoneInput,
  ): Promise<void> {
    await this.metrics.recordAppPhone(body);
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Get(SITE_METRICS_PATHS.appPhones)
  appPhones() {
    return this.metrics.appPhonesReport();
  }

  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Get(SITE_METRICS_PATHS.vitals)
  vitalsReport(@Query('days') days?: string) {
    return this.metrics.vitalsReport(Number(days) || 7);
  }
}
