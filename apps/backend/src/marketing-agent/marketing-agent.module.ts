import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { StorageModule } from '../storage/storage.module';
import { MaConfigService } from './ma-config.service';
import { MaDailyService } from './ma-daily.service';
import { MaGrowthService } from './ma-growth.service';
import { MaIdeasService } from './ma-ideas.service';
import { MaJobsService } from './ma-jobs.service';
import { MaLeadsService } from './ma-leads.service';
import { MaLibraryService } from './ma-library.service';
import { MaLlmService } from './ma-llm.service';
import { MaMediaService } from './ma-media.service';
import { MaPublishService } from './ma-publish.service';
import { MaStudioService } from './ma-studio.service';
import {
  MarketingAgentController,
  MarketingPublicController,
} from './marketing-agent.controller';

/** FastQue AI Marketing Agent (docs/marketing-agent/). Off unless MARKETING_AGENT_ENABLED=true. */
@Module({
  imports: [CrmModule, StorageModule],
  controllers: [MarketingAgentController, MarketingPublicController],
  providers: [
    MaConfigService,
    MaJobsService,
    MaLlmService,
    MaMediaService,
    MaLibraryService,
    MaIdeasService,
    MaStudioService,
    MaPublishService,
    MaLeadsService,
    MaGrowthService,
    MaDailyService,
  ],
})
export class MarketingAgentModule {}
