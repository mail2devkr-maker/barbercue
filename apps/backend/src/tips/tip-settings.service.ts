import { Injectable } from '@nestjs/common';
import type { TipPlatformConfig, TipSalonSetting } from '@prisma/client';
import { TIP_DEFAULT_SUGGESTED_PAISE, type TipPlatformConfigInput, type TipSalonSettingsDto, type TipSalonSettingsInput } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { TipAuditService } from './tip-audit.service';
import { tipConflict, tipNotFound, tipsEnabled } from './tips-config';

const CONFIG_ID = 'default';
export type TipConfig = Omit<TipPlatformConfig, 'updatedAt' | 'updatedById'>;

const DEFAULTS: TipConfig = {
  id: CONFIG_ID,
  enabled: false,
  providerEnabled: false,
  directUpiEnabled: false,
  combinedCheckoutEnabled: false,
  minPaise: 1000,
  maxPaise: 500000,
  suggestedPaise: [...TIP_DEFAULT_SUGGESTED_PAISE],
  tipWindowDays: 60,
  lastReconciledAt: null,
  lastReconcileProblems: 0,
};

/** Platform, salon: who may use tips and with which amounts. */
@Injectable()
export class TipSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: TipAuditService,
  ) {}

  async config(): Promise<TipConfig> {
    return (await this.prisma.tipPlatformConfig.findUnique({ where: { id: CONFIG_ID } })) ?? DEFAULTS;
  }

  async setConfig(actorId: string, input: TipPlatformConfigInput): Promise<TipConfig> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.tipPlatformConfig.findUnique({ where: { id: CONFIG_ID } });
      const saved = await tx.tipPlatformConfig.upsert({
        where: { id: CONFIG_ID },
        update: { ...input, updatedById: actorId },
        create: { id: CONFIG_ID, ...input, updatedById: actorId },
      });
      await this.audit.log(tx, { actorUserId: actorId, action: 'PLATFORM_CONFIG_CHANGED', metadata: { before: before && pick(before), after: input } });
      return saved;
    });
  }

  /** Every switch above the staff member is on. */
  salonActive(config: TipConfig, s: TipSalonSetting | null): boolean {
    return tipsEnabled() && config.enabled && !!s?.allowed && s.enabled;
  }

  suggested(config: TipConfig, s: TipSalonSetting | null): number[] {
    const own = s?.suggestedPaise.length ? s.suggestedPaise : config.suggestedPaise;
    const fits = own.filter((a) => a >= config.minPaise && a <= config.maxPaise);
    return (fits.length ? fits : [config.minPaise]).sort((a, b) => a - b);
  }

  async salon(salonId: string): Promise<{ config: TipConfig; setting: TipSalonSetting | null; active: boolean }> {
    const [config, setting] = await Promise.all([this.config(), this.prisma.tipSalonSetting.findUnique({ where: { salonId } })]);
    return { config, setting, active: this.salonActive(config, setting) };
  }

  async salonDto(salonId: string): Promise<TipSalonSettingsDto> {
    const { config, setting } = await this.salon(salonId);
    return {
      salonId,
      allowed: setting?.allowed ?? false,
      platformEnabled: config.enabled,
      enabled: setting?.enabled ?? false,
      suggestedPaise: this.suggested(config, setting),
      invoiceQrEnabled: setting?.invoiceQrEnabled ?? true,
      remindersEnabled: setting?.remindersEnabled ?? false,
      minPaise: config.minPaise,
      maxPaise: config.maxPaise,
    };
  }

  async setSalon(actorId: string, salonId: string, input: TipSalonSettingsInput): Promise<TipSalonSettingsDto> {
    const { config, setting } = await this.salon(salonId);
    if (input.enabled && !setting?.allowed) throw tipConflict('FastQue has not opened digital tips for this salon yet.');
    if (input.suggestedPaise?.some((a) => a < config.minPaise || a > config.maxPaise))
      throw tipConflict('A suggested amount is outside the allowed range.', undefined, { minPaise: config.minPaise, maxPaise: config.maxPaise });
    await this.prisma.$transaction(async (tx) => {
      await tx.tipSalonSetting.upsert({ where: { salonId }, update: { ...input, updatedById: actorId }, create: { salonId, ...input, updatedById: actorId } });
      await this.audit.log(tx, { actorUserId: actorId, action: 'SALON_SETTINGS_CHANGED', salonId, metadata: input });
    });
    return this.salonDto(salonId);
  }

  /** FastQue opens or closes a salon (pilot control). */
  async allowSalon(actorId: string, salonId: string, allowed: boolean): Promise<TipSalonSettingsDto> {
    if (!(await this.prisma.salon.findUnique({ where: { id: salonId }, select: { id: true } }))) throw tipNotFound('Salon');
    await this.prisma.$transaction(async (tx) => {
      await tx.tipSalonSetting.upsert({ where: { salonId }, update: { allowed, updatedById: actorId }, create: { salonId, allowed, updatedById: actorId } });
      await this.audit.log(tx, { actorUserId: actorId, action: allowed ? 'SALON_ALLOWED' : 'SALON_BLOCKED', salonId });
    });
    return this.salonDto(salonId);
  }
}

const pick = (c: TipPlatformConfig) => ({
  enabled: c.enabled,
  providerEnabled: c.providerEnabled,
  directUpiEnabled: c.directUpiEnabled,
  combinedCheckoutEnabled: c.combinedCheckoutEnabled,
  minPaise: c.minPaise,
  maxPaise: c.maxPaise,
  suggestedPaise: c.suggestedPaise,
  tipWindowDays: c.tipWindowDays,
});
