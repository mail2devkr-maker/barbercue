import {
  Body,
  Controller,
  Get,
  Header,
  HttpStatus,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ADMIN_CREDITS_PATHS,
  AuthErrorCode,
  BookingErrorCode,
  CreditsErrorCode,
  type AdminCreditCustomerDto,
  Role,
  grantPromotionalCreditsSchema,
  type AuthenticatedUser,
  type GrantPromotionalCreditsInput,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { Idempotent } from '../common/decorators/idempotent.decorator';
import { AppException } from '../common/exceptions/app.exception';
import {
  AllowDelegated,
  DELEGATED_CREDIT_GRANT_MAX_INR,
} from '../auth/delegated-access';
import { CustomerCreditsService } from './customer-credits.service';

/**
 * FastQue Credits / Wallet V1 — the ONLY route that can put spendable credit into a customer's
 * wallet (besides an automatic redemption restoration on cancellation). PLATFORM_ADMIN-only at
 * both the class-level @Roles guard AND by living under `admin/...` rather than `credits/...` —
 * two independent signals a reviewer or future maintainer can't miss, unlike
 * CustomerCreditsController (customer-facing balance/history reads only) a few files over.
 *
 * @Idempotent() requires an Idempotency-Key header the same way booking creation does; that same
 * header value is what gets persisted onto the created CustomerCreditTransaction row (never a
 * separate body field an admin client could accidentally send different from the header) — see
 * CustomerCreditsService.grantPromotionalCredits's own doc comment for the double idempotency
 * protection this gives (the generic request-cache interceptor, plus a real unique DB constraint).
 */
@Controller(`${ADMIN_CREDITS_PATHS.admin}/${ADMIN_CREDITS_PATHS.credits}`)
@Roles(Role.PLATFORM_ADMIN)
export class AdminCreditsController {
  constructor(private readonly credits: CustomerCreditsService) {}

  // Owner decision (10 Dec 2026): named co-founders may grant too, up to
  // DELEGATED_CREDIT_GRANT_MAX_INR per grant (see delegated-access.ts).
  /** Finds one customer by mobile number for the Give credits form; the phone is returned masked. */
  @Get(ADMIN_CREDITS_PATHS.customer)
  @AllowDelegated('customerCredits')
  @Header('Cache-Control', 'private, no-store')
  async customer(
    @CurrentUser() user: AuthenticatedUser,
    @Query('phone') raw: string | undefined,
  ): Promise<AdminCreditCustomerDto> {
    const digits = (raw ?? '').replace(/\D/g, '');
    const phone =
      digits.length === 10 ? `+91${digits}` : digits.length >= 11 ? `+${digits}` : '';
    const found = /^\+[1-9]\d{7,14}$/.test(phone)
      ? await this.credits.findCustomerByPhone(phone)
      : null;
    if (!found) {
      throw new AppException(
        CreditsErrorCode.CUSTOMER_NOT_FOUND,
        'No customer found with that mobile number.',
        HttpStatus.NOT_FOUND,
      );
    }
    const { balance } = await this.credits.getBalance(found.id);
    return {
      customerId: found.id,
      phoneMasked: `${phone.slice(0, -10)} ••••••${phone.slice(-4)}`,
      balance,
      maxGrantInr: user.roles.includes(Role.PLATFORM_ADMIN)
        ? null
        : DELEGATED_CREDIT_GRANT_MAX_INR,
    };
  }

  @Post(ADMIN_CREDITS_PATHS.grant)
  @AllowDelegated('customerCredits')
  @Idempotent()
  async grant(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(grantPromotionalCreditsSchema))
    body: GrantPromotionalCreditsInput,
    @Req() req: Request,
  ) {
    const idempotencyKey = req.header('Idempotency-Key');
    if (!idempotencyKey) {
      // Unreachable in practice — IdempotencyInterceptor already rejects a missing header before
      // this handler runs — but this method never persists a grant without one regardless of how
      // it's invoked, so the check is asserted here too rather than trusted implicitly.
      throw new AppException(
        BookingErrorCode.IDEMPOTENCY_KEY_REQUIRED,
        'An Idempotency-Key header is required for this request.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (
      !user.roles.includes(Role.PLATFORM_ADMIN) &&
      body.amount > DELEGATED_CREDIT_GRANT_MAX_INR
    ) {
      throw new AppException(
        AuthErrorCode.FORBIDDEN_ROLE,
        `You can grant at most ₹${DELEGATED_CREDIT_GRANT_MAX_INR} at a time.`,
        HttpStatus.FORBIDDEN,
      );
    }
    return this.credits.grantPromotionalCredits(user.id, idempotencyKey, body);
  }
}
