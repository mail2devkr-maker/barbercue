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
    TalentInstantAdminController,
    TalentHiringAdminController,
    TalentAdminController,
    TalentPublicController,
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
  ],
})
export class TalentModule {}
