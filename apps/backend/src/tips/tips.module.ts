import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationDeliveryModule } from '../notifications/notification-delivery.module';
import { PayModule } from '../pay/pay.module';
import { AssignmentReleaseModule } from '../queue/assignment-release.module';
import { TipAdminService } from './tip-admin.service';
import { TipAuditService } from './tip-audit.service';
import { TipDestinationsService } from './tip-destinations.service';
import { TipNotifyService } from './tip-notify.service';
import { TipOrdersService } from './tip-orders.service';
import { TipReconcileService } from './tip-reconcile.service';
import { TipReportsService } from './tip-reports.service';
import { TipSettingsService } from './tip-settings.service';
import { TipSettlementService } from './tip-settlement.service';
import { TipVisitsService } from './tip-visits.service';
import {
  TipsAdminController,
  TipsCustomerController,
  TipsGuestController,
  TipsPublicController,
  TipsSalonController,
  TipsSimulatorController,
  TipsStaffController,
} from './tips.controllers';

/** FastQue Digital Tips. Off by default (TIPS_ENABLED); see docs/tips/. */
@Module({
  imports: [AuthModule, PayModule, NotificationDeliveryModule, AssignmentReleaseModule],
  controllers: [TipsPublicController, TipsGuestController, TipsCustomerController, TipsStaffController, TipsSalonController, TipsAdminController, TipsSimulatorController],
  providers: [TipAuditService, TipNotifyService, TipSettingsService, TipVisitsService, TipDestinationsService, TipOrdersService, TipSettlementService, TipReconcileService, TipReportsService, TipAdminService],
  exports: [TipVisitsService],
})
export class TipsModule {}
