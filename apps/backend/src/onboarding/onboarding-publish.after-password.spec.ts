import { OnboardingPublishService } from './onboarding-publish.service';

function setup(app: Record<string, unknown> | null, roles = [{ role: 'PLATFORM_ADMIN' }]) {
  const prisma = {
    salonOnboardingApplication: { findUnique: jest.fn(async () => app) },
    userRole: { findMany: jest.fn(async () => roles) },
  };
  const service = new OnboardingPublishService(
    prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never,
  );
  const publish = jest.spyOn(service, 'publish').mockResolvedValue({} as never);
  return { service, publish };
}

const approved = { approvedById: 'admin-1', publishAuthorizedAt: null, salon: { status: 'PENDING' } };

describe('publish after the owner sets the password', () => {
  it('publishes an approved, pending salon in the name of its approver', async () => {
    const s = setup(approved);
    expect(await s.service.publishAfterOwnerPassword('a1')).toBe(true);
    expect(s.publish).toHaveBeenCalledWith({ id: 'admin-1', roles: ['PLATFORM_ADMIN'] }, 'a1');
  });

  it.each([
    ['suspended salon', { ...approved, salon: { status: 'SUSPENDED' } }, undefined],
    ['already active salon', { ...approved, salon: { status: 'ACTIVE' } }, undefined],
    ['never approved', { ...approved, approvedById: null }, undefined],
    ['already authorized once', { ...approved, publishAuthorizedAt: new Date() }, undefined],
    ['approver lost the role', approved, [] as { role: string }[]],
  ])('leaves a %s alone', async (_name, app, roles) => {
    const s = setup(app, roles);
    expect(await s.service.publishAfterOwnerPassword('a1')).toBe(false);
    expect(s.publish).not.toHaveBeenCalled();
  });

  it('never fails the password step when publishing is refused', async () => {
    const s = setup(approved);
    s.publish.mockRejectedValue(new Error('not ready'));
    expect(await s.service.publishAfterOwnerPassword('a1')).toBe(false);
  });
});
