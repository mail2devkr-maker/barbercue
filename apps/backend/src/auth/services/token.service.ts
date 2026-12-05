import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import {
  AuthErrorCode,
  AuthSession,
  AuthTokens,
  Role,
  SessionAudience,
} from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../../common/exceptions/app.exception';

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes, per ARCHITECTURE.md §4
const REFRESH_TOKEN_TTL_DAYS = 30;
// A rotated token presented again within this window is treated as a benign client race (two tabs
// refreshing at once, a mobile retry after a dropped response) and is only rejected. Presented
// again AFTER it, the token was copied: the whole device family is revoked.
export const REFRESH_REUSE_GRACE_MS = 30_000;
const GLOBAL_ADMIN_ROLES = new Set<Role>([
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
  Role.HR_ADMIN,
  Role.SALES_ADMIN,
  Role.PLATFORM_VIEWER,
]);

export interface JwtPayload {
  sub: string;
  roles: Role[];
  audience: SessionAudience;
}

// Auth security fix (session-audience scoping) — the ONLY place that decides which roles a given
// audience's session may ever carry. A User row can legitimately hold multiple roles (the same
// real person can be a CUSTOMER and a PLATFORM_ADMIN), but a session's audience — which login
// surface actually authenticated it — caps what that specific session is allowed to assert,
// regardless of what else the User row holds. CUSTOMER sessions can never carry PLATFORM_ADMIN or
// staff roles; STAFF sessions (owner/staff password or Google) can never carry PLATFORM_ADMIN;
// only an ADMIN session (TOTP-verified internal-admin login) can ever carry an internal role.
const ROLES_ALLOWED_FOR_AUDIENCE: Readonly<
  Record<SessionAudience, ReadonlySet<Role>>
