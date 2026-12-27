import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BookingsModule } from '../bookings/bookings.module';
import { CustomerCreditsModule } from '../credits/customer-credits.module';
import { NotificationDeliveryModule } from '../notifications/notification-delivery.module';
import { OffersModule } from '../offers/offers.module';
import { OwnerOpsModule } from '../owner-ops/owner-ops.module';
import { QueueModule } from '../queue/queue.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { SalonsModule } from '../salons/salons.module';
import { ShopPackagesModule } from '../shop-packages/shop-packages.module';
import { StorageModule } from '../storage/storage.module';
import { ConciergeAgentService } from './concierge-agent.service';
import { ConciergeConfigService } from './concierge-config.service';
import { ConciergeConversationsService } from './concierge-conversations.service';
import { ConciergeFollowUpsService } from './concierge-followups.service';
import { ConciergeInsightsService } from './concierge-insights.service';
import { ConciergeJobsService } from './concierge-jobs.service';
import { ConciergeLlmService } from './concierge-llm.service';
import { ConciergeToolsService } from './concierge-tools.service';
import {
  ConciergeAdminController,
  ConciergeChatController,
  ConciergeMeController,
  ConciergeOwnerController,
  ConciergeWebhookController,
} from './concierge.controllers';
import { WaAccountsService } from './whatsapp/wa-accounts.service';
import { WaChannelService } from './whatsapp/wa-channel.service';
import { WaProviderHolder } from './whatsapp/wa-provider';

/** FastQue AI Concierge (concierge/* routes; off unless CONCIERGE_ENABLED=true). See docs/concierge/. */
@Module({
  imports: [
    AuthModule,
    BookingsModule,
    QueueModule,
    OffersModule,
    ShopPackagesModule,
    CustomerCreditsModule,
    SalonsModule,
    OwnerOpsModule,
    RealtimeModule,
    NotificationDeliveryModule,
    StorageModule,
  ],
  controllers: [
    ConciergeChatController,
    ConciergeWebhookController,
    ConciergeMeController,
    ConciergeOwnerController,
    ConciergeAdminController,
  ],
  providers: [
    ConciergeConfigService,
    ConciergeToolsService,
    ConciergeLlmService,
    ConciergeAgentService,
    ConciergeJobsService,
    ConciergeConversationsService,
    ConciergeFollowUpsService,
    ConciergeInsightsService,
    WaProviderHolder,
    WaAccountsService,
    WaChannelService,
  ],
})
export class ConciergeModule {}
