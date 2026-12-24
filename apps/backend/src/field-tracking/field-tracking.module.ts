import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { StorageModule } from '../storage/storage.module';
import { FieldAdminService } from './field-admin.service';
import { FieldLiveService } from './field-live.service';
import { FieldMaintenanceService } from './field-maintenance.service';
import { FieldOcrService } from './field-ocr.service';
import { FieldSessionsService } from './field-sessions.service';
import { FieldSettingsService } from './field-settings.service';
import {
  FieldTrackingAdminController,
  FieldTrackingController,
  FieldTrackingIngestController,
} from './field-tracking.controller';
import { FieldVisitsService } from './field-visits.service';

/** Field sales tracking and visit verification (docs/field-tracking/). Off unless FIELD_TRACKING_ENABLED=true. */
@Module({
  imports: [RealtimeModule, StorageModule],
  controllers: [
    FieldTrackingIngestController,
    FieldTrackingAdminController,
    FieldTrackingController,
  ],
  providers: [
    FieldSettingsService,
    FieldLiveService,
    FieldOcrService,
    FieldVisitsService,
    FieldSessionsService,
    FieldMaintenanceService,
    FieldAdminService,
  ],
})
export class FieldTrackingModule {}
