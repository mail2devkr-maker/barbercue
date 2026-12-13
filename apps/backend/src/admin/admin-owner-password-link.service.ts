import { createHash, randomBytes } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Role, UserStatus } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/exceptions/app.exception';
import { CryptoService } from '../auth/services/crypto.service';
import { TotpService } from '../auth/services/totp.service';
import { buildPasswordLink, passwordWebBaseUrl } from '../auth/services/password-link';

/** How long an admin-issued owner reset link stays valid (owner must open it from WhatsApp). */
export const OWNER_RESET_LINK_TTL_MINUTES = 60;

const PRIVILEGED_ROLES = new Set<string>([
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
  Role.HR_ADMIN,
  Role.SALES_ADMIN,
  Role.PLATFORM_VIEWER,
]);

export interface OwnerPasswordLinkResult {
  url: string;
  expiresAt: string;
  ownerPhone: string | null;
  /** The login the owner signs in with after choosing the new password. */
  ownerEmail: string | null;
  /** wa.me deep link with the message prefilled; null when the owner has no phone on file. */
  whatsappUrl: string | null;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Issue DropBox #7 (owner-approved design, 3 Dec 2026). Many onboarded owners have a placeholder
 * email, so "Forgot password" cannot reach them. A platform admin can issue a single-use, expiring
 * reset LINK for the shop owner and hand it over on WhatsApp. The admin never sets or sees the
 * password: the owner chooses it on the normal /reset-password page, which also signs out every
 * existing session of that owner. Requires a fresh authenticator code, refuses privileged accounts,
 * voids earlier unused links and writes an audit entry (never the token itself).
 */
@Injectable()
export class AdminOwnerPasswordLinkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly totp: TotpService,
    private readonly crypto: CryptoService,
  ) {}

  async issue(adminUserId: string, salonId: string, totpCode: string): Promise<OwnerPasswordLinkResult> {
    await this.assertFreshPlatformAdminTotp(adminUserId, totpCode);

    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: {
        id: true,
        name: true,
        owner: { select: { id: true, phone: true, email: true, status: true, roles: { select: { role: true, salonId: true } } } },
      },
    });
    if (!salon) {
      throw new AppException('SHOP_NOT_FOUND', 'Shop not found.', HttpStatus.NOT_FOUND);
    }
    const owner = salon.owner;
    if (owner.status !== UserStatus.ACTIVE) {
      throw new AppException('OWNER_NOT_ACTIVE', 'This owner account is not active.', HttpStatus.CONFLICT);
    }
    if (owner.roles.some((r) => r.salonId === null && PRIVILEGED_ROLES.has(r.role))) {
      throw new AppException(
        'OWNER_IS_PRIVILEGED',
        'This owner is also a FastQue team account. Reset it from their own secure sign-in instead.',
        HttpStatus.FORBIDDEN,
      );
    }

    const rawToken = randomBytes(32).toString('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + OWNER_RESET_LINK_TTL_MINUTES * 60_000);
    await this.prisma.$transaction(async (tx) => {
      // Only the newest link works: void any earlier unused reset link for this owner.
      await tx.passwordResetToken.updateMany({
        where: { userId: owner.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      await tx.passwordResetToken.create({
        data: { userId: owner.id, tokenHash: sha256(rawToken), expiresAt },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: adminUserId,
          action: 'OWNER_PASSWORD_LINK_ISSUED',
          entityType: 'Salon',
          entityId: salon.id,
          metadata: { ownerUserId: owner.id, expiresAt: expiresAt.toISOString() },
        },
      });
    });

    const url = buildPasswordLink(passwordWebBaseUrl(), rawToken, 'owner');
    const digits = owner.phone?.replace(/\D/g, '') ?? '';
    const message =
      `FastQue: reset your password for ${salon.name}. Open this link within ${OWNER_RESET_LINK_TTL_MINUTES} minutes ` +
      `and choose a new password (do not share it with anyone): ${url}` +
      (owner.email ? ` Then sign in as a shop owner with: ${owner.email}` : '');
    return {
      url,
      expiresAt: expiresAt.toISOString(),
      ownerPhone: owner.phone,
      ownerEmail: owner.email,
      whatsappUrl: digits.length >= 10 ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null,
    };
  }

  private async assertFreshPlatformAdminTotp(adminUserId: string, totpCode: string): Promise<void> {
    const admin = await this.prisma.user.findUnique({ where: { id: adminUserId }, include: { roles: true } });
    // Owner decision (4 Dec 2026): co-founders may send owner reset links too.
    const isAllowed =
      !!admin &&
      admin.status === UserStatus.ACTIVE &&
      admin.roles.some((r) => (r.role === Role.PLATFORM_ADMIN || r.role === Role.CO_FOUNDER) && r.salonId === null);
    if (!admin || !isAllowed) {
      throw new AppException('PLATFORM_ADMIN_REQUIRED', 'A platform administrator or co-founder is required.', HttpStatus.FORBIDDEN);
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
