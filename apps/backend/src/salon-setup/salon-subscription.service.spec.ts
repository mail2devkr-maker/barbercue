import { SalonSubscriptionService } from './salon-subscription.service';
import { isSubscriptionLocked } from '../common/salon-access/subscription-lock';

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY);

function db(trialEndsAt: Date | null, paidNow: boolean) {
  return {
    salon: { findUnique: jest.fn(async () => ({ trialEndsAt })), updateMany: jest.fn(async () => ({ count: 1 })) },
    paySalonPlanPeriod: { findFirst: jest.fn(async () => (paidNow ? { id: 'p1' } : null)) },
  };
}

describe('subscription lock', () => {
  afterEach(() => delete process.env.SUBSCRIPTION_ENFORCEMENT_ENABLED);

  it('never locks while enforcement is off', async () => {
    expect(await isSubscriptionLocked(db(at(-1), false) as never, 's1')).toBe(false);
  });

  it.each([
    ['no trial yet', null, false, false],
    ['inside the trial', at(1), false, false],
    ['trial over, nothing paid', at(-1), false, true],
    ['trial over, pack running', at(-1), true, false],
  ])('%s', async (_name, trialEndsAt, paidNow, locked) => {
    process.env.SUBSCRIPTION_ENFORCEMENT_ENABLED = 'true';
    expect(await isSubscriptionLocked(db(trialEndsAt, paidNow) as never, 's1')).toBe(locked);
  });

  it('starts a 45-day trial only for a live shop that has completed a service and never had a trial', async () => {
    const prisma = db(null, false);
    await new SalonSubscriptionService(prisma as never, {} as never).startDueTrials('s1');
    const [[arg]] = prisma.salon.updateMany.mock.calls as unknown as [[{ where: unknown; data: { trialStartedAt: Date; trialEndsAt: Date } }]];
    expect(arg.where).toEqual({ id: 's1', trialStartedAt: null, status: 'ACTIVE', OR: [{ queueEntries: { some: { status: 'COMPLETED' } } }, { bookings: { some: { status: 'COMPLETED' } } }] });
    expect(arg.data.trialEndsAt.getTime() - arg.data.trialStartedAt.getTime()).toBe(45 * DAY);
  });
});
