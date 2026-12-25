import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  DASHBOARD_PATHS,
  Role,
  knownCustomersImportSchema,
  knownCustomersQuerySchema,
  type AuthenticatedUser,
  type KnownCustomersImportInput,
  type KnownCustomersQuery,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { KnownCustomersService } from './known-customers.service';

/** The shop's own list of customers it had before FastQue (Issue DropBox #11). Shop owner only. */
@Controller(
  `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.knownCustomers}`,
)
@Roles(Role.SALON_OWNER)
export class KnownCustomersController {
  constructor(private readonly known: KnownCustomersService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Query(new ZodValidationPipe(knownCustomersQuerySchema))
    query: KnownCustomersQuery,
  ) {
    return this.known.list(user.id, salonId, query);
  }

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  import(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Body(new ZodValidationPipe(knownCustomersImportSchema))
    body: KnownCustomersImportInput,
  ) {
    return this.known.import(user.id, salonId, body);
  }

  @Post(`:id/${DASHBOARD_PATHS.invited}`)
  @HttpCode(200)
  invited(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Param('id') id: string,
  ) {
    return this.known.markInvited(user.id, salonId, id);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Param('id') id: string,
  ) {
    return this.known.remove(user.id, salonId, id);
  }
}
