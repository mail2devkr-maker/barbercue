import type { RotationTarget } from './rotate';

/**
 * Every column that holds a value sealed with TOTP_ENCRYPTION_KEY (CryptoService format). Adding a feature that
 * encrypts data with that key MUST add its columns here, or a key rotation would silently orphan them.
 *
 * Release candidate (26 requirements): administrator authenticator secrets only. The HR permanent-ID register
 * (separate release, PR #288) adds its contact ciphertexts and recomputes its keyed blind indexes via its own
 * target in that branch.
 */
export const TOTP_SECRETS_TARGET: RotationTarget = {
  name: 'users.totpSecret',
  table: 'users',
  idColumn: 'id',
  columns: ['totpSecret'],
};

/** Digital tips: the UPI ID a staff member's tips go to (every version, also old ones). */
export const TIP_DESTINATIONS_TARGET: RotationTarget = {
  name: 'tip_destinations.vpaEncrypted',
  table: 'tip_destinations',
  idColumn: 'id',
  columns: ['vpaEncrypted'],
};

/** FastQue AI Concierge: WhatsApp access tokens and registration PINs, and guests' queue keys. */
export const CONCIERGE_WA_TARGET: RotationTarget = {
  name: 'cg_wa_accounts.tokens',
  table: 'cg_wa_accounts',
  idColumn: 'id',
  columns: ['tokenCipher', 'pinCipher'],
};
export const CONCIERGE_QUEUE_TARGET: RotationTarget = {
  name: 'cg_bookings.queueToken',
  table: 'cg_bookings',
  idColumn: 'id',
  columns: ['queueToken'],
};

export const ROTATION_TARGETS: RotationTarget[] = [
  TOTP_SECRETS_TARGET,
  TIP_DESTINATIONS_TARGET,
  CONCIERGE_WA_TARGET,
  CONCIERGE_QUEUE_TARGET,
];
