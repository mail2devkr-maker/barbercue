import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { RequestShapeController } from './request-shape.controller';

@Module({
  controllers: [HealthController, RequestShapeController],
})
export class HealthModule {}
