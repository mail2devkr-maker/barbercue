import { Module } from '@nestjs/common';
import { SalonAccessModule } from '../common/salon-access/salon-access.module';
import { NotificationDeliveryModule } from '../notifications/notification-delivery.module';
import { PublicQueueTokenService } from '../public-queue/public-queue-token.service';
import { StorageModule } from '../storage/storage.module';
import {
  AiStudioAdminController,
  AiStudioAdminService,
} from './ai-studio-admin.controller';
import { AiStudioBrandService } from './ai-studio-brand.service';
import { AiStudioController } from './ai-studio.controller';
import { AiStudioFilesController } from './ai-studio-files.controller';
import { AiStudioService } from './ai-studio.service';
import { AiStudioSettingsService } from './ai-studio-settings.service';
import { AiStudioWorkerService } from './ai-studio-worker.service';

/** FastQue AI Studio. See docs/ai-studio/DESIGN.md. */
@Module({
  imports: [SalonAccessModule, StorageModule, NotificationDeliveryModule],
  controllers: [
    AiStudioController,
    AiStudioFilesController,
    AiStudioAdminController,
  ],
  // PublicQueueTokenService only needs the database; importing its module would pull in the queue.
  providers: [
    AiStudioService,
    AiStudioSettingsService,
    AiStudioBrandService,
    AiStudioWorkerService,
    AiStudioAdminService,
    PublicQueueTokenService,
  ],
})
export class AiStudioModule {}
