import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  DASHBOARD_PATHS,
  Role,
  winBackInvitedSchema,
  type AuthenticatedUser,
  type WinBackInvitedInput,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { WinBackService } from './win-back.service';

/** Customers who have not come for a month, and asking them back. Shop owner only. */
@Controller(
  `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.winBack}`,
)
@Roles(Role.SALON_OWNER)
export class WinBackController {
  constructor(private readonly winBack: WinBackService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.winBack.list(user.id, salonId);
  }

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.winBack.send(user.id, salonId);
  }

  @Post(DASHBOARD_PATHS.invited)
  @HttpCode(200)
  invited(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Body(new ZodValidationPipe(winBackInvitedSchema))
    body: WinBackInvitedInput,
  ) {
    return this.winBack.markInvited(user.id, salonId, body.key);
  }
}