> = {
  [SessionAudience.CUSTOMER]: new Set([Role.CUSTOMER]),
  [SessionAudience.STAFF]: new Set([Role.SALON_STAFF, Role.SALON_OWNER]),
  [SessionAudience.EMPLOYEE]: new Set([Role.FIELD_EXECUTIVE]),
  [SessionAudience.ADMIN]: new Set([
    Role.PLATFORM_ADMIN,
    Role.CO_FOUNDER,
    Role.HR_ADMIN,
    Role.SALES_ADMIN,
    Role.PLATFORM_VIEWER,
    Role.WORK_REVIEWER,
  ]),
};

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Access tokens are short-lived JWTs (stateless, verified by signature). Refresh tokens are
 * opaque, high-entropy random strings — NOT JWTs — stored only as a SHA-256 hash (RefreshToken
 * .tokenHash), the same reasoning DATABASE.md gives for OtpRequest/PasswordResetToken: a DB read
 * alone can never yield a usable token. SHA-256 (not bcrypt) is deliberate here — the token
 * itself is 256 bits of random entropy, not a low-entropy human password, so a fast, non-salted
 * hash is the correct tool (bcrypt's slowness defends against guessing a *low*-entropy secret,
 * which doesn't apply here and would just waste CPU on every refresh).
 */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * The single choke point every login/refresh path must go through to turn a raw DB roles list
   * into what a session of a given audience may actually assert. Filters by role TYPE only — the
   * extra global-role invariants (internal admin and FIELD_EXECUTIVE must also have salonId: null)
   * are re-checked separately wherever the raw UserRole rows (not just role types) are available,
   * since a plain Role[] has already discarded salonId by the time it would reach this function.
   */
  scopeRolesToAudience(roles: Role[], audience: SessionAudience): Role[] {
    const allowed = ROLES_ALLOWED_FOR_AUDIENCE[audience];
    return roles.filter((role) => allowed.has(role));
  }

  signAccessToken(
    userId: string,
    roles: Role[],
    audience: SessionAudience,
  ): string {
    // Defense in depth: re-scope here too, even though every caller is expected to already pass a
    // scoped list — a token can never be signed with a role outside its own audience's allowance,
    // no matter what a future call site gets wrong.
    const payload: JwtPayload = {
      sub: userId,
      roles: this.scopeRolesToAudience(roles, audience),
      audience,
    };
    return this.jwt.sign(payload, { expiresIn: ACCESS_TOKEN_TTL_SECONDS });
  }

  async issueTokenPair(
    userId: string,
    roles: Role[],
    audience: SessionAudience,
    deviceInfo?: string,
    familyId?: string,
  ): Promise<AuthTokens> {
    const rawRefreshToken = randomBytes(64).toString('hex');
    const expiresAt = new Date(
      Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60_000,
    );

    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashToken(rawRefreshToken),
        audience,
        deviceInfo: deviceInfo ?? null,
        expiresAt,
        // Only rotation passes a family; a login starts a new one (NULL = this row is the root).
        ...(familyId ? { familyId } : {}),
      },
    });

    return {
      accessToken: this.signAccessToken(userId, roles, audience),
      refreshToken: rawRefreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  /**
   * Rotates a refresh token: the presented token is revoked and a new pair is issued, so a
   * stolen-and-reused refresh token is detectable (the legitimate holder's next refresh attempt
   * with the now-revoked token fails, a signal a real implementation would alert on).
   *
   * The revoke is a single atomic conditional `updateMany` (claim-then-read), not a `findFirst`
   * followed by a separate `update` — two concurrent calls presenting the same still-valid token
   * would otherwise both pass a `findFirst`-based liveness check before either write lands, and
   * both would go on to mint a new token pair from one old token (a real, reproduced race: e.g.
   * an app-level silent-refresh effect firing at the same moment as an explicit
   * `refreshSession()` call). `updateMany`'s `where` re-checks `revokedAt`/`expiresAt` as part of
   * the same statement Postgres executes atomically, so at most one concurrent caller's `count`
   * comes back 1 for a given token — every other caller (concurrent or a genuine replay) reaches
   * `count === 0` and is rejected, never issued a second pair.
   */
  async rotateRefreshToken(
    rawRefreshToken: string,
    deviceInfo?: string,
  ): Promise<AuthTokens> {
    const tokenHash = hashToken(rawRefreshToken);
    const now = new Date();

    const claim = await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now, rotatedAt: now },
    });

    if (claim.count === 0) {
      // The atomic claim above didn't say *why* — re-read (by the same indexed tokenHash) only
      // to pick the right error message for the caller. This read is not part of the atomicity
      // guarantee; the updateMany above is what actually prevents double-issuance.
      const existing = await this.prisma.refreshToken.findFirst({
        where: { tokenHash },
      });
      if (!existing) {
        throw new AppException(
          AuthErrorCode.REFRESH_TOKEN_INVALID,
          'Invalid refresh token.',
          HttpStatus.UNAUTHORIZED,
        );
      }
      if (existing.expiresAt.getTime() < now.getTime()) {
        throw new AppException(
          AuthErrorCode.REFRESH_TOKEN_EXPIRED,
          'Session expired. Please log in again.',
          HttpStatus.UNAUTHORIZED,
        );
      }
      // Not missing, not expired, and updateMany still matched nothing -> already revoked,
      // whether by a legitimate rotation, an explicit logout, or a concurrent winner above.
      // Reuse detection: a token that was consumed by ROTATION (not logout) coming back after the
      // grace window means two parties hold it. Revoke every live token of that device family so
      // whichever side is the thief loses the session; the real user simply signs in again.
      if (
        existing.rotatedAt &&
        now.getTime() - existing.rotatedAt.getTime() > REFRESH_REUSE_GRACE_MS
      ) {
        const familyId = existing.familyId ?? existing.id;
        const revoked = await this.prisma.refreshToken.updateMany({
          where: {
            OR: [{ id: familyId }, { familyId }],
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
        this.logger.warn(
          `Refresh token reuse detected; revoked ${revoked.count} live token(s) in family ${familyId.slice(0, 8)} for user ${existing.userId.slice(0, 8)}`,
        );
        throw new AppException(
          AuthErrorCode.REFRESH_TOKEN_INVALID,
          'This session was ended for your security. Please log in again.',
          HttpStatus.UNAUTHORIZED,
        );
      }
      throw new AppException(
        AuthErrorCode.REFRESH_TOKEN_INVALID,
        'This refresh token has already been used.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // We hold the only successful claim on this token — safe to read the row it belongs to.
    const claimed = await this.prisma.refreshToken.findFirst({
      where: { tokenHash },
      include: { user: { include: { roles: true } } },
    });
    if (!claimed) {
      // Unreachable in practice (we just revoked this exact row and rows are never deleted),
      // but keeps the method total rather than asserting non-null past the Prisma call.
      throw new AppException(
        AuthErrorCode.REFRESH_TOKEN_INVALID,
        'Invalid refresh token.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Roles are re-fetched from the DB, never trusted from the old token's era — a role change
    // (e.g. staff offboarded) takes effect on the very next refresh, not just on next login. But
    // the audience is READ from the persisted token, never re-derived from the current role set —
    // that is the whole point of the security fix this method exists to enforce (see this class's
    // own ROLES_ALLOWED_FOR_AUDIENCE doc comment): a CUSTOMER session refreshing for a user who
    // also holds PLATFORM_ADMIN must keep getting a CUSTOMER-scoped token, forever, never upgrade.
    const audience = claimed.audience;
    let scopedRoles = this.scopeRolesToAudience(
      claimed.user.roles.map((r) => r.role),
      audience,
    );

    // ADMIN is additionally re-verified against the raw UserRole rows (which still carry salonId,
    // unlike the flattened Role[] above) — an internal admin role must still be GLOBAL at refresh
    // time, not merely present. Malformed salon-scoped admin rows never grant admin authority.
    if (audience === SessionAudience.ADMIN) {
      // Rebuild from raw UserRole rows so a malformed salon-scoped row can never survive refresh.
      scopedRoles = claimed.user.roles
        .filter((r) => r.salonId === null && GLOBAL_ADMIN_ROLES.has(r.role))
        .map((r) => r.role);
    }
    if (audience === SessionAudience.EMPLOYEE) {
      const hasGlobalFieldExecutive = claimed.user.roles.some(
        (r) => r.role === Role.FIELD_EXECUTIVE && r.salonId === null,
      );
      if (!hasGlobalFieldExecutive) scopedRoles = [];
    }

    // A session whose audience no longer maps to ANY currently-held role (the backing role was
    // removed, or — for ADMIN — was demoted to salon-scoped) is dead, not merely weaker. Refreshing
    // it must fail outright rather than silently mint a role-less token that still looks like a
    // live session to the client.
    if (scopedRoles.length === 0) {
      throw new AppException(
        AuthErrorCode.REFRESH_TOKEN_INVALID,
        'This session is no longer valid. Please log in again.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    return this.issueTokenPair(
      claimed.userId,
      scopedRoles,
      audience,
      deviceInfo ?? claimed.deviceInfo ?? undefined,
      claimed.familyId ?? claimed.id,
    );
  }

  async revokeRefreshToken(rawRefreshToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(rawRefreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async listSessions(
    userId: string,
    currentRawRefreshToken?: string,
  ): Promise<AuthSession[]> {
    const currentHash = currentRawRefreshToken
      ? hashToken(currentRawRefreshToken)
      : null;
    const sessions = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    return sessions.map((s) => ({
      id: s.id,
      deviceInfo: s.deviceInfo,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      current: s.tokenHash === currentHash,
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const session = await this.prisma.refreshToken.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) {
      throw new AppException(
        'SESSION_NOT_FOUND',
        'Session not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.prisma.refreshToken.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
  }
}
