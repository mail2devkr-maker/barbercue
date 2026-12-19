/** A shop's FastQue subscription: 45-day trial, then 30-day packs that queue one after another. */
export const SUBSCRIPTION_TRIAL_DAYS = 45;
export const SUBSCRIPTION_EXPIRED_CODE = 'SUBSCRIPTION_EXPIRED';

export type SubscriptionState = 'NOT_STARTED' | 'TRIAL' | 'ACTIVE' | 'EXPIRED';

export interface SubscriptionPeriodDto {
  id: string;
  planName: string;
  start: string;
  end: string;
  state: 'UPCOMING' | 'ACTIVE' | 'ENDED';
  amountPaise: number;
  paidAt: string;
}

export interface SalonSubscriptionDto {
  state: SubscriptionState;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  /** When the current trial or pack ends, counting queued packs. */
  validUntil: string | null;
  daysLeft: number;
  /** True only when the dashboard is closed until a pack is paid. */
  locked: boolean;
  paymentsEnabled: boolean;
  periods: SubscriptionPeriodDto[];
  plans: { id: string; name: string; pricePaise: number; days: number }[];
}
