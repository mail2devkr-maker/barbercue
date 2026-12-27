import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import {
  CustomerPackagesController,
  ShopPackagesController,
  SoldPackagesController,
} from './shop-packages.controller';
import { ShopPackagesService } from './shop-packages.service';

// PrismaService and SalonAccessService are both @Global().
@Module({
  imports: [NotificationsModule],
  controllers: [
    ShopPackagesController,
    SoldPackagesController,
    CustomerPackagesController,
  ],
  providers: [ShopPackagesService],
  exports: [ShopPackagesService],
})
export class ShopPackagesModule {}
