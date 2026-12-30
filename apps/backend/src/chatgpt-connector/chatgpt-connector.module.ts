import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import {
  ChatGptAdminController,
  ChatGptConnectorController,
} from './chatgpt-connector.controller';
import { ChatGptMcpService } from './chatgpt-mcp.service';
import { ChatGptOAuthService } from './chatgpt-oauth.service';
import { ChatGptToolsService } from './chatgpt-tools.service';

@Module({
  imports: [AdminModule],
  controllers: [ChatGptConnectorController, ChatGptAdminController],
  providers: [ChatGptOAuthService, ChatGptMcpService, ChatGptToolsService],
})
export class ChatGptConnectorModule {}
