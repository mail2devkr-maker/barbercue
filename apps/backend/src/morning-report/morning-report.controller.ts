import { Controller, Get, Header, Param } from '@nestjs/common';
import {
  DASHBOARD_PATHS,
  Role,
  type AuthenticatedUser,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MorningReportService } from './morning-report.service';

/** Yesterday, today and what to do, for the owner's dashboard. Shop owner only. */
@Controller(
  `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.morningReport}`,
)
@Roles(Role.SALON_OWNER)
export class MorningReportController {
  constructor(private readonly reports: MorningReportService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.reports.get(user.id, salonId);
  }
}
