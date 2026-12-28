import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { NotificationDeliveryModule } from '../notifications/notification-delivery.module';
import {
  SalonDeskController,
  SalonRequestsController,
} from './salon-requests.controllers';
import { SalonRequestsService } from './salon-requests.service';
import { SalonDeskGuard, SalonRequestsPublicGuard } from './sr-support';

/** Salons that have not joined FastQue (docs/salon-requests/). Off unless SALON_REQUESTS_ENABLED=true. */
@Module({
  imports: [CrmModule, NotificationDeliveryModule],
  controllers: [SalonRequestsController, SalonDeskController],
  providers: [SalonRequestsService, SalonDeskGuard, SalonRequestsPublicGuard],
})
export class SalonRequestsModule {}
