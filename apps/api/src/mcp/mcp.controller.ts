import { All, Controller, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ToolsService } from '../tools/tools.service';
import { InboxService } from '../inbox/inbox.service';
import { CommitService } from '../inbox/commit.service';
import { PrismaService } from '../prisma/prisma.service';
import { config } from '../config';
import { buildMcpServer } from './mcp.factory';

/** MCP over Streamable HTTP (stateless) at /api/mcp. */
@Controller('mcp')
export class McpController {
  constructor(private readonly tools: ToolsService, private readonly inbox: InboxService, private readonly commit: CommitService, private readonly prisma: PrismaService) {}

  @All()
  async handle(@Req() req: Request, @Res() res: Response) {
    if (config.mcpToken && req.headers.authorization !== `Bearer ${config.mcpToken}`) throw new UnauthorizedException('Invalid MCP token');
    if (req.method !== 'POST') {
      res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server: use POST)' }, id: null });
      return;
    }
    const server = buildMcpServer({ tools: this.tools, inbox: this.inbox, commit: this.commit, prisma: this.prisma });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }
}
