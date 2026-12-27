import type { Prisma } from '@prisma/client';
import type { AuthenticatedUser, PayIntentKind, PayPayeeType, PayPurpose } from '@barbercue/shared';

export type Tx = Prisma.TransactionClient;

/** What a resolver says is payable right now, computed only from server-side records. */
export interface PayableQuote {
  grossPaise: number;
  description: string;
  payeeType: PayPayeeType;
  payeeId: string | null;
  salonId: string | null;
  /** The paying customer (null for B2B purposes paid by an owner on behalf of the salon). */
  customerUserId: string | null;
  /** Set when the resolver works out the commission itself (tips: none, only on a bill part). */
  commissionPaise?: number;
}

export interface PayableIntent {
  id: string;
  purpose: PayPurpose;
  referenceId: string;
  kind: PayIntentKind;
  planId: string | null;
  amountPaise: number;
  customerUserId: string | null;
}

export type FulfilResult = { ok: true } | { ok: false; reason: string };

/**
 * One per money flow. A resolver never trusts the client: it loads the record, checks the actor may
 * pay for it, and computes the amount. `fulfil` runs inside the same transaction that marks the
 * intent PAID; returning { ok: false } (booking expired, order cancelled, invoice already settled)
 * leads to an audited refund instead of a silent inconsistency.
 */
export interface PayableResolver {
  readonly purpose: PayPurpose;
  quote(
    input: { referenceId: string; kind: PayIntentKind; planId?: string },
    actor: AuthenticatedUser,
    /** Sum of this reference's intents already paid (net of refunds), for BALANCE quotes. */
    alreadyPaidPaise: number,
  ): Promise<PayableQuote>;
  fulfil(tx: Tx, intent: PayableIntent, payment: { providerPaymentId: string; method: string | null }): Promise<FulfilResult>;
  /**
   * For reconciliation: was the paid, fulfilled item later cancelled? `auto` = refund without
   * review (cancelled by the business/platform or expired); otherwise a refund request for review.
   */
  voided?(intent: PayableIntent): Promise<null | { auto: boolean; reason: string }>;
  /** After a refund is processed. `totalRefundedPaise` includes this refund. */
  onRefunded?(tx: Tx, intent: PayableIntent, refund: { id: string; amountPaise: number }, totalRefundedPaise: number): Promise<void>;
  /** A payment attempt was recorded (failed, or still on its way). Not called once it is paid. */
  onAttempt?(tx: Tx, intent: { referenceId: string }, attempt: { failed: boolean; reason: string | null }): Promise<void>;
  /** The unpaid order was closed. */
  onExpired?(tx: Tx, intent: { referenceId: string }): Promise<void>;
  /** After the change is committed: follow-up work outside the transaction. Errors never reach the payment. */
  afterCommit?(intent: { referenceId: string }, event: { type: 'paid' | 'expired' } | { type: 'refunded'; refundId: string }): Promise<void>;
  /** True when the resolver sends and takes back its own transfers. */
  readonly ownTransfers?: boolean;
}

/** The payer of an intent. A tip can be paid without an account; its actor is `guest:<tip order id>`, never a user id. */
export function paysIntent(intent: { customerUserId: string | null; purpose: PayPurpose; referenceId: string }, actorId: string): boolean {
  if (intent.customerUserId !== null) return intent.customerUserId === actorId;
  return intent.purpose === 'STAFF_TIP' && actorId === `guest:${intent.referenceId}`;
}

export const PAYABLE_RESOLVERS = Symbol('PAYABLE_RESOLVERS');
