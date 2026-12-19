import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import type { ToolsService } from '../tools/tools.service';
import type { InboxService } from '../inbox/inbox.service';
import type { CommitService } from '../inbox/commit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { missingRequired, RECORD_TYPE_KEYS, recordTypeDef } from '../domain/record-types';

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v, null, 2) }] });

/**
 * MCP server exposing the SAME tool registry the agent uses (read-only lookups),
 * plus two draft-only write tools. There is deliberately no approve/commit tool.
 */
export function buildMcpServer(deps: { tools: ToolsService; inbox: InboxService; commit: CommitService; prisma: PrismaService }) {
  const server = new McpServer({ name: 'society-inbox-tools', version: '1.0.0' });

  for (const def of deps.tools.definitions()) {
    server.registerTool(
      def.name,
      { title: def.name.replace(/_/g, ' '), description: def.description, inputSchema: def.shape, annotations: { readOnlyHint: true, openWorldHint: false } },
      (async (args: Record<string, unknown>) => text(await def.handler(args as never))) as any,
    );
  }

  server.registerTool(
    'submit_inbox_message',
    {
      title: 'submit inbox message',
      description: 'Put a message into the AI inbox (as if it arrived on a channel). The agent processes it and creates DRAFT records that a staff member must approve. Returns the inbox message id.',
      inputSchema: {
        text: z.string().describe('Message text (English / Roman Urdu / Urdu)'),
        senderName: z.string().optional(),
        senderContact: z.string().optional().describe('Phone or email of the sender'),
        channel: z.enum(['sms', 'email', 'manual']).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    (async (args: { text: string; senderName?: string; senderContact?: string; channel?: 'sms' | 'email' | 'manual' }) => {
      const msg = await deps.inbox.create({ channel: args.channel ?? 'manual', body: args.text, senderName: args.senderName ?? 'MCP client', senderContact: args.senderContact });
      return text({ inboxMessageId: msg.id, status: 'processing', note: 'Drafts will appear in the review queue. Nothing is saved until a staff member approves.' });
    }) as any,
  );

  server.registerTool(
    'create_draft_record',
    {
      title: 'create draft record',
      description: `Create a DRAFT department record for human review (never committed directly). recordType one of: ${RECORD_TYPE_KEYS.join(', ')}. Field names: see the record type definitions (e.g. Lead: name, phone, sizeMarla, budgetMin, budgetMax).`,
      inputSchema: {
        recordType: z.enum(RECORD_TYPE_KEYS as [string, ...string[]]),
        data: z.record(z.string(), z.any()).describe('Field values, e.g. {"name":"Ahmed Raza","phone":"03129988776","sizeMarla":5}'),
        note: z.string().optional().describe('Why this draft is being created'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    (async (args: { recordType: string; data: Record<string, unknown>; note?: string }) => {
      const def = recordTypeDef(args.recordType)!;
      const { data, errors } = deps.commit.validate(args.recordType, args.data);
      const missing = missingRequired(args.recordType, data);
      const msg = await deps.prisma.inboxMessage.create({
        data: { channel: 'mcp', senderName: 'MCP client', body: args.note ?? `Draft ${def.label} created via MCP`, status: 'needs_review', summary: `Draft ${def.label} created via MCP` },
      });
      const p = await deps.prisma.proposedRecord.create({
        data: {
          inboxMessageId: msg.id,
          department: def.department,
          recordType: def.key,
          data: data as Prisma.InputJsonValue,
          originalData: data as Prisma.InputJsonValue,
          confidence: 1,
          missingFields: missing as Prisma.InputJsonValue,
          checks: errors.filter((e) => !e.startsWith('Missing')).map((e) => ({ level: 'warn', label: e, source: 'rule' })) as Prisma.InputJsonValue,
          status: missing.length ? 'needs_info' : 'draft',
        },
      });
      return text({ draftId: p.id, inboxMessageId: msg.id, status: p.status, missingFields: missing, validationWarnings: errors });
    }) as any,
  );

  return server;
}
