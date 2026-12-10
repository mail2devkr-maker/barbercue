import { MenuTrainingService } from './menu-training.service';

describe('MenuTrainingService (IRISH training data, owner decision 10 Dec 2026)', () => {
  const prismaWith = (over: Record<string, unknown> = {}) => {
    const upsert = jest.fn().mockResolvedValue({});
    const prisma = {
      salonOnboardingMedia: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'm1', storageKey: 'onboarding/a/m1.jpg', mimeType: 'image/jpeg' },
        ]),
      },
      salonOnboardingExtraction: {
        findMany: jest.fn().mockResolvedValue([
          { mediaId: 'm1', provider: 'irish-vision', status: 'SUCCEEDED', result: { rows: 2 }, createdAt: new Date('2026-12-10T00:00:00Z') },
        ]),
      },
      salonOnboardingService: {
        findMany: jest.fn().mockResolvedValue([
          { serviceName: 'Haircut + Eyebrow (free)', category: null, applicableGender: 'WOMEN', basePrice: '200.00', priceType: 'FIXED', durationMinutes: 30, sourceMediaId: null, sourceType: 'MANUAL' },
        ]),
      },
      menuTrainingExample: { upsert },
      ...over,
    };
    return { prisma, upsert };
  };

  it('keeps the menu photo, the AI read and the confirmed list', async () => {
    const { prisma, upsert } = prismaWith();
    await new MenuTrainingService(prisma as never).snapshot('a', 'SUBMITTED');
    const arg = upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ applicationId_stage: { applicationId: 'a', stage: 'SUBMITTED' } });
    expect(arg.create.menuImages[0].storageKey).toBe('onboarding/a/m1.jpg');
    expect(arg.create.aiReads[0].provider).toBe('irish-vision');
    expect(arg.create.finalRows).toEqual([
      { name: 'Haircut + Eyebrow (free)', category: null, gender: 'WOMEN', price: 200, priceType: 'FIXED', durationMinutes: 30, sourceMediaId: null, fromAi: false },
    ]);
    expect(arg.create.rowCount).toBe(1);
  });

  it('skips applications without a menu photo', async () => {
    const { prisma, upsert } = prismaWith({
      salonOnboardingMedia: { findMany: jest.fn().mockResolvedValue([]) },
    });
    await new MenuTrainingService(prisma as never).snapshot('a', 'APPROVED');
    expect(upsert).not.toHaveBeenCalled();
  });

  it('never throws into onboarding', async () => {
    const { prisma } = prismaWith({
      menuTrainingExample: { upsert: jest.fn().mockRejectedValue(new Error('db down')) },
    });
    await expect(new MenuTrainingService(prisma as never).snapshot('a', 'APPROVED')).resolves.toBeUndefined();
  });
});
