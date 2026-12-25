import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  Role,
  SLOT_WAITS_PATH,
  slotWaitSchema,
  type AuthenticatedUser,
  type SlotWaitInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SlotWaitsService } from './slot-waits.service';

/** "Tell me when a time opens", for the signed-in customer only. */
@Controller(SLOT_WAITS_PATH)
@Roles(Role.CUSTOMER)
export class SlotWaitsController {
  constructor(private readonly waits: SlotWaitsService) {}

  @Get()
  mine(
    @CurrentUser() user: AuthenticatedUser,
    @Query('salonId', ParseUUIDPipe) salonId: string,
  ) {
    return this.waits.mine(user.id, salonId);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  join(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(slotWaitSchema)) body: SlotWaitInput,
  ) {
    return this.waits.join(user.id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  leave(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.waits.leave(user.id, id);
  }
}
