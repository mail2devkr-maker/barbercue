import { Module } from '@nestjs/common';
import { NotificationDeliveryModule } from '../notifications/notification-delivery.module';
import { StorageModule } from '../storage/storage.module';
import { TalentAdminService } from './talent-admin.service';
import { TalentCoreService, TalentGuard } from './talent-core';
import { TalentEmployersService } from './talent-employers.service';
import {
  TalentEmployerHiringController,
  TalentHiringAdminController,
  TalentMyHiringController,
} from './talent-hiring.controllers';
import { TalentHiringService } from './talent-hiring.service';
import { TalentManagedService } from './talent-managed.service';
import { TalentAttendanceService } from './talent-attendance.service';
import { TalentBookingCore } from './talent-booking-core';
import {
  TalentBookingController,
  TalentEmployerInstantController,
  TalentInstantAdminController,
  TalentMyInstantController,
} from './talent-instant.controllers';
import { TalentInstantService } from './talent-instant.service';
import { TalentFeesService } from './talent-fees.service';
import { TalentFieldService } from './talent-field.service';
import { TalentInsightsService } from './talent-insights.service';
import {
  TalentEmployerTrustController,
  TalentFieldController,
  TalentMyTrustController,
  TalentPublicTrustController,
  TalentTrustAdminController,
} from './talent-trust.controllers';
import { TalentTrustService } from './talent-trust.service';
import { TalentJobsService } from './talent-jobs.service';
import { TalentProfessionalsService } from './talent-professionals.service';
import {
  TalentAdminController,
  TalentEmployerController,
  TalentProfessionalController,
  TalentPublicController,
} from './talent.controllers';

/** FastQue Talent, see docs/talent/. Off unless FASTQUE_TALENT_ENABLED=true. */
@Module({
  imports: [NotificationDeliveryModule, StorageModule],
  controllers: [
    // Admin and public before the generic routes.
    TalentTrustAdminController,
    TalentInstantAdminController,
    TalentHiringAdminController,
    TalentAdminController,
    TalentPublicTrustController,
    TalentPublicController,
    TalentFieldController,
    TalentEmployerTrustController,
    TalentMyTrustController,
    TalentEmployerController,
    TalentEmployerHiringController,
    TalentEmployerInstantController,
    TalentMyInstantController,
    TalentBookingController,
    TalentMyHiringController,
    TalentProfessionalController,
  ],
  providers: [
    TalentGuard,
    TalentCoreService,
    TalentProfessionalsService,
    TalentEmployersService,
    TalentJobsService,
    TalentAdminService,
    TalentHiringService,
    TalentManagedService,
    TalentBookingCore,
    TalentInstantService,
    TalentAttendanceService,
    TalentTrustService,
    TalentFieldService,
    TalentFeesService,
    TalentInsightsService,
  ],
})
export class TalentModule {}
