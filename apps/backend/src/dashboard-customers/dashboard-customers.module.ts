import { Module } from '@nestjs/common';
import { DashboardCustomersController } from './dashboard-customers.controller';
import { DashboardCustomersService } from './dashboard-customers.service';
import { CustomerDirectoryQueryService } from './customer-directory-query.service';
import { KnownCustomersController } from './known-customers.controller';
import { KnownCustomersService } from './known-customers.service';
import { CancellationCourtesyWaiverController } from './cancellation-courtesy-waiver.controller';
import { CancellationCourtesyWaiverService } from './cancellation-courtesy-waiver.service';

// PrismaService and SalonAccessService are both @Global() — no imports needed here.
@Module({
  controllers: [
    DashboardCustomersController,
    KnownCustomersController,
    CancellationCourtesyWaiverController,
  ],
  providers: [
    DashboardCustomersService,
    CustomerDirectoryQueryService,
    KnownCustomersService,
    CancellationCourtesyWaiverService,
  ],
  exports: [DashboardCustomersService],
})
export class DashboardCustomersModule {}
