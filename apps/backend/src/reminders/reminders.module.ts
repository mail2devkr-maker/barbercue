import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PushNotificationsModule } from '../push-notifications/push-notifications.module';
import { RemindersService } from './reminders.service';
import { ComingRemindersService } from './coming-reminders.service';

// PrismaService is @Global(). No controller — this module is a background sweep only, nothing to
// expose over HTTP.
@Module({
  imports: [NotificationsModule, PushNotificationsModule],
  providers: [RemindersService, ComingRemindersService],
  exports: [RemindersService],
})
export class RemindersModule {}
