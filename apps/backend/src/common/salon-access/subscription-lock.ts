import { HttpStatus } from '@nestjs/common';
import { SUBSCRIPTION_EXPIRED_CODE } from '@barbercue/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../exceptions/app.exception';

/** Off until the owner of the platform switches it on (after payments are set up). Trials run either way. */
export const subscriptionEnforced = () => process.env.SUBSCRIPTION_ENFORCEMENT_ENABLED === 'true';

/** A shop is locked when its trial is over and no paid pack covers this moment. */
export async function isSubscriptionLocked(prisma: PrismaService, salonId: string): Promise<boolean> {
  if (!subscriptionEnforced()) return false;
  const salon = await prisma.salon.findUnique({ where: { id: salonId }, select: { trialEndsAt: true } });
  const now = new Date();
  // No trial yet (no service completed through FastQue): nothing to expire.
  if (!salon?.trialEndsAt || salon.trialEndsAt > now) return false;
  const paid = await prisma.paySalonPlanPeriod.findFirst({
    where: { salonId, periodStart: { lte: now }, periodEnd: { gt: now } },
    select: { id: true },
  });
  return !paid;
}

export async function assertSubscriptionOpen(prisma: PrismaService, salonId: string): Promise<void> {
  if (await isSubscriptionLocked(prisma, salonId)) {
    throw new AppException(
      SUBSCRIPTION_EXPIRED_CODE,
      'Your FastQue subscription has ended. Renew it under Subscription on fastque.com to use the shop dashboard again.',
      HttpStatus.PAYMENT_REQUIRED,
    );
  }
}
