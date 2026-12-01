import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { ProblemReportsAdminController, ProblemReportsController } from './problem-reports.controller';
import { ProblemReportsService } from './problem-reports.service';

/** "Report a problem" for every signed-in person, plus the admin inbox. */
@Module({
  imports: [StorageModule],
  controllers: [ProblemReportsController, ProblemReportsAdminController],
  providers: [ProblemReportsService],
})
export class ProblemReportsModule {}
