import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminMonitoringService } from './admin-monitoring.service';
import { AdminVerificationService } from './admin-verification.service';
import { AdminSalonManagementService } from './admin-salon-management.service';
import { SalonSetupModule } from '../salon-setup/salon-setup.module';
import { AuthModule } from '../auth/auth.module';
import { AdminEmployeeManagementService } from './admin-employee-management.service';
import { AdminShopDeletionService } from './admin-shop-deletion.service';
import { AdminOwnerPasswordLinkService } from './admin-owner-password-link.service';
import { AdminCrmService } from './admin-crm.service';
import { AdminAccessManagementService } from './admin-access-management.service';
import { AdminShopActivityService } from './admin-shop-activity.service';
import { AdminLiveQueueService } from './admin-live-queue.service';
import { AdminBookingsService } from './admin-bookings.service';
import { AdminOnboardingService } from './admin-onboarding.service';
import { AdminExecutiveOverviewService } from './analytics/admin-executive-overview.service';
import { AdminShopStatusService } from './analytics/admin-shop-status.service';
import { AdminTimeseriesService } from './analytics/admin-timeseries.service';
import { AdminFilterOptionsService } from './analytics/admin-filter-options.service';
import { AdminDashboardService } from './analytics/admin-dashboard.service';
import { AdminCustomerAnalyticsService } from './analytics/admin-customer-analytics.service';
import { AdminStaffAnalyticsService } from './analytics/admin-staff-analytics.service';
import { AdminDataExportService } from './analytics/admin-data-export.service';

@Module({
  imports: [SalonSetupModule, AuthModule],
  controllers: [AdminController],
  // Read-only reuse by the Action Assistant (issue #362); access is enforced there per action.
  exports: [
    AdminExecutiveOverviewService,
    AdminShopStatusService,
    AdminVerificationService,
    AdminCrmService,
    AdminShopActivityService,
    AdminCustomerAnalyticsService,
    AdminStaffAnalyticsService,
    // Reused by the ChatGPT connector: reports without personal data only.
    AdminDashboardService,
    AdminTimeseriesService,
    AdminLiveQueueService,
    AdminBookingsService,
    AdminOnboardingService,
    AdminFilterOptionsService,
  ],
  providers: [
    AdminMonitoringService,
    AdminVerificationService,
    AdminSalonManagementService,
    AdminEmployeeManagementService,
    AdminOwnerPasswordLinkService,
    AdminShopDeletionService,
    AdminCrmService,
    AdminAccessManagementService,
    AdminShopActivityService,
    AdminLiveQueueService,
    AdminBookingsService,
    AdminOnboardingService,
    AdminExecutiveOverviewService,
    AdminShopStatusService,
    AdminTimeseriesService,
    AdminFilterOptionsService,
    AdminDashboardService,
    AdminCustomerAnalyticsService,
    AdminStaffAnalyticsService,
    AdminDataExportService,
  ],
})
export class AdminModule {}
