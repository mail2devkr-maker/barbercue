import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { NotificationDeliveryModule } from '../notifications/notification-delivery.module';
import { SalonsModule } from '../salons/salons.module';
import { StorageModule } from '../storage/storage.module';
import {
  SalonDeskController,
  SalonHooterController,
  SalonInfoController,
  SalonRequestsController,
} from './salon-requests.controllers';
import { SalonRequestsService } from './salon-requests.service';
import { SrGooglePhotosService } from './sr-google-photos.service';
import { SrHooterService } from './sr-hooter.service';
import { SrIndiaService } from './sr-india.service';
import { SrInfoService } from './sr-info.service';
import { SrPhotosService } from './sr-photos.service';
import {
  SalonDeskGuard,
  SalonInfoGuard,
  SalonRequestsPublicGuard,
} from './sr-support';

/** Salons that have not joined FastQue (docs/salon-requests/). Off unless SALON_REQUESTS_ENABLED=true. */
@Module({
  imports: [CrmModule, NotificationDeliveryModule, SalonsModule, StorageModule],
  controllers: [
    SalonRequestsController,
    SalonDeskController,
    SalonHooterController,
    SalonInfoController,
  ],
  providers: [
    SalonRequestsService,
    SrGooglePhotosService,
    SrHooterService,
    SrIndiaService,
    SrInfoService,
    SrPhotosService,
    SalonDeskGuard,
    SalonInfoGuard,
    SalonRequestsPublicGuard,
  ],
})
export class SalonRequestsModule {}
