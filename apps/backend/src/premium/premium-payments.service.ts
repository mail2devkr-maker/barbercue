import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  PremiumErrorCode,
  type PremiumPaymentClaimDto,
  type PremiumPaymentClaimInput,
  type PremiumUpiDto,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { PremiumPlansService } from './premium-plans.service';

/** A UPI ID: handle@bank, nothing that could carry a link or script. */
const UPI_ID = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/;

/**
 * Premium by UPI (owner request 9 Dec 2026). No payment gateway: the customer pays FastQue's UPI
 * ID in their own UPI app, then records the UTR here. The claim stays PENDING until FastQue checks
 * the money arrived; nothing here grants Premium.
 *
 *   PREMIUM_UPI_ID          the UPI ID customers pay (unset = buying is switched off)
 *   PREMIUM_UPI_PAYEE_NAME  name shown in the UPI app (default "FastQue")
 */
@Injectable()
export class PremiumPaymentsService {
  private readonly logger = new Logger(PremiumPaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PremiumPlansService,
  ) {}

  upi(): PremiumUpiDto {
    const raw = process.env.PREMIUM_UPI_ID?.trim() ?? '';
    const name = (process.env.PREMIUM_UPI_PAYEE_NAME?.trim() || 'FastQue').slice(0, 60);
    return { upiId: UPI_ID.test(raw) ? raw : null, payeeName: name };
  }

  async claim(userId: string, input: PremiumPaymentClaimInput): Promise<PremiumPaymentClaimDto> {
    if (!this.upi().upiId) {
      throw new AppException(
        PremiumErrorCode.UPI_NOT_CONFIGURED,
        'Buying Premium is not switched on yet.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const plan = await this.plans.findByIdOrThrow(input.planId);
    const pending = await this.prisma.premiumPaymentClaim.count({
      where: { userId, status: 'PENDING' },
    });
    if (pending > 0) {
      throw new AppException(
        PremiumErrorCode.PAYMENT_ALREADY_PENDING,
        'We are still checking your earlier payment. Premium starts as soon as it is confirmed.',
        HttpStatus.CONFLICT,
      );
    }
    try {
      const row = await this.prisma.premiumPaymentClaim.create({
        data: { userId, planId: plan.id, amountInr: plan.priceInr, utr: input.utr },
      });
      this.logger.log(`Premium UPI payment recorded: claim ${row.id}, plan ${plan.id}, PENDING`);
      return this.toDto(row, plan.name);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppException(
          PremiumErrorCode.UTR_ALREADY_USED,
          'This transaction ID was already used. Please check the UTR in your UPI app.',
          HttpStatus.CONFLICT,
        );
      }
      throw err;
    }
  }

  async mine(userId: string): Promise<PremiumPaymentClaimDto[]> {
    const rows = await this.prisma.premiumPaymentClaim.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    const names = new Map(
      (await this.plans.listActivePlans()).map((p) => [p.id, p.name] as const),
    );
    return rows.map((r) => this.toDto(r, names.get(r.planId) ?? r.planId));
  }

  private toDto(
    r: {
      id: string;
      planId: string;
      amountInr: Prisma.Decimal | number;
      utr: string;
      status: PremiumPaymentClaimDto['status'];
      createdAt: Date;
      reviewedAt: Date | null;
    },
    planName: string,
  ): PremiumPaymentClaimDto {
    return {
      id: r.id,
      planId: r.planId,
      planName,
      amountInr: Number(r.amountInr),
      utr: r.utr,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
    };
  }
}
