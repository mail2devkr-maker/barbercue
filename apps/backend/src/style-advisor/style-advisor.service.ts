import { BadRequestException, HttpStatus, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import {
  HairstylePreviewDto,
  STYLE_ADVISOR_FREE_DEFAULTS,
  STYLE_GALLERY_CATALOG,
  StyleAdvisorErrorCode,
  type StyleAdvisorAllowanceDto,
  type StyleJobDto,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { AiCreditService } from '../premium/ai-credit.service';
import { AI_IMAGE_PROVIDER, AiImageProvider, type StyleTarget } from './ai-image-provider';
import { PushDispatchService } from '../push-notifications/push-dispatch.service';
import { LaptopImageQueue } from './laptop-image-queue';
import { StyleLooksService } from './style-looks.service';

/** AI_IMAGE_PROVIDER=laptop is the ON switch for pictures made on FastQue's own computer. */
const laptopMode = () => process.env.AI_IMAGE_PROVIDER === 'laptop';
const DEFAULT_LAPTOP_STYLE = 'short neat fade haircut';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB — a phone selfie comfortably fits well under this.
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Today's date in India (YYYY-MM-DD): free looks reset at IST midnight. */
export function istDay(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

function envInt(name: string, fallback: number, max: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : fallback;
}

/**
 * Free looks (owner request, 9 Dec 2026): any signed-in customer gets a few Gemini pictures a day,
 * and the whole site has a daily ceiling so the bill cannot run away.
 *   STYLE_ADVISOR_FREE_IMAGES_PER_DAY   per customer (default 6; 0 = Premium credits only)
 *   STYLE_ADVISOR_DAILY_IMAGE_CAP       all customers together (default 200)
 */
export function freeLimits() {
  return {
    perCustomer: envInt(
      'STYLE_ADVISOR_FREE_IMAGES_PER_DAY',
      STYLE_ADVISOR_FREE_DEFAULTS.imagesPerCustomerPerDay,
      100,
    ),
    allCustomers: envInt(
      'STYLE_ADVISOR_DAILY_IMAGE_CAP',
      STYLE_ADVISOR_FREE_DEFAULTS.imagesPerDayAllCustomers,
      100_000,
    ),
  };
}

class FreeAllowanceExhausted extends Error {}

type Payment =
  | { kind: 'free'; userId: string; day: string; images: number }
  | { kind: 'credit'; subscriptionId: string };

@Injectable()
export class StyleAdvisorService {
  constructor(
    @Inject(AI_IMAGE_PROVIDER)
    private readonly provider: AiImageProvider,
    private readonly aiCredits: AiCreditService,
    private readonly prisma: PrismaService,
    @Optional() private readonly looks?: StyleLooksService,
    @Optional() private readonly push?: PushDispatchService,
  ) {}

  private readonly logger = new Logger(StyleAdvisorService.name);
  private readonly queue = new LaptopImageQueue<Payment>();

  /**
   * `file` is validated here — before it ever reaches the provider — so a bad upload fails fast
   * with a clear client error instead of an opaque provider-side failure. The image buffer lives
   * only in this call's memory (see StyleAdvisorController's multer config: memoryStorage, never
   * disk) and is discarded the moment this method returns; nothing here writes it anywhere.
   *
   * Paying for it: today's free pictures first, then (when those are used up) a Premium AI credit.
   * Either is reserved BEFORE the provider is called and given back on any failure, so a customer
   * never loses a free look or a credit for a picture that was not made.
   *
   * `styleId` (AI Style Gallery): put exactly that gallery look on the photo. Only ids from the
   * shared STYLE_GALLERY_CATALOG are accepted. A custom hairstyle description requests one image.
   */
  async generate(
    userId: string,
    file: Express.Multer.File | undefined,
    styleId?: string,
    prompt?: unknown,
    queued = false,
  ): Promise<{ results: HairstylePreviewDto[]; freeLeftToday: number | null; jobId?: string }> {
    let styles: StyleTarget[] | undefined;
    if (prompt !== undefined) {
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 400 || styleId) {
        throw new BadRequestException('Describe one hairstyle in 400 characters or fewer.');
      }
      styles = [{ id: 'custom', name: 'Custom hairstyle', kind: 'hair', description: prompt.trim() }];
    }
    if (styleId !== undefined && styleId !== '') {
      const look = STYLE_GALLERY_CATALOG.find((s) => s.id === styleId);
      if (!look) {
        throw new AppException(
          StyleAdvisorErrorCode.UNKNOWN_STYLE,
          'Please pick a look from the AI Style Gallery.',
          HttpStatus.BAD_REQUEST,
        );
      }
      styles = [{ id: look.id, name: look.name, kind: look.kind }];
    }
    if (!file) {
      throw new AppException(
        StyleAdvisorErrorCode.IMAGE_REQUIRED,
        'Please upload a photo to continue.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype) || file.size > MAX_IMAGE_BYTES) {
      throw new AppException(
        StyleAdvisorErrorCode.INVALID_IMAGE,
        'Please upload a JPEG, PNG, or WebP photo under 5MB.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (laptopMode()) return this.enqueue(userId, file, styles?.[0], queued);

    const images = styles?.length ?? STYLE_ADVISOR_FREE_DEFAULTS.advisorRunImages;
    const payment = await this.reserve(userId, images);
    try {
      const results = styles
        ? await this.provider.generate(file.buffer, file.mimetype, styles)
        : await this.provider.generate(file.buffer, file.mimetype);
      if (payment.kind === 'credit') await this.aiCredits.consumeCredit(payment.subscriptionId);
      const freeLeftToday =
        payment.kind === 'free' ? (await this.allowance(userId)).freeLeftToday : null;
      return { results, freeLeftToday };
    } catch (err) {
      await this.giveBack(payment);
      throw err;
    }
  }

  /** One picture, later: the photo waits in memory until the image computer collects it. */
  private async enqueue(userId: string, file: Express.Multer.File, style: StyleTarget | undefined, queued: boolean) {
    await this.expireJobs();
    // Older apps expect the pictures in the reply, so they are told the feature is unavailable.
    if (!queued || !this.queue.workerOnline()) {
      throw new AppException(
        StyleAdvisorErrorCode.AI_GENERATION_FAILED,
        'AI looks are not available right now. Please try again later. Your photo was not stored.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (style?.kind === 'beard') {
      throw new BadRequestException('Beard looks are not available yet. Please choose a hairstyle.');
    }
    if (!this.queue.accepts(userId)) {
      throw new AppException(
        StyleAdvisorErrorCode.AI_RATE_LIMITED,
        'A picture is already being made, or many people are waiting. Please try again in a few minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const payment = await this.reserve(userId, 1);
    const job = this.queue.add({
      userId,
      photo: file.buffer,
      styleName: style && style.id !== 'custom' ? style.name : (style?.description ? 'Custom hairstyle' : DEFAULT_LAPTOP_STYLE),
      description: style?.description,
      payment,
    });
    const freeLeftToday = payment.kind === 'free' ? (await this.allowance(userId, true)).freeLeftToday : null;
    return { results: [], freeLeftToday, jobId: job.id };
  }

  jobStatus(userId: string, id: string): StyleJobDto {
    const job = this.queue.get(id);
    if (!job || job.userId !== userId) throw new NotFoundException('That picture is no longer waiting. Please try again.');
    return { id: job.id, state: job.state, lookId: job.lookId ?? null };
  }

  async nextJob() {
    this.queue.seen();
    await this.expireJobs();
    const job = laptopMode() ? this.queue.take() : undefined;
    if (!job?.photo) return { job: null };
    return {
      job: { id: job.id, styleName: job.styleName, description: job.description ?? null, photo: job.photo.toString('base64') },
    };
  }

  async finishJob(id: string, file: Express.Multer.File | undefined) {
    this.queue.seen();
    const job = this.queue.get(id);
    if (!job || job.state !== 'working' || !this.looks) return { saved: false };
    try {
      const look = await this.looks.add(job.userId, file, job.styleName);
      job.lookId = look.id;
      this.queue.move(job, 'done');
    } catch (err) {
      this.logger.warn(`Could not save a finished look: ${err instanceof Error ? err.message : 'unknown error'}`);
      await this.failJob(id);
      return { saved: false };
    }
    if (job.payment.kind === 'credit') await this.aiCredits.consumeCredit(job.payment.subscriptionId);
    await this.tell(job.userId);
    return { saved: true };
  }

  async failJob(id: string) {
    this.queue.seen();
    const job = this.queue.get(id);
    if (!job || job.state === 'done' || job.state === 'failed') return { failed: false };
    this.queue.move(job, 'failed');
    await this.giveBack(job.payment);
    return { failed: true };
  }

  private async expireJobs(): Promise<void> {
    for (const job of this.queue.sweep()) await this.giveBack(job.payment);
  }

  /** In-app note and phone notification. A failure here never loses the saved picture. */
  private async tell(userId: string): Promise<void> {
    try {
      await this.prisma.notification.create({
        data: {
          userId,
          channel: 'IN_APP',
          type: 'style.look.ready',
          payload: {},
          status: 'SENT',
          sentAt: new Date(),
          deepLink: 'account/style-gallery',
        },
      });
      await this.push?.dispatchToUser(userId, {
        title: 'Your new look is ready',
        body: 'Open My Looks to see it.',
        data: { type: 'style.look.ready' },
      });
    } catch (err) {
      this.logger.warn(`Could not tell the customer the look is ready: ${err instanceof Error ? err.message : 'unknown error'}`);
    }
  }

  async allowance(userId: string, queued = false): Promise<StyleAdvisorAllowanceDto> {
    const day = istDay();
    const limits = freeLimits();
    const [mine, all] = await Promise.all([
      this.prisma.styleAdvisorUsage.findUnique({ where: { userId_day: { userId, day } } }),
      this.prisma.styleAdvisorUsage.aggregate({ where: { day }, _sum: { images: true } }),
    ]);
    const configured =
      process.env.AI_IMAGE_PROVIDER === 'gemini' && !!process.env.GEMINI_API_KEY?.trim();
    const laptop = laptopMode();
    if (laptop) await this.expireJobs();
    const on = laptop ? queued && this.queue.workerOnline() : configured;
    return {
      available: on && (all._sum.images ?? 0) < limits.allCustomers,
      ...(laptop ? { queued: true, advisorRunImages: 1 } : {}),
      freePerDay: limits.perCustomer,
      freeLeftToday: Math.max(0, limits.perCustomer - (mine?.images ?? 0)),
      ...(laptop ? {} : { advisorRunImages: STYLE_ADVISOR_FREE_DEFAULTS.advisorRunImages }),
    } as StyleAdvisorAllowanceDto;
  }

  private async reserve(userId: string, images: number): Promise<Payment> {
    const day = istDay();
    const limits = freeLimits();
    try {
      await this.prisma.$transaction(async (tx) => {
        const all = await tx.styleAdvisorUsage.aggregate({
          where: { day },
          _sum: { images: true },
        });
        if ((all._sum.images ?? 0) + images > limits.allCustomers) {
          throw new AppException(
            StyleAdvisorErrorCode.DAILY_CAPACITY_REACHED,
            'So many people made looks today that we have paused it until tomorrow. Please try again tomorrow.',
            HttpStatus.SERVICE_UNAVAILABLE,
          );
        }
        const row = await tx.styleAdvisorUsage.upsert({
          where: { userId_day: { userId, day } },
          create: { userId, day, images },
          update: { images: { increment: images } },
        });
        // Rolls the increment back: today's free looks are not enough for this request.
        if (row.images > limits.perCustomer) throw new FreeAllowanceExhausted();
      });
      return { kind: 'free', userId, day, images };
    } catch (err) {
      if (!(err instanceof FreeAllowanceExhausted)) throw err;
    }
    try {
      return { kind: 'credit', subscriptionId: await this.aiCredits.reserveCredit(userId) };
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === StyleAdvisorErrorCode.PREMIUM_REQUIRED) {
        throw new AppException(
          StyleAdvisorErrorCode.FREE_LIMIT_REACHED,
          "You have used today's free AI looks. Come back tomorrow for more.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw err;
    }
  }

  private async giveBack(payment: Payment): Promise<void> {
    if (payment.kind === 'credit') {
      await this.aiCredits.releaseCredit(payment.subscriptionId);
      return;
    }
    await this.prisma.styleAdvisorUsage.updateMany({
      where: { userId: payment.userId, day: payment.day, images: { gte: payment.images } },
      data: { images: { decrement: payment.images } },
    });
  }
}
