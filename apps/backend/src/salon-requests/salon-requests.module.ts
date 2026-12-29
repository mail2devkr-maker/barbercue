import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { NotificationDeliveryModule } from '../notifications/notification-delivery.module';
import { SalonsModule } from '../salons/salons.module';
import {
  SalonDeskController,
  SalonRequestsController,
} from './salon-requests.controllers';
import { SalonRequestsService } from './salon-requests.service';
import { SrGooglePhotosService } from './sr-google-photos.service';
import { SalonDeskGuard, SalonRequestsPublicGuard } from './sr-support';

/** Salons that have not joined FastQue (docs/salon-requests/). Off unless SALON_REQUESTS_ENABLED=true. */
@Module({
  imports: [CrmModule, NotificationDeliveryModule, SalonsModule],
  controllers: [SalonRequestsController, SalonDeskController],
  providers: [
    SalonRequestsService,
    SrGooglePhotosService,
    SalonDeskGuard,
    SalonRequestsPublicGuard,
  ],
})
export class SalonRequestsModule {}
