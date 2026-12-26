import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type AiStudioSetting } from '@prisma/client';
import type { AiStudioCreditsDto, AiStudioRollout } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { istWindowStarts } from '../video-studio/video-studio.service';
import { ffmpegProblems } from './engine/ffmpeg';

type Settings = Omit<AiStudioSetting, 'updatedAt' | 'updatedById'>;
const DEFAULTS: Settings = {
  id: 'main',
  rollout: 'OFF',
  pilotSalonIds: [],
  freeMonthlyCredits: 10,
  maxDailyRendersPerSalon: 20,
  retentionDays: 180,
  disabledTemplateIds: [],
};
/** A waiting, running or finished job uses its credit. A failed or cancelled one gives it back by no longer matching. */
export const COUNTS = { in: ['QUEUED', 'RUNNING', 'SUCCEEDED'] };

@Injectable()
export class AiStudioSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  async get(): Promise<Settings> {
    return (
      (await this.prisma.aiStudioSetting.findUnique({
        where: { id: 'main' },
      })) ?? DEFAULTS
    );
  }

  isOpenFor(s: Settings, salonId: string): boolean {
    const rollout = s.rollout as AiStudioRollout;
    return (
      rollout === 'ALL' ||
      (rollout === 'PILOT' && s.pilotSalonIds.includes(salonId))
    );
  }

  async requireOpen(salonId: string): Promise<Settings> {
    const s = await this.get();
    if (!this.isOpenFor(s, salonId))
      throw new AppException(
        'AI_STUDIO_OFF',
        'AI Marketing Studio is not switched on for your shop yet.',
        HttpStatus.FORBIDDEN,
      );
    return s;
  }

  /** What stops this server from making videos. Empty: ready. */
  async problems(): Promise<string[]> {
    return [
      ...(this.storage.isConfigured
        ? []
        : [
            'Private file storage is not set up (PRIVATE_STORAGE_DIR or OBJECT_STORAGE_PRIVATE_BUCKET).',
          ]),
      ...(await ffmpegProblems()),
    ];
  }

  async credits(
    db: Prisma.TransactionClient,
    salonId: string,
    s: Settings,
    now = new Date(),
  ): Promise<AiStudioCreditsDto> {
    const { monthStart } = istWindowStarts(now);
    const [free, bonus, grants] = await Promise.all([
      db.aiStudioRender.count({
        where: {
          salonId,
          creditSource: 'FREE',
          status: COUNTS,
          createdAt: { gte: monthStart },
        },
      }),
      db.aiStudioRender.count({
        where: { salonId, creditSource: 'BONUS', status: COUNTS },
      }),
      db.aiStudioCreditGrant.aggregate({
        where: { salonId },
        _sum: { amount: true },
      }),
    ]);
    const freeLeft = Math.max(0, s.freeMonthlyCredits - free);
    const bonusLeft = Math.max(0, (grants._sum.amount ?? 0) - bonus);
    return {
      freeLeft,
      freeMonthly: s.freeMonthlyCredits,
      bonusLeft,
      totalLeft: freeLeft + bonusLeft,
    };
  }
}
