import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { AuthErrorCode } from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../../common/exceptions/app.exception';

// Per-account password-login lockout. The per-IP AUTH_THROTTLE (5/min) stops one machine; this
// stops a slow or distributed guess against ONE account: 10 wrong passwords for the same email or
// employee code inside 15 minutes lock that identifier for 15 minutes. Password reset clears it,
// so a real owner is never stuck longer than one reset email.
export const LOGIN_MAX_FAILURES = 10;
export const LOGIN_FAILURE_WINDOW_MINUTES = 15;
export const LOGIN_LOCK_MINUTES = 15;

export type LoginKey =
  | { kind: 'email'; value: string }
  | { kind: 'employee'; value: string };

export function loginKeyHash(key: LoginKey): string {
  const normalised =
    key.kind === 'email'
      ? key.value.trim().toLowerCase()
      : key.value.trim().toUpperCase();
  return createHash('sha256').update(`${key.kind}:${normalised}`).digest('hex');
}

@Injectable()
export class LoginThrottleService {
  constructor(private readonly prisma: PrismaService) {}

  /** Throws ACCOUNT_TEMPORARILY_LOCKED (429) while the identifier is locked. No password check runs. */
  async assertNotLocked(key: LoginKey): Promise<void> {
    const row = await this.prisma.loginFailure.findUnique({
      where: { keyHash: loginKeyHash(key) },
      select: { lockedUntil: true },
    });
    const now = Date.now();
    if (row?.lockedUntil && row.lockedUntil.getTime() > now) {
      const minutes = Math.max(
        1,
        Math.ceil((row.lockedUntil.getTime() - now) / 60_000),
      );
      throw new AppException(
        AuthErrorCode.ACCOUNT_TEMPORARILY_LOCKED,
        `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or reset your password.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * Counts one failed attempt atomically (single upsert statement, safe across replicas). The
   * attempt that reaches LOGIN_MAX_FAILURES sets the lock and restarts the counter, so after the
   * lock expires the identifier gets a fresh window rather than locking again on the next miss.
   */
  async recordFailure(key: LoginKey): Promise<void> {
    const keyHash = loginKeyHash(key);
    const window = `${LOGIN_FAILURE_WINDOW_MINUTES} minutes`;
    const lock = `${LOGIN_LOCK_MINUTES} minutes`;
    await this.prisma.$executeRaw`
      INSERT INTO "login_failures" ("key_hash", "failures", "window_started_at", "locked_until", "updated_at")
      VALUES (${keyHash}, 1, now(), NULL, now())
      ON CONFLICT ("key_hash") DO UPDATE SET
        "failures" = CASE
          WHEN "login_failures"."window_started_at" < now() - ${window}::interval THEN 1
          WHEN "login_failures"."failures" + 1 >= ${LOGIN_MAX_FAILURES} THEN 0
          ELSE "login_failures"."failures" + 1 END,
        "window_started_at" = CASE
          WHEN "login_failures"."window_started_at" < now() - ${window}::interval
            OR "login_failures"."failures" + 1 >= ${LOGIN_MAX_FAILURES} THEN now()
          ELSE "login_failures"."window_started_at" END,
        "locked_until" = CASE
          WHEN "login_failures"."window_started_at" >= now() - ${window}::interval
            AND "login_failures"."failures" + 1 >= ${LOGIN_MAX_FAILURES} THEN now() + ${lock}::interval
          ELSE "login_failures"."locked_until" END,
        "updated_at" = now()`;
    // Failures are rare; pruning here keeps the table tiny without a scheduler.
    await this.prisma.loginFailure.deleteMany({
      where: { updatedAt: { lt: new Date(Date.now() - 24 * 60 * 60_000) } },
    });
  }

  /** Successful login or password reset: forget past failures and any lock. */
  async clear(key: LoginKey): Promise<void> {
    await this.prisma.loginFailure.deleteMany({
      where: { keyHash: loginKeyHash(key) },
    });
  }
}
