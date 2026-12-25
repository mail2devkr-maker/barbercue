import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  DASHBOARD_PATHS,
  MY_PACKAGES_PATH,
  Role,
  createPackageSchema,
  leavePackageSchema,
  packageActiveSchema,
  sellPackageSchema,
  soldPackagesQuerySchema,
  usePackageSchema,
  type AuthenticatedUser,
  type CreatePackageInput,
  type LeavePackageInput,
  type PackageActiveInput,
  type SellPackageInput,
  type SoldPackagesQuery,
  type UsePackageInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ShopPackagesService } from './shop-packages.service';

/** The packages a shop offers. Shop owner only. */
@Controller(
  `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.packages}`,
)
@Roles(Role.SALON_OWNER)
export class ShopPackagesController {
  constructor(private readonly packages: ShopPackagesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.packages.forOwner(user.id, salonId);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Body(new ZodValidationPipe(createPackageSchema)) body: CreatePackageInput,
  ) {
    return this.packages.create(user.id, salonId, body);
  }

  @Patch(':id')
  setActive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(packageActiveSchema)) body: PackageActiveInput,
  ) {
    return this.packages.setActive(user.id, salonId, id, body.active);
  }
}

/** The packages a shop has sold. Shop owner only. */
@Controller(
  `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.soldPackages}`,
)
@Roles(Role.SALON_OWNER)
export class SoldPackagesController {
  constructor(private readonly packages: ShopPackagesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Query(new ZodValidationPipe(soldPackagesQuerySchema))
    query: SoldPackagesQuery,
  ) {
    return this.packages.sold(user.id, salonId, query);
  }

  @Post()
  sell(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Body(new ZodValidationPipe(sellPackageSchema)) body: SellPackageInput,
  ) {
    return this.packages.sell(user.id, salonId, body);
  }

  @Post(':id/uses')
  @HttpCode(200)
  use(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(usePackageSchema)) body: UsePackageInput,
  ) {
    return this.packages.use(user.id, salonId, id, body);
  }

  @Delete(':id/uses/:useId')
  undo(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('useId', ParseUUIDPipe) useId: string,
  ) {
    return this.packages.undo(user.id, salonId, id, useId);
  }

  @Post(':id/leave')
  @HttpCode(200)
  leave(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(leavePackageSchema)) body: LeavePackageInput,
  ) {
    return this.packages.leave(user.id, salonId, id, body.refund);
  }
}

@Controller(MY_PACKAGES_PATH)
export class CustomerPackagesController {
  constructor(private readonly packages: ShopPackagesService) {}

  @Get()
  @Roles(Role.CUSTOMER)
  @Header('Cache-Control', 'private, no-store')
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.packages.mine(user.id);
  }

  /** The private link a shop sends to its customer: what is left, without a name or number. */
  @Get('card/:id')
  @Public()
  @Header('Cache-Control', 'private, no-store')
  card(@Param('id', ParseUUIDPipe) id: string) {
    return this.packages.card(id);
  }

  @Get('shop/:salonId')
  @Public()
  atShop(@Param('salonId', ParseUUIDPipe) salonId: string) {
    return this.packages.forVisitors(salonId);
  }
}
