import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BookingErrorCode,
  effectiveFreeCancellationWindowMinutes,
  type CancellationPolicyDto,
  type CancellationChargeSettingsDto,
  type CancellationChargeSettingsInput,
  ChargeType,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';

@Injectable()
export class CancellationPolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
  ) {}

  async getSettings(
    userId: string,
    salonId: string,
  ): Promise<CancellationChargeSettingsDto> {
    await this.salonAccess.assertOwnerOrAdminAccess(userId, salonId);
    const p = await this.getEffectivePolicy(salonId);
    return {
      enabled: p.lateCancellationChargeValue > 0 || p.noShowChargeValue > 0,
      chargeType: p.noShowChargeType as ChargeType,
      lateCancellationValue: p.lateCancellationChargeValue,
      noShowValue: p.noShowChargeValue,
    };
  }

  async saveSettings(
    userId: string,
    salonId: string,
    input: CancellationChargeSettingsInput,
  ): Promise<CancellationChargeSettingsDto> {
    await this.salonAccess.assertOwnerOrAdminAccess(userId, salonId);
    const { freeCancellationWindowMinutes, appointmentArrivalGraceMinutes, queueCallResponseGraceMinutes } =
      await this.getEffectivePolicy(salonId);
    const charges = {
      lateCancellationChargeType: input.chargeType,
      lateCancellationChargeValue: input.enabled ? input.lateCancellationValue : 0,
      noShowChargeType: input.chargeType,
      noShowChargeValue: input.enabled ? input.noShowValue : 0,
    };
    await this.prisma.cancellationPolicy.upsert({
      where: { salonId },
      create: {
        salonId,
        freeCancellationWindowMinutes,
        appointmentArrivalGraceMinutes,
        queueCallResponseGraceMinutes,
        ...charges,
      },
      update: charges,
    });
    return this.getSettings(userId, salonId);
  }

  /**
   * DATABASE.md: "CancellationPolicy (salonId nullable = platform default row, used when a salon
   * hasn't configured its own)". The platform-default row (salonId: null) is seeded once by
   * prisma/seed.ts — a genuinely missing default (should never happen in a correctly seeded
   * environment) is a hard error, never silently hard-coded numbers in application code.
   */
  async getEffectivePolicy(salonId: string): Promise<CancellationPolicyDto> {
    const salonPolicy = await this.prisma.cancellationPolicy.findUnique({
      where: { salonId },
    });
    const policy =
      salonPolicy ??
      (await this.prisma.cancellationPolicy.findFirst({
        where: { salonId: null },
      }));
    if (!policy) {
      throw new AppException(
        BookingErrorCode.CANCELLATION_POLICY_MISSING,
        'No cancellation policy is configured for this salon and no platform default exists.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return {
      salonId,
      freeCancellationWindowMinutes: policy.freeCancellationWindowMinutes,
      effectiveFreeCancellationWindowMinutes: effectiveFreeCancellationWindowMinutes(
        policy.freeCancellationWindowMinutes,
      ),
      lateCancellationChargeType: policy.lateCancellationChargeType,
      // Charges are the owner's choice: until a shop saves its own, nothing is charged. The platform
      // row only supplies the time windows.
      lateCancellationChargeValue: salonPolicy ? Number(policy.lateCancellationChargeValue) : 0,
      noShowChargeType: policy.noShowChargeType,
      noShowChargeValue: salonPolicy ? Number(policy.noShowChargeValue) : 0,
      appointmentArrivalGraceMinutes: policy.appointmentArrivalGraceMinutes,
      queueCallResponseGraceMinutes: policy.queueCallResponseGraceMinutes,
    };
  }
}
