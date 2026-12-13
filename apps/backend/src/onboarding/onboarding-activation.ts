import { HttpStatus } from '@nestjs/common';
import { OnboardingErrorCode } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';

/**
 * Approval creates a real owner account and salon, the invitation sends real email, and publishing
 * makes a salon public. All stay off until an invitation has been accepted end to end, so the safe
 * part of the workflow (drafts, review, change requests, rejection) can run on its own.
 */
export function assertOnboardingActivationEnabled(): void {
  if (process.env.ONBOARDING_ACTIVATION_ENABLED === 'true') return;
  throw new AppException(
    OnboardingErrorCode.ACTIVATION_DISABLED,
    'Salon approval and publishing are not switched on yet. The application stays in review.',
    HttpStatus.SERVICE_UNAVAILABLE,
  );
}

/**
 * Owner activation by SMS code is a separate switch: approval and email invitations are already
 * live, so the SMS code (and the public /owner/activate endpoints) stay off until
 * OWNER_SMS_ACTIVATION_ENABLED is exactly "true" as well.
 */
export function ownerSmsActivationEnabled(): boolean {
  return (
    process.env.ONBOARDING_ACTIVATION_ENABLED === 'true' &&
    process.env.OWNER_SMS_ACTIVATION_ENABLED === 'true'
  );
}

export function assertOwnerSmsActivationEnabled(): void {
  if (ownerSmsActivationEnabled()) return;
  throw new AppException(
    OnboardingErrorCode.ACTIVATION_DISABLED,
    'Owner activation by SMS is not switched on yet. Use the invitation link instead.',
    HttpStatus.SERVICE_UNAVAILABLE,
  );
}
