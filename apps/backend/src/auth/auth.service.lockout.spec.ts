import { Language, Role, UserStatus, AuthErrorCode } from '@barbercue/shared';
import { AuthService } from './auth.service';
import { AppException } from '../common/exceptions/app.exception';

describe('AuthService per-account password lockout', () => {
  function makeService(opts: { passwordOk: boolean; locked?: boolean; totpOk?: boolean }) {
    const user = {
      id: 'u1',
      phone: null,
      email: 'owner@shop.test',
      passwordHash: 'hash',
      preferredLanguage: Language.EN,
      status: UserStatus.ACTIVE,
      twoFactorEnabled: true,
      totpSecret: 'enc',
      roles: [{ role: Role.SALON_OWNER, salonId: 's1' }],
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user) },
    };
    const passwordService = { compare: jest.fn().mockResolvedValue(opts.passwordOk) };
    const tokenService = {
      scopeRolesToAudience: jest.fn((roles: Role[]) => roles),
      issueTokenPair: jest.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', expiresIn: 900 }),
    };
    const throttle = {
      assertNotLocked: jest.fn(async () => {
        if (opts.locked) {
          throw new AppException(AuthErrorCode.ACCOUNT_TEMPORARILY_LOCKED, 'locked', 429);
        }
      }),
      recordFailure: jest.fn().mockResolvedValue(undefined),
      clear: jest.fn().mockResolvedValue(undefined),
    };
    const totp = { verifyToken: jest.fn().mockResolvedValue(opts.totpOk ?? true) };
    const crypto = { decrypt: jest.fn().mockReturnValue('secret') };
    const service = new AuthService(
      prisma as never,
      passwordService as never,
      tokenService as never,
      {} as never,
      totp as never,
      crypto as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      throttle as never,
    );
    return { service, throttle, passwordService, tokenService, user };
  }

  it('wrong password records one failure and still says INVALID_CREDENTIALS', async () => {
    const { service, throttle } = makeService({ passwordOk: false });
    await expect(service.staffLogin('Owner@Shop.test', 'bad')).rejects.toMatchObject({
      code: AuthErrorCode.INVALID_CREDENTIALS,
    });
    expect(throttle.recordFailure).toHaveBeenCalledWith({ kind: 'email', value: 'Owner@Shop.test' });
    expect(throttle.clear).not.toHaveBeenCalled();
  });

  it('a locked account is refused before any password check and no failure is added', async () => {
    const { service, throttle, passwordService, tokenService } = makeService({
      passwordOk: true,
      locked: true,
    });
    await expect(service.staffLogin('owner@shop.test', 'right')).rejects.toMatchObject({
      code: AuthErrorCode.ACCOUNT_TEMPORARILY_LOCKED,
    });
    expect(passwordService.compare).not.toHaveBeenCalled();
    expect(tokenService.issueTokenPair).not.toHaveBeenCalled();
    expect(throttle.recordFailure).not.toHaveBeenCalled();
  });

  it('a successful login clears earlier failures', async () => {
    const { service, throttle } = makeService({ passwordOk: true });
    await service.staffLogin('owner@shop.test', 'right');
    expect(throttle.clear).toHaveBeenCalledWith({ kind: 'email', value: 'owner@shop.test' });
    expect(throttle.recordFailure).not.toHaveBeenCalled();
  });

  it('admin login: a wrong authenticator code also counts as a failure', async () => {
    const { service, throttle, user } = makeService({ passwordOk: true, totpOk: false });
    user.roles = [{ role: Role.PLATFORM_ADMIN, salonId: null }] as never;
    await expect(service.adminLogin('owner@shop.test', 'right', '000000')).rejects.toMatchObject({
      code: AuthErrorCode.TOTP_INVALID,
    });
    expect(throttle.recordFailure).toHaveBeenCalledTimes(1);
  });

  it('admin login: the "code required" first step does not count', async () => {
    const { service, throttle, user } = makeService({ passwordOk: true });
    user.roles = [{ role: Role.PLATFORM_ADMIN, salonId: null }] as never;
    await expect(service.adminLogin('owner@shop.test', 'right', undefined)).rejects.toMatchObject({
      code: AuthErrorCode.TOTP_REQUIRED,
    });
    expect(throttle.recordFailure).not.toHaveBeenCalled();
  });

  it('employee login is keyed by employee code', async () => {
    const { service, throttle } = makeService({ passwordOk: false });
    (service as unknown as { prisma: Record<string, unknown> }).prisma.employeeProfile = {
      findUnique: jest.fn().mockResolvedValue(null),
    };
    await expect(service.employeeLogin('fq-fe-1', 'bad')).rejects.toBeInstanceOf(AppException);
    expect(throttle.assertNotLocked).toHaveBeenCalledWith({ kind: 'employee', value: 'fq-fe-1' });
    expect(throttle.recordFailure).toHaveBeenCalledWith({ kind: 'employee', value: 'fq-fe-1' });
  });
});
