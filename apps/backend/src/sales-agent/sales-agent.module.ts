import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { SaCampaignsService } from './sa-campaigns.service';
import { SaChannelsService } from './sa-channels.service';
import { SaConfigService } from './sa-config.service';
import { SaConversationService } from './sa-conversation.service';
import { SaHandoverService } from './sa-handover.service';
import { SaJobsService } from './sa-jobs.service';
import { SaLeadsService } from './sa-leads.service';
import { SaLlmService } from './sa-llm.service';
import { SaOutboxService } from './sa-outbox.service';
import { SaPlaybookService } from './sa-playbook.service';
import { SaReportsService } from './sa-reports.service';
import {
  SalesAgentController,
  SalesAgentPublicController,
  SalesVisitsController,
} from './sales-agent.controller';

/** FastQue AI Sales Agent (docs/sales-agent/). Off unless SALES_AGENT_ENABLED=true. */
@Module({
  imports: [CrmModule],
  controllers: [
    SalesAgentController,
    SalesVisitsController,
    SalesAgentPublicController,
  ],
  providers: [
    SaConfigService,
    SaPlaybookService,
    SaJobsService,
    SaLlmService,
    SaChannelsService,
    SaLeadsService,
    SaOutboxService,
    SaHandoverService,
    SaConversationService,
    SaCampaignsService,
    SaReportsService,
  ],
})
export class SalesAgentModule {}
