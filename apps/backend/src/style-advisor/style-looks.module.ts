import { Module } from '@nestjs/common';
import { SalonAccessModule } from '../common/salon-access/salon-access.module';
import { StorageModule } from '../storage/storage.module';
import { SalonStyleLooksController, StyleLooksController } from './style-looks.controller';
import { StyleLooksService } from './style-looks.service';

/** AI Style Gallery (8 Dec): see StyleLooksService. Separate from StyleAdvisorModule (generation). */
@Module({
  imports: [StorageModule, SalonAccessModule],
  controllers: [StyleLooksController, SalonStyleLooksController],
  providers: [StyleLooksService],
  exports: [StyleLooksService],
})
export class StyleLooksModule {}
