import { HttpStatus, Injectable } from '@nestjs/common';
import { Role, SalonStatus, UserStatus } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/exceptions/app.exception';
import { CryptoService } from '../auth/services/crypto.service';
import { TotpService } from '../auth/services/totp.service';

/** A confirmed deletion stays restorable for this long. */
export const SHOP_RESTORE_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ShopDeletionState = 'REQUESTED' | 'DELETED' | 'EXPIRED';

export interface ShopDeletionDto {
  id: string;
  publicId: string;
  name: string;
  state: ShopDeletionState;
  statusBeforeDeletion: string | null;
  reason: string | null;
  requestedAt: string;
  requestedBy: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  /** Last moment a confirmed deletion can be restored. */
  restoreUntil: string | null;
  ownerEmail: string | null;
}

/**
 * Shop deletion workflow (owner decision, 3 Dec 2026). Nothing is ever physically deleted here:
 * 1. A co-founder or platform admin REQUESTS deletion: the shop leaves the admin dashboard list
 *    and waits in the platform admin's deletion queue (still live for customers until confirmed).
 * 2. A platform admin CONFIRMS (fresh authenticator code) or CANCELS the request.
 * 3. A confirmed deletion suspends the shop (hidden from customers and bookings) and can be
 *    RESTORED to its previous status for 30 days.
 * Every step writes an audit entry.
 */
