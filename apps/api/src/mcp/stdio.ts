/**
 * MCP server over stdio — for Claude Desktop / Claude Code / any MCP client.
 *   node dist/mcp/stdio.js         (needs DATABASE_URL; GOOGLE_GENERATIVE_AI_API_KEY for submit_inbox_message)
 * stdout is reserved for the MCP protocol, so Nest logging is disabled.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AppModule } from '../app.module';
import { ToolsService } from '../tools/tools.service';
import { InboxService } from '../inbox/inbox.service';
import { CommitService } from '../inbox/commit.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildMcpServer } from './mcp.factory';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const server = buildMcpServer({ tools: app.get(ToolsService), inbox: app.get(InboxService), commit: app.get(CommitService), prisma: app.get(PrismaService) });
  await server.connect(new StdioServerTransport());
  process.stderr.write('society-inbox MCP server running on stdio\n');
}

main().catch((e) => {
  process.stderr.write(`MCP stdio failed: ${e?.stack ?? e}\n`);
  process.exit(1);
});
