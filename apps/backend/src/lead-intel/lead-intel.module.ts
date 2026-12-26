import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { GrowthModule } from '../growth/growth.module';
import {
  LeadIntelController,
  LeadIntelPublicController,
} from './lead-intel.controller';
import { LiAgentService } from './li-agent.service';
import { LiConfigService } from './li-config.service';
import { LiInboundService } from './li-inbound.service';
import { LiProspectsService } from './li-prospects.service';
import { LiReportsService } from './li-reports.service';
import { LiSignalsService } from './li-signals.service';

/** FastQue Lead Intelligence (docs/lead-intelligence/). Off unless LEAD_INTEL_ENABLED=true. */
@Module({
  imports: [CrmModule, GrowthModule],
  controllers: [LeadIntelController, LeadIntelPublicController],
  providers: [
    LiConfigService,
    LiProspectsService,
    LiSignalsService,
    LiAgentService,
    LiInboundService,
    LiReportsService,
  ],
})
export class LeadIntelModule {}
