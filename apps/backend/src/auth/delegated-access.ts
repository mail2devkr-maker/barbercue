import { SetMetadata } from '@nestjs/common';
import {
  Role,
  SessionAudience,
  type AuthenticatedUser,
} from '@barbercue/shared';

/**
 * Owner decision (10 Dec 2026, confirmed twice): a few platform-admin powers may also be used by
 * named co-founder accounts, without giving them a new role. The account ids live in Railway env
 * vars, so the owner can add or remove a person without a code change. Only a CO_FOUNDER in an
 * ADMIN-audience (TOTP) session can ever match; the role itself is never granted or changed.
 */
export type DelegatedAccessKey = 'crmAnalytics' | 'customerCredits';

export const DELEGATED_ACCESS_KEY = 'delegatedAccess';

export const DELEGATED_ACCESS_ENV: Record<DelegatedAccessKey, string> = {
  crmAnalytics: 'DELEGATED_CRM_ANALYTICS_USER_IDS',
  customerCredits: 'DELEGATED_CUSTOMER_CREDITS_USER_IDS',
};

/** Largest single promotional credit grant (INR) a delegated (non platform-admin) user may make. */
export const DELEGATED_CREDIT_GRANT_MAX_INR = 500;

/** Lets the listed co-founders through RolesGuard on this route, in addition to its @Roles. */
export const AllowDelegated = (key: DelegatedAccessKey) =>
  SetMetadata(DELEGATED_ACCESS_KEY, key);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function delegatedUserIds(
  key: DelegatedAccessKey,
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  return new Set(
    (env[DELEGATED_ACCESS_ENV[key]] ?? '')
      .split(',')
      .map((id) => id.trim().toLowerCase())
      .filter((id) => UUID.test(id)),
  );
}

export function hasDelegatedAccess(
  user: Pick<AuthenticatedUser, 'id' | 'roles' | 'audience'> | undefined,
  key: DelegatedAccessKey,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!user) return false;
  if (!user.roles.includes(Role.CO_FOUNDER)) return false;
  if (user.audience !== SessionAudience.ADMIN) return false;
  return delegatedUserIds(key, env).has(user.id.toLowerCase());
}

/** The delegated powers this user holds (for the web menu). */
export function delegatedAccessFor(
  user: Pick<AuthenticatedUser, 'id' | 'roles' | 'audience'>,
  env: NodeJS.ProcessEnv = process.env,
): DelegatedAccessKey[] {
  return (Object.keys(DELEGATED_ACCESS_ENV) as DelegatedAccessKey[]).filter((k) =>
    hasDelegatedAccess(user, k, env),
  );
}
