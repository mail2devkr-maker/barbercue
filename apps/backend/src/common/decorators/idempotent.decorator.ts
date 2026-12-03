import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENT_KEY = 'idempotent';

export interface IdempotentOptions {
  /**
   * When true the Idempotency-Key header is honoured if present but not required. Used to add
   * replay protection to routes that older app versions call without a key (they keep working).
   */
  optional?: boolean;
}

/**
 * Marks an endpoint for IdempotencyInterceptor: a retried request with the same Idempotency-Key
 * replays the first response instead of running twice. Required by default.
 */
export const Idempotent = (options: IdempotentOptions = {}) =>
  SetMetadata(IDEMPOTENT_KEY, { optional: options.optional === true });
