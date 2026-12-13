import { HttpStatus } from '@nestjs/common';
import { AuthErrorCode } from '@barbercue/shared';
import { AppException } from '../../common/exceptions/app.exception';
import {
  LOGIN_MAX_FAILURES,
  LoginThrottleService,
  loginKeyHash,
} from './login-throttle.service';

function makePrisma(lockedUntil: Date | null = null) {
  return {
    loginFailure: {
      findUnique: jest.fn().mockResolvedValue(lockedUntil ? { lockedUntil } : null),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
}

describe('LoginThrottleService', () => {
  it('normalises identifiers so case and spaces cannot dodge the lock', () => {
    expect(loginKeyHash({ kind: 'email', value: ' Owner@Shop.COM ' })).toBe(
      loginKeyHash({ kind: 'email', value: 'owner@shop.com' }),
    );
    expect(loginKeyHash({ kind: 'employee', value: 'fq-fe-1' })).toBe(
      loginKeyHash({ kind: 'employee', value: 'FQ-FE-1' }),
    );
    // email and employee namespaces never collide
    expect(loginKeyHash({ kind: 'email', value: 'x' })).not.toBe(
      loginKeyHash({ kind: 'employee', value: 'X' }),
    );
  });

  it('never stores the raw identifier', () => {
    const hash = loginKeyHash({ kind: 'email', value: 'owner@shop.com' });
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain('owner');
  });

  it('allows the attempt when there is no lock or the lock has expired', async () => {
    const svc = new LoginThrottleService(makePrisma() as never);
    await expect(svc.assertNotLocked({ kind: 'email', value: 'a@b.c' })).resolves.toBeUndefined();
    const expired = new LoginThrottleService(
      makePrisma(new Date(Date.now() - 1000)) as never,
    );
    await expect(expired.assertNotLocked({ kind: 'email', value: 'a@b.c' })).resolves.toBeUndefined();
  });

  it('rejects with 429 ACCOUNT_TEMPORARILY_LOCKED while locked', async () => {
    const svc = new LoginThrottleService(
      makePrisma(new Date(Date.now() + 9 * 60_000)) as never,
    );
    const err = await svc
      .assertNotLocked({ kind: 'email', value: 'a@b.c' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).code).toBe(AuthErrorCode.ACCOUNT_TEMPORARILY_LOCKED);
    expect((err as AppException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect((err as AppException).message).toContain('9 minutes');
  });

  it('records a failure with one atomic upsert and prunes stale rows', async () => {
    const prisma = makePrisma();
    const svc = new LoginThrottleService(prisma as never);
    await svc.recordFailure({ kind: 'email', value: 'a@b.c' });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    const sql = (prisma.$executeRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('ON CONFLICT ("key_hash") DO UPDATE');
    expect(prisma.$executeRaw.mock.calls[0]).toContain(LOGIN_MAX_FAILURES);
    expect(prisma.loginFailure.deleteMany).toHaveBeenCalledWith({
      where: { updatedAt: { lt: expect.any(Date) } },
    });
  });

  it('clear removes the row for that identifier only', async () => {
    const prisma = makePrisma();
    const svc = new LoginThrottleService(prisma as never);
    await svc.clear({ kind: 'email', value: 'A@B.C' });
    expect(prisma.loginFailure.deleteMany).toHaveBeenCalledWith({
      where: { keyHash: loginKeyHash({ kind: 'email', value: 'a@b.c' }) },
    });
  });
});
