import { Injectable } from '@nestjs/common';
import {
  FIELD_DEFAULT_SETTINGS,
  fieldSettingsSchema,
  type FieldSettings,
  type FieldWorkHours,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { hoursOf } from './field-common';

/** Company-wide settings (one row), cached for 30 s because every upload needs them. */
@Injectable()
export class FieldSettingsService {
  private cache: { at: number; value: FieldSettings } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<FieldSettings> {
    if (this.cache && Date.now() - this.cache.at < 30_000)
      return this.cache.value;
    const row = await this.prisma.fieldTrackingSettings.findUnique({
      where: { id: 1 },
    });
    const parsed = fieldSettingsSchema.safeParse({
      ...FIELD_DEFAULT_SETTINGS,
      ...(row?.settings as object | undefined),
    });
    const value = parsed.success ? parsed.data : FIELD_DEFAULT_SETTINGS;
    this.cache = { at: Date.now(), value };
    return value;
  }

  async update(
    settings: FieldSettings,
    userId: string,
  ): Promise<FieldSettings> {
    await this.prisma.$transaction([
      this.prisma.fieldTrackingSettings.upsert({
        where: { id: 1 },
        create: { id: 1, settings, updatedByUserId: userId },
        update: { settings, updatedByUserId: userId },
      }),
      this.prisma.auditLog.create({
        data: {
          actorUserId: userId,
          action: 'FIELD_TRACKING_SETTINGS_UPDATED',
          entityType: 'FIELD_TRACKING',
          entityId: 'settings',
          metadata: settings,
        },
      }),
    ]);
    this.cache = null;
    return this.get();
  }

  /** The employee's own hours, or the company's. */
  hoursFor(settings: FieldSettings, own: unknown): FieldWorkHours {
    return (
      hoursOf(own) ?? {
        start: settings.workStart,
        end: settings.workEnd,
        days: settings.workDays,
      }
    );
  }
}
