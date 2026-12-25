import { Module } from '@nestjs/common';
import { DashboardCustomersModule } from '../dashboard-customers/dashboard-customers.module';
import { PushNotificationsModule } from '../push-notifications/push-notifications.module';
import { MorningReportController } from './morning-report.controller';
import { MorningReportService } from './morning-report.service';

// PrismaService, SalonAccessService and DbDeadlineSchedulerService are @Global().
@Module({
  imports: [DashboardCustomersModule, PushNotificationsModule],
  controllers: [MorningReportController],
  providers: [MorningReportService],
})
export class MorningReportModule {}
