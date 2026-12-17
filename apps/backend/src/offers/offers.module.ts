import { Module } from '@nestjs/common';
import { PushNotificationsModule } from '../push-notifications/push-notifications.module';
import { OffersController, PublicOffersController } from './offers.controller';
import { OffersService } from './offers.service';

@Module({
  imports: [PushNotificationsModule],
  controllers: [OffersController, PublicOffersController],
  providers: [OffersService],
  exports: [OffersService],
})
export class OffersModule {}
