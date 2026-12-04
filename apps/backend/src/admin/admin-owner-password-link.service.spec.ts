import { createHash } from 'crypto';
import { Role, UserStatus } from '@barbercue/shared';
import { AdminOwnerPasswordLinkService } from './admin-owner-password-link.service';

// Issue DropBox #7: admin-issued, single-use owner reset link.
describe('AdminOwnerPasswordLinkService', () => {
  const OLD_ENV = process.env;
  beforeEach(() => {
    process.env = { ...OLD_ENV, WEB_BASE_URL: 'https://fastque.com', NODE_ENV: 'test' };
  });
  afterAll(() => {
    process.env = OLD_ENV;
  });

  function setup(overrides: { admin?: object; owner?: object; totpOk?: boolean } = {}) {
    const admin = {
      id: 'admin-1',
      status: UserStatus.ACTIVE,
      twoFactorEnabled: true,
      totpSecret: 'enc',
      roles: [{ role: Role.PLATFORM_ADMIN, salonId: null }],
      ...overrides.admin,
    };
    const owner = { id: 'owner-1', phone: '+91 98765 43210', email: 'owner.sharp@fastque.local', status: UserStatus.ACTIVE, roles: [{ role: Role.SALON_OWNER, salonId: 's1' }], ...overrides.owner };
    const tx = {
      passwordResetToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn().mockResolvedValue({}) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(admin) },
      salon: { findUnique: jest.fn().mockResolvedValue({ id: 's1', name: 'Sharp Gents', owner }) },
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const totp = { verifyToken: jest.fn().mockResolvedValue(overrides.totpOk ?? true) };
    const crypto = { decrypt: jest.fn().mockReturnValue('secret') };
    const service = new AdminOwnerPasswordLinkService(prisma as never, totp as never, crypto as never);
    return { service, prisma, tx, totp };
  }

  it('issues a single-use owner link, voids older links, audits without the token, and prefills WhatsApp', async () => {
    const { service, tx } = setup();
    const out = await service.issue('admin-1', 's1', '123456');

    expect(out.url).toMatch(/^https:\/\/fastque\.com\/reset-password\?token=[0-9a-f]{64}&audience=owner$/);
    const raw = new URL(out.url).searchParams.get('token')!;
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'owner-1', usedAt: null }) }),
    );
    const created = tx.passwordResetToken.create.mock.calls[0][0].data;
    expect(created.userId).toBe('owner-1');
    expect(created.tokenHash).toBe(createHash('sha256').update(raw).digest('hex'));
    const audit = JSON.stringify(tx.auditLog.create.mock.calls[0][0]);
    expect(audit).toContain('OWNER_PASSWORD_LINK_ISSUED');
    expect(audit).not.toContain(raw);
    expect(out.whatsappUrl).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(decodeURIComponent(out.whatsappUrl!)).toContain(out.url);
    expect(decodeURIComponent(out.whatsappUrl!)).toContain('owner.sharp@fastque.local');
    expect(out.ownerEmail).toBe('owner.sharp@fastque.local');
  });

  it('refuses a wrong authenticator code and issues nothing', async () => {
    const { service, tx } = setup({ totpOk: false });
    await expect(service.issue('admin-1', 's1', '000000')).rejects.toMatchObject({ code: 'TOTP_INVALID' });
    expect(tx.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it('lets a co-founder issue a link (owner decision 4 Dec) but refuses other team roles', async () => {
    const cofounder = setup({ admin: { roles: [{ role: Role.CO_FOUNDER, salonId: null }] } });
    await expect(cofounder.service.issue('cf-1', 's1', '123456')).resolves.toMatchObject({ url: expect.stringContaining('/reset-password?token=') });
    const viewer = setup({ admin: { roles: [{ role: Role.PLATFORM_VIEWER, salonId: null }] } });
    await expect(viewer.service.issue('v-1', 's1', '123456')).rejects.toMatchObject({ code: 'PLATFORM_ADMIN_REQUIRED' });
  });

  it('refuses when the shop owner is also a FastQue team account', async () => {
    const { service, tx } = setup({ owner: { roles: [{ role: Role.PLATFORM_ADMIN, salonId: null }] } });
    await expect(service.issue('admin-1', 's1', '123456')).rejects.toMatchObject({ code: 'OWNER_IS_PRIVILEGED' });
    expect(tx.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it('returns no WhatsApp link when the owner has no phone', async () => {
    const { service } = setup({ owner: { phone: null } });
    const out = await service.issue('admin-1', 's1', '123456');
    expect(out.whatsappUrl).toBeNull();
    expect(out.url).toContain('/reset-password?token=');
  });
});
