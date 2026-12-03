import { Role, SalonStatus, UserStatus } from '@barbercue/shared';
import { AdminShopDeletionService } from './admin-shop-deletion.service';

// Shop deletion workflow: request -> platform-admin confirm (fresh TOTP) / cancel -> 30-day restore.
describe('AdminShopDeletionService', () => {
  function setup(opts: { salon?: Record<string, unknown>; totpOk?: boolean; adminRoles?: Array<{ role: string; salonId: null }> } = {}) {
    const salon = { id: 's1', status: SalonStatus.PENDING, deletionRequestedAt: null as Date | null, deletedAt: null as Date | null, statusBeforeDeletion: null, ...opts.salon };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tx: any = {
      salon: {
        findUnique: jest.fn(async () => salon),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      auditLog: { create: jest.fn(async () => ({})) },
    };
    const prisma = {
      ...tx,
      user: {
        findUnique: jest.fn(async () => ({
          id: 'admin',
          status: UserStatus.ACTIVE,
          twoFactorEnabled: true,
          totpSecret: 'enc',
          roles: opts.adminRoles ?? [{ role: Role.PLATFORM_ADMIN, salonId: null }],
        })),
        findMany: jest.fn(async () => []),
      },
      $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    };
    const totp = { verifyToken: jest.fn(async () => opts.totpOk ?? true) };
    const crypto = { decrypt: jest.fn(() => 'secret') };
    return { service: new AdminShopDeletionService(prisma as never, totp as never, crypto as never), tx, salon };
  }

  it('requests deletion with a reason and audits it (nothing removed)', async () => {
    const { service, tx } = setup();
    await service.request('cofounder', 's1', 'Duplicate shop created by onboarding');
    expect(tx.salon.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', deletionRequestedAt: null },
      data: expect.objectContaining({ deletionRequestedById: 'cofounder', deletionReason: 'Duplicate shop created by onboarding' }),
    });
    expect(tx.auditLog.create.mock.calls[0][0].data.action).toBe('SHOP_DELETION_REQUESTED');
  });

  it('confirm needs a fresh authenticator code, suspends the shop and remembers its status', async () => {
    const { service, tx } = setup({ salon: { deletionRequestedAt: new Date() } });
    await service.confirm('admin', 's1', '123456');
    const call = tx.salon.updateMany.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(call.data).toEqual(expect.objectContaining({ status: SalonStatus.SUSPENDED, statusBeforeDeletion: SalonStatus.PENDING, deletedById: 'admin' }));
  });

  it('refuses confirm with a wrong code or by a co-founder', async () => {
    await expect(setup({ salon: { deletionRequestedAt: new Date() }, totpOk: false }).service.confirm('admin', 's1', '000000')).rejects.toMatchObject({ code: 'TOTP_INVALID' });
    await expect(
      setup({ salon: { deletionRequestedAt: new Date() }, adminRoles: [{ role: Role.CO_FOUNDER, salonId: null }] }).service.confirm('cf', 's1', '123456'),
    ).rejects.toMatchObject({ code: 'PLATFORM_ADMIN_REQUIRED' });
  });

  it('restores the previous status within 30 days and refuses after', async () => {
    const recent = setup({ salon: { deletionRequestedAt: new Date(), deletedAt: new Date(Date.now() - 5 * 86_400_000), statusBeforeDeletion: SalonStatus.ACTIVE } });
    await recent.service.restore('admin', 's1', '123456');
    const data = (recent.tx.salon.updateMany.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).toEqual(expect.objectContaining({ status: SalonStatus.ACTIVE, deletedAt: null, deletionRequestedAt: null }));

    const old = setup({ salon: { deletionRequestedAt: new Date(), deletedAt: new Date(Date.now() - 31 * 86_400_000), statusBeforeDeletion: SalonStatus.ACTIVE } });
    await expect(old.service.restore('admin', 's1', '123456')).rejects.toMatchObject({ code: 'SHOP_RESTORE_WINDOW_OVER' });
  });

  it('cancel clears only a pending (unconfirmed) request', async () => {
    const { service, tx } = setup();
    await service.cancel('admin', 's1');
    expect(tx.salon.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', deletionRequestedAt: { not: null }, deletedAt: null },
      data: { deletionRequestedAt: null, deletionRequestedById: null, deletionReason: null },
    });
  });
});
