import { Module } from '@nestjs/common';
import { DashboardCustomersController } from './dashboard-customers.controller';
import { DashboardCustomersService } from './dashboard-customers.service';
import { CustomerDirectoryQueryService } from './customer-directory-query.service';
import { KnownCustomersController } from './known-customers.controller';
import { KnownCustomersService } from './known-customers.service';
import { WinBackController } from './win-back.controller';
import { WinBackService } from './win-back.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { PushNotificationsModule } from '../push-notifications/push-notifications.module';
import { CancellationCourtesyWaiverController } from './cancellation-courtesy-waiver.controller';
import { CancellationCourtesyWaiverService } from './cancellation-courtesy-waiver.service';

// PrismaService and SalonAccessService are both @Global() — no imports needed here.
@Module({
  imports: [NotificationsModule, PushNotificationsModule],
  controllers: [
    DashboardCustomersController,
    KnownCustomersController,
    WinBackController,
    CancellationCourtesyWaiverController,
  ],
  providers: [
    DashboardCustomersService,
    CustomerDirectoryQueryService,
    KnownCustomersService,
    WinBackService,
    CancellationCourtesyWaiverService,
  ],
  exports: [DashboardCustomersService, WinBackService],
})
export class DashboardCustomersModule {}
