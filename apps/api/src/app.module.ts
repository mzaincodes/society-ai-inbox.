import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.service';
import { StorageModule } from './storage/storage.service';
import { ToolsModule } from './tools/tools.service';
import { AuthModule } from './auth/auth';
import { AgentService } from './agent/agent.service';
import { PostprocessService } from './agent/postprocess.service';
import { ChatService } from './chat/chat.service';
import { ChatController } from './chat/chat.controller';
import { InboxService } from './inbox/inbox.service';
import { CommitService } from './inbox/commit.service';
import { InboxController } from './inbox/inbox.controller';
import { RecordsController } from './records/records.controller';
import { ReferenceController } from './reference/reference.controller';
import { FilesController } from './files/files.controller';
import { MetaController } from './meta/meta.controller';
import { McpController } from './mcp/mcp.controller';

@Module({
  imports: [PrismaModule, StorageModule, ToolsModule, AuthModule],
  controllers: [MetaController, InboxController, ChatController, RecordsController, ReferenceController, FilesController, McpController],
  providers: [AgentService, PostprocessService, ChatService, InboxService, CommitService],
  exports: [AgentService, PostprocessService, InboxService, CommitService],
})
export class AppModule {}
