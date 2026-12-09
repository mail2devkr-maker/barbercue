import { Prisma } from '@prisma/client';
import { premiumPaymentClaimSchema } from '@barbercue/shared';
import { PremiumPaymentsService } from './premium-payments.service';

describe('PremiumPaymentsService (Premium by UPI)', () => {
  const plan = { id: 'pro', name: 'Pro', priceInr: new Prisma.Decimal('299.00'), isActive: true };
  let prisma: { premiumPaymentClaim: { count: jest.Mock; create: jest.Mock; findMany: jest.Mock } };
  let plans: { findByIdOrThrow: jest.Mock; listActivePlans: jest.Mock };
  let service: PremiumPaymentsService;

  beforeEach(() => {
    process.env.PREMIUM_UPI_ID = 'fastque@ybl';
    delete process.env.PREMIUM_UPI_PAYEE_NAME;
    prisma = {
      premiumPaymentClaim: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(async ({ data }) => ({
          id: 'c1',
          ...data,
          status: 'PENDING',
          createdAt: new Date('2026-12-10T00:00:00Z'),
          reviewedAt: null,
        })),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    plans = {
      findByIdOrThrow: jest.fn().mockResolvedValue(plan),
      listActivePlans: jest.fn().mockResolvedValue([{ id: 'pro', name: 'Pro' }]),
    };
    service = new PremiumPaymentsService(prisma as never, plans as never);
  });

  afterAll(() => delete process.env.PREMIUM_UPI_ID);

  it('shows the UPI ID only when it is a valid UPI ID', () => {
    expect(service.upi()).toEqual({ upiId: 'fastque@ybl', payeeName: 'FastQue' });
    process.env.PREMIUM_UPI_ID = 'javascript:alert(1)';
    expect(service.upi().upiId).toBeNull();
    delete process.env.PREMIUM_UPI_ID;
    expect(service.upi().upiId).toBeNull();
  });

  it('records the payment as PENDING at the plan price from the database (never from the client)', async () => {
    const out = await service.claim('u1', { planId: 'pro', utr: '412345678901' });
    expect(prisma.premiumPaymentClaim.create).toHaveBeenCalledWith({
      data: { userId: 'u1', planId: 'pro', amountInr: plan.priceInr, utr: '412345678901' },
    });
    expect(out).toMatchObject({ status: 'PENDING', amountInr: 299, planName: 'Pro' });
  });

  it('refuses when buying is switched off', async () => {
    delete process.env.PREMIUM_UPI_ID;
    await expect(service.claim('u1', { planId: 'pro', utr: '412345678901' })).rejects.toMatchObject({
      code: 'PREMIUM_UPI_NOT_CONFIGURED',
    });
  });

  it('allows one payment being checked at a time', async () => {
    prisma.premiumPaymentClaim.count.mockResolvedValue(1);
    await expect(service.claim('u1', { planId: 'pro', utr: '412345678901' })).rejects.toMatchObject({
      code: 'PREMIUM_PAYMENT_ALREADY_PENDING',
    });
    expect(prisma.premiumPaymentClaim.create).not.toHaveBeenCalled();
  });

  it('refuses a UTR that was already used', async () => {
    prisma.premiumPaymentClaim.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
    );
    await expect(service.claim('u1', { planId: 'pro', utr: '412345678901' })).rejects.toMatchObject({
      code: 'PREMIUM_UTR_ALREADY_USED',
    });
  });

  it('cleans and checks the UTR', () => {
    expect(premiumPaymentClaimSchema.parse({ planId: 'pro', utr: ' 4123 4567 8901 ' }).utr).toBe('412345678901');
    expect(premiumPaymentClaimSchema.safeParse({ planId: 'pro', utr: '123' }).success).toBe(false);
    expect(premiumPaymentClaimSchema.safeParse({ planId: 'gold', utr: '412345678901' }).success).toBe(false);
  });
});
