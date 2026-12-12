import { Injectable, Logger } from '@nestjs/common';
import { isOnboardingDefaultService } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';

export type MenuTrainingStage = 'SUBMITTED' | 'APPROVED';

/**
 * Owner decision (10 Dec 2026): "IRISH ko train kijiye". Each onboarded menu is kept as a training
 * example: the menu photos (storage keys), every AI read of them and the final list a person
 * confirmed. Taken when the employee submits (their corrections) and again on approval (admin
 * corrections). Export with scripts/export-menu-training.ts for fine-tuning IRISH later.
 *
 * Never blocks onboarding: any failure is logged and swallowed.
 */
@Injectable()
export class MenuTrainingService {
  private readonly logger = new Logger(MenuTrainingService.name);

  constructor(private readonly prisma: PrismaService) {}

  async snapshot(applicationId: string, stage: MenuTrainingStage): Promise<void> {
    try {
      const media = await this.prisma.salonOnboardingMedia.findMany({
        where: { applicationId, category: 'MENU', deletedAt: null },
        select: { id: true, storageKey: true, mimeType: true },
        orderBy: { createdAt: 'asc' },
      });
      if (!media.length) return;
      const [extractions, services] = await Promise.all([
        this.prisma.salonOnboardingExtraction.findMany({
          where: { applicationId, mediaId: { in: media.map((m) => m.id) } },
          select: { mediaId: true, provider: true, status: true, result: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.salonOnboardingService.findMany({
          where: { applicationId, isActive: true, confirmedByEmployee: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        }),
      ]);
      const finalRows = services.filter((s) => !isOnboardingDefaultService(s)).map((s) => ({
        name: s.serviceName,
        category: s.category,
        gender: s.applicableGender,
        price: s.basePrice === null ? null : Number(s.basePrice),
        priceType: s.priceType,
        durationMinutes: s.durationMinutes,
        sourceMediaId: s.sourceMediaId,
        fromAi: s.sourceType === 'AI_EXTRACTED',
      }));
      const data = {
        menuImages: media,
        aiReads: extractions.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
        finalRows,
        rowCount: finalRows.length,
      };
      await this.prisma.menuTrainingExample.upsert({
        where: { applicationId_stage: { applicationId, stage } },
        create: { applicationId, stage, ...data },
        update: data,
      });
    } catch (err) {
      this.logger.warn(
        `Menu training snapshot failed for ${applicationId} (${stage}): ${err instanceof Error ? err.message : 'error'}`,
      );
    }
  }
}
