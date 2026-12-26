import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Patch,
  Post,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AI_STUDIO_ADMIN_ROLES,
  AI_STUDIO_PATHS as P,
  grantAiStudioCreditsSchema,
  updateAiStudioAdminSettingsSchema,
  type AiStudioAdminDto,
  type AiStudioRollout,
  type AuthenticatedUser,
  type GrantAiStudioCreditsInput,
  type UpdateAiStudioAdminSettingsInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AppException } from '../common/exceptions/app.exception';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { istWindowStarts } from '../video-studio/video-studio.service';
import { AiStudioSettingsService } from './ai-studio-settings.service';
import { STUDIO_TEMPLATES, toTemplateDto } from './engine/templates';

@Injectable()
export class AiStudioAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AiStudioSettingsService,
  ) {}

  async get(): Promise<AiStudioAdminDto> {
    const { dayStart, monthStart } = istWindowStarts(new Date());
    const done = { status: 'SUCCEEDED' };
    const month = { createdAt: { gte: monthStart } };
    const r = this.prisma.aiStudioRender;
    const [
      s,
      problems,
      videosTotal,
      videosToday,
      videosThisMonth,
      shops,
      failedThisMonth,
      average,
      stored,
      media,
      grants,
      waiting,
      byTemplate,
      byCity,
      failures,
    ] = await Promise.all([
      this.settings.get(),
      this.settings.problems(),
      r.count({ where: done }),
      r.count({ where: { ...done, createdAt: { gte: dayStart } } }),
      r.count({ where: { ...done, ...month } }),
      r.findMany({
        where: { ...done, ...month },
        distinct: ['salonId'],
        select: { salonId: true },
      }),
      r.count({ where: { status: 'FAILED', ...month } }),
      r.aggregate({
        where: { ...done, kind: 'REEL', ...month },
        _avg: { renderMs: true },
      }),
      r.aggregate({ _sum: { storedBytes: true } }),
      this.prisma.aiStudioMedia.aggregate({ _sum: { storedBytes: true } }),
      this.prisma.aiStudioCreditGrant.aggregate({ _sum: { amount: true } }),
      r.count({ where: { status: { in: ['QUEUED', 'RUNNING'] } } }),
      r.groupBy({
        by: ['templateId'],
        where: { ...done, ...month },
        _count: true,
        orderBy: { _count: { templateId: 'desc' } },
        take: 8,
      }),
      this.prisma.$queryRaw<{ city: string; count: number }[]>(
        Prisma.sql`SELECT c.name AS city, count(*)::int AS count FROM ai_studio_renders r JOIN salons s ON s.id = r."salonId" JOIN cities c ON c.id = s."cityId" WHERE r.status = 'SUCCEEDED' AND r."createdAt" >= ${monthStart} GROUP BY c.name ORDER BY count DESC, city LIMIT 10`,
      ),
      r.findMany({
        where: { status: 'FAILED' },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);
    const names = new Map(
      (
        await this.prisma.salon.findMany({
          where: {
            id: { in: [...failures.map((f) => f.salonId), ...s.pilotSalonIds] },
          },
          select: { id: true, name: true },
        })
      ).map((x) => [x.id, x.name]),
    );
    const finished = videosThisMonth + failedThisMonth;
    return {
      settings: {
        rollout: s.rollout as AiStudioRollout,
        pilotSalonIds: s.pilotSalonIds,
        freeMonthlyCredits: s.freeMonthlyCredits,
        maxDailyRendersPerSalon: s.maxDailyRendersPerSalon,
        retentionDays: s.retentionDays,
        disabledTemplateIds: s.disabledTemplateIds,
      },
      pilotShops: s.pilotSalonIds.map((id) => ({
        id,
        name: names.get(id) ?? 'Shop no longer exists',
      })),
      ready: !problems.length,
      problems,
      templates: STUDIO_TEMPLATES.map(toTemplateDto),
      stats: {
        videosTotal,
        videosToday,
        videosThisMonth,
        activeShopsThisMonth: shops.length,
        failedThisMonth,
        successRate: finished
          ? Math.round((videosThisMonth / finished) * 100)
          : null,
        averageRenderSeconds:
          average._avg.renderMs === null
            ? null
            : Math.round(average._avg.renderMs / 1000),
        storageBytes:
          (stored._sum.storedBytes ?? 0) + (media._sum.storedBytes ?? 0),
        creditsGranted: grants._sum.amount ?? 0,
        waiting,
        byCity: byCity.map((x) => ({ city: x.city, count: Number(x.count) })),
        byTemplate: byTemplate.map((x) => ({
          templateId: x.templateId ?? '',
          count: x._count,
        })),
        recentFailures: failures.map((f) => ({
          id: f.id,
          salonName: names.get(f.salonId) ?? '',
          errorMessage: f.errorMessage ?? '',
          createdAt: f.createdAt.toISOString(),
        })),
      },
    };
  }

  async update(
    userId: string,
    input: UpdateAiStudioAdminSettingsInput,
  ): Promise<AiStudioAdminDto> {
    if (
      input.disabledTemplateIds &&
      STUDIO_TEMPLATES.every((t) => input.disabledTemplateIds!.includes(t.id))
    )
      throw new AppException(
        'AI_STUDIO_TEMPLATES',
        'Keep at least one template switched on.',
        HttpStatus.BAD_REQUEST,
      );
    const data = { ...input, updatedById: userId };
    await this.prisma.$transaction([
      this.prisma.aiStudioSetting.upsert({
        where: { id: 'main' },
        create: { id: 'main', ...data },
        update: data,
      }),
      this.prisma.auditLog.create({
        data: {
          actorUserId: userId,
          action: 'AI_STUDIO_SETTINGS_CHANGED',
          entityType: 'AiStudioSetting',
          entityId: 'main',
          metadata: input,
        },
      }),
    ]);
    return this.get();
  }

  async grant(
    userId: string,
    input: GrantAiStudioCreditsInput,
  ): Promise<AiStudioAdminDto> {
    const salon = await this.prisma.salon.findUnique({
      where: { id: input.salonId },
      select: { id: true },
    });
    if (!salon)
      throw new AppException(
        'SALON_NOT_FOUND',
        'Shop not found.',
        HttpStatus.NOT_FOUND,
      );
    // A repeated request finds its own key and gives nothing a second time.
    if (
      !(await this.prisma.aiStudioCreditGrant.findUnique({
        where: { grantKey: input.grantKey },
      }))
    ) {
      try {
        await this.prisma.$transaction([
          this.prisma.aiStudioCreditGrant.create({
            data: { ...input, grantedById: userId },
          }),
          this.prisma.auditLog.create({
            data: {
              actorUserId: userId,
              action: 'AI_STUDIO_CREDITS_GRANTED',
              entityType: 'Salon',
              entityId: input.salonId,
              metadata: { amount: input.amount, reason: input.reason },
            },
          }),
        ]);
      } catch (e) {
        if (!(
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2002'
        ))
          throw e;
      }
    }
    return this.get();
  }
}

@Controller(P.admin)
@Roles(...AI_STUDIO_ADMIN_ROLES)
export class AiStudioAdminController {
  constructor(private readonly admin: AiStudioAdminService) {}

  @Get()
  get() {
    return this.admin.get();
  }

  @Patch()
  update(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateAiStudioAdminSettingsSchema))
    body: UpdateAiStudioAdminSettingsInput,
  ) {
    return this.admin.update(u.id, body);
  }

  @Post(P.credits)
  grant(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(grantAiStudioCreditsSchema))
    body: GrantAiStudioCreditsInput,
  ) {
    return this.admin.grant(u.id, body);
  }
}