@Injectable()
export class AdminShopDeletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly totp: TotpService,
    private readonly crypto: CryptoService,
  ) {}

  async request(actorUserId: string, salonId: string, reason: string): Promise<{ requested: true }> {
    const salon = await this.prisma.salon.findUnique({ where: { id: salonId }, select: { id: true, deletionRequestedAt: true } });
    if (!salon) this.notFound();
    if (salon!.deletionRequestedAt) {
      throw new AppException('SHOP_DELETION_ALREADY_REQUESTED', 'Deletion was already requested for this shop.', HttpStatus.CONFLICT);
    }
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.salon.updateMany({
        where: { id: salonId, deletionRequestedAt: null },
        data: { deletionRequestedAt: new Date(), deletionRequestedById: actorUserId, deletionReason: reason },
      });
      if (claimed.count !== 1) {
        throw new AppException('SHOP_DELETION_ALREADY_REQUESTED', 'Deletion was already requested for this shop.', HttpStatus.CONFLICT);
      }
      await this.audit(tx, actorUserId, 'SHOP_DELETION_REQUESTED', salonId, { reason });
    });
    return { requested: true };
  }

  async list(): Promise<ShopDeletionDto[]> {
    const rows = await this.prisma.salon.findMany({
      where: { deletionRequestedAt: { not: null } },
      orderBy: { deletionRequestedAt: 'desc' },
      select: {
        id: true,
        publicId: true,
        name: true,
        statusBeforeDeletion: true,
        deletionReason: true,
        deletionRequestedAt: true,
        deletionRequestedById: true,
        deletedAt: true,
        deletedById: true,
        owner: { select: { email: true } },
      },
    });
    const actorIds = [...new Set(rows.flatMap((r) => [r.deletionRequestedById, r.deletedById]).filter((v): v is string => !!v))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true, phone: true } })
      : [];
    const who = (id: string | null) => {
      if (!id) return null;
      const u = actors.find((a) => a.id === id);
      return u?.email ?? u?.phone ?? id.slice(0, 8);
    };
    const now = Date.now();
    return rows.map((r) => {
      const restoreUntil = r.deletedAt ? new Date(r.deletedAt.getTime() + SHOP_RESTORE_WINDOW_DAYS * DAY_MS) : null;
      const state: ShopDeletionState = !r.deletedAt ? 'REQUESTED' : restoreUntil!.getTime() > now ? 'DELETED' : 'EXPIRED';
      return {
        id: r.id,
        publicId: r.publicId,
        name: r.name,
        state,
        statusBeforeDeletion: r.statusBeforeDeletion,
        reason: r.deletionReason,
        requestedAt: r.deletionRequestedAt!.toISOString(),
        requestedBy: who(r.deletionRequestedById),
        deletedAt: r.deletedAt?.toISOString() ?? null,
        deletedBy: who(r.deletedById),
        restoreUntil: restoreUntil?.toISOString() ?? null,
        ownerEmail: r.owner.email,
      };
    });
  }

  async confirm(adminUserId: string, salonId: string, totpCode: string): Promise<{ deleted: true }> {
    await this.assertFreshPlatformAdminTotp(adminUserId, totpCode);
    await this.prisma.$transaction(async (tx) => {
      const salon = await tx.salon.findUnique({ where: { id: salonId }, select: { status: true, deletionRequestedAt: true, deletedAt: true } });
      if (!salon) this.notFound();
      if (!salon!.deletionRequestedAt || salon!.deletedAt) {
        throw new AppException('SHOP_DELETION_NOT_PENDING', 'There is no pending deletion request for this shop.', HttpStatus.CONFLICT);
      }
      const claimed = await tx.salon.updateMany({
        where: { id: salonId, deletionRequestedAt: { not: null }, deletedAt: null },
        data: { deletedAt: new Date(), deletedById: adminUserId, statusBeforeDeletion: salon!.status, status: SalonStatus.SUSPENDED },
      });
      if (claimed.count !== 1) {
        throw new AppException('SHOP_DELETION_NOT_PENDING', 'There is no pending deletion request for this shop.', HttpStatus.CONFLICT);
      }
      await this.audit(tx, adminUserId, 'SHOP_DELETION_CONFIRMED', salonId, { statusBeforeDeletion: salon!.status });
    });
    return { deleted: true };
  }

  async cancel(adminUserId: string, salonId: string): Promise<{ cancelled: true }> {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.salon.updateMany({
        where: { id: salonId, deletionRequestedAt: { not: null }, deletedAt: null },
        data: { deletionRequestedAt: null, deletionRequestedById: null, deletionReason: null },
      });
      if (claimed.count !== 1) {
        throw new AppException('SHOP_DELETION_NOT_PENDING', 'There is no pending deletion request for this shop.', HttpStatus.CONFLICT);
      }
      await this.audit(tx, adminUserId, 'SHOP_DELETION_CANCELLED', salonId, {});
    });
    return { cancelled: true };
  }

  async restore(adminUserId: string, salonId: string, totpCode: string): Promise<{ restored: true }> {
    await this.assertFreshPlatformAdminTotp(adminUserId, totpCode);
    await this.prisma.$transaction(async (tx) => {
      const salon = await tx.salon.findUnique({ where: { id: salonId }, select: { deletedAt: true, statusBeforeDeletion: true } });
      if (!salon) this.notFound();
      if (!salon!.deletedAt) {
        throw new AppException('SHOP_NOT_DELETED', 'This shop is not deleted.', HttpStatus.CONFLICT);
      }
      if (Date.now() - salon!.deletedAt.getTime() > SHOP_RESTORE_WINDOW_DAYS * DAY_MS) {
        throw new AppException('SHOP_RESTORE_WINDOW_OVER', `Shops can only be restored within ${SHOP_RESTORE_WINDOW_DAYS} days.`, HttpStatus.CONFLICT);
      }
      const restoredStatus = salon!.statusBeforeDeletion ?? SalonStatus.PENDING;
      const claimed = await tx.salon.updateMany({
        where: { id: salonId, deletedAt: salon!.deletedAt },
        data: {
          status: restoredStatus,
          deletedAt: null,
          deletedById: null,
          statusBeforeDeletion: null,
          deletionRequestedAt: null,
          deletionRequestedById: null,
          deletionReason: null,
        },
      });
      if (claimed.count !== 1) {
        throw new AppException('SHOP_NOT_DELETED', 'This shop is not deleted.', HttpStatus.CONFLICT);
      }
      await this.audit(tx, adminUserId, 'SHOP_DELETION_RESTORED', salonId, { restoredStatus });
    });
    return { restored: true };
  }

  private audit(
    tx: Pick<PrismaService, 'auditLog'>,
    actorUserId: string,
    action: string,
    salonId: string,
    metadata: Record<string, unknown>,
  ) {
    return tx.auditLog.create({ data: { actorUserId, action, entityType: 'Salon', entityId: salonId, metadata: metadata as never } });
  }

  private notFound(): never {
    throw new AppException('SHOP_NOT_FOUND', 'Shop not found.', HttpStatus.NOT_FOUND);
  }

  private async assertFreshPlatformAdminTotp(adminUserId: string, totpCode: string): Promise<void> {
    const admin = await this.prisma.user.findUnique({ where: { id: adminUserId }, include: { roles: true } });
    const isPlatformAdmin =
      !!admin && admin.status === UserStatus.ACTIVE && admin.roles.some((r) => r.role === Role.PLATFORM_ADMIN && r.salonId === null);
    if (!admin || !isPlatformAdmin) {
      throw new AppException('PLATFORM_ADMIN_REQUIRED', 'A platform administrator is required.', HttpStatus.FORBIDDEN);
    }
    if (!admin.twoFactorEnabled || !admin.totpSecret) {
      throw new AppException('TOTP_SETUP_REQUIRED', 'Set up your authenticator app first.', HttpStatus.FORBIDDEN);
    }
    let secret: string;
    try {
      secret = this.crypto.decrypt(admin.totpSecret);
    } catch {
      throw new AppException('TOTP_SETUP_REQUIRED', 'Your authenticator setup must be repaired first.', HttpStatus.FORBIDDEN);
    }
    if (!(await this.totp.verifyToken(secret, totpCode))) {
      throw new AppException('TOTP_INVALID', 'Incorrect authenticator code.', HttpStatus.UNAUTHORIZED);
    }
  }
}
