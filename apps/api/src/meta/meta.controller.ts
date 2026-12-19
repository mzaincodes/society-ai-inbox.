import { Controller, Get } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DEPARTMENTS, RECORD_TYPES } from '../domain/record-types';
import { RULES } from '../common/rules';
import { config } from '../config';
import { AgentService } from '../agent/agent.service';
import { ToolsService } from '../tools/tools.service';

/** Public address of the chatbox: PUBLIC_CHAT_URL, else the Cloudflare quick tunnel's current hostname
 *  (polled in the background so /meta never waits on it). */
let tunnelChatUrl: string | null = null;
async function refreshTunnelUrl() {
  const metrics = process.env.CHAT_TUNNEL_METRICS;
  if (!metrics || process.env.PUBLIC_CHAT_URL) return;
  try {
    const r = await fetch(`${metrics.replace(/\/$/, '')}/quicktunnel`, { signal: AbortSignal.timeout(3000) });
    const host = r.ok ? ((await r.json()) as { hostname?: string }).hostname : undefined;
    tunnelChatUrl = host ? `https://${host}` : null;
  } catch {
    tunnelChatUrl = null;
  }
}
void refreshTunnelUrl();
setInterval(() => void refreshTunnelUrl(), 20_000).unref();
const publicChatUrl = () => process.env.PUBLIC_CHAT_URL || tunnelChatUrl;

@Controller()
export class MetaController {
  constructor(private readonly agent: AgentService, private readonly tools: ToolsService) {}

  @Get('health')
  health() {
    return { ok: true, time: new Date().toISOString() };
  }

  @Get('meta')
  meta() {
    return {
      chatUrl: publicChatUrl(),
      mcpAuth: !!config.mcpToken,
      departments: DEPARTMENTS,
      recordTypes: RECORD_TYPES,
      rules: RULES,
      ai: { configured: this.agent.configured, models: config.geminiModels, promptVersion: config.promptVersion },
      orgName: process.env.ORG_NAME ?? 'Society Inbox',
      tools: [
        ...this.tools.definitions().map((t) => ({ name: t.name, description: t.description, params: Object.keys(t.shape), readOnly: true })),
        { name: 'submit_inbox_message', description: 'MCP only: put a message into the inbox for the agent to process (creates drafts).', params: ['text', 'senderName', 'senderContact', 'channel'], readOnly: false },
        { name: 'create_draft_record', description: 'MCP only: create a draft department record for human approval.', params: ['recordType', 'data', 'note'], readOnly: false },
        { name: 'submit_result', description: 'Agent only: the validated structured output (drafts + follow-up question).', params: ['records…', 'followUp'], readOnly: false },
      ],
    };
  }

  @Get('eval/latest')
  async evalLatest() {
    try {
      const raw = await fs.readFile(path.resolve('eval/reports/latest.json'), 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
}
