import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import {
  Role,
  cancellationChargeSettingsSchema,
  type CancellationChargeSettingsDto,
  type CancellationChargeSettingsInput,
  type AuthenticatedUser,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CancellationPolicyService } from './cancellation-policy.service';

/** The shop owner decides whether late cancellations and no-shows are charged. */
@Controller('dashboard/salons/:salonId/cancellation-charges')
@Roles(Role.SALON_OWNER, Role.PLATFORM_ADMIN)
export class CancellationChargesController {
  constructor(private readonly policies: CancellationPolicyService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
  ): Promise<CancellationChargeSettingsDto> {
    return this.policies.getSettings(user.id, salonId);
  }

  @Put()
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Body(new ZodValidationPipe(cancellationChargeSettingsSchema))
    body: CancellationChargeSettingsInput,
  ): Promise<CancellationChargeSettingsDto> {
    return this.policies.saveSettings(user.id, salonId, body);
  }
}
