import { Injectable, Logger } from '@nestjs/common';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { APICallError, generateText, hasToolCall, stepCountIs, tool, type ModelMessage, type ToolSet } from 'ai';
import { z } from 'zod';
import { config } from '../config';
import { ToolsService } from '../tools/tools.service';
import { buildMessageEnvelope, buildSystemPrompt, type SenderContext } from './prompt';
import { SubmitResultSchema, type SubmitResult } from './schema';

export interface AgentInput {
  channel: string;
  receivedAt: Date;
  sender: SenderContext;
  subject?: string | null;
  body?: string | null;
  attachments: { kind: 'audio' | 'image' | 'file'; mimeType: string; name?: string | null; data: Buffer }[];
  thread?: { direction: string; text: string; at: Date }[];
}

export interface TraceEntry {
  step: number;
  name: string;
  input: unknown;
  output: unknown;
  durationMs: number;
}

export interface AgentOutput {
  result: SubmitResult;
  trace: TraceEntry[];
  model: string;
  steps: number;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs: number;
}

export class AgentConfigError extends Error {}

const ORG_NAME = process.env.ORG_NAME ?? 'the housing society';

@Injectable()
export class AgentService {
  private readonly log = new Logger(AgentService.name);
  private google = createGoogleGenerativeAI({ apiKey: config.googleApiKey });
  /** Models that recently hit quota / overload → skip until this time. */
  private cooldownUntil = new Map<string, number>();
  /** Serialise LLM work so the free-tier rate limit is respected. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly tools: ToolsService) {}

  get configured() {
    return !!config.googleApiKey;
  }

  run(input: AgentInput): Promise<AgentOutput> {
    const job = this.chain.then(() => this.runNow(input));
    this.chain = job.catch(() => undefined);
    return job;
  }

  private async runNow(input: AgentInput): Promise<AgentOutput> {
    if (!this.configured) throw new AgentConfigError('GOOGLE_GENERATIVE_AI_API_KEY is not set. Add a free key from https://aistudio.google.com/apikey to the .env file.');
    const errors: string[] = [];
    const now = Date.now();
    // Skip models that recently ran out of quota / are unavailable, unless every model is cooling down.
    const ready = config.geminiModels.filter((m) => (this.cooldownUntil.get(m) ?? 0) <= now);
    const order = ready.length ? ready : config.geminiModels;
    for (const modelId of order) {
      try {
        return await this.runWithModel(modelId, input);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${modelId}: ${msg.slice(0, 300)}`);
        if (this.isRetryableWithNextModel(err)) {
          const cool = /quota|exhausted|no longer available|not found/i.test(msg) ? 15 * 60_000 : /high demand|overloaded|timeout|aborted/i.test(msg) ? 2 * 60_000 : 0;
          if (cool) this.cooldownUntil.set(modelId, Date.now() + cool);
          this.log.warn(`Model ${modelId} failed (${msg.slice(0, 160)})${cool ? `, skipping it for ${cool / 60_000} min` : ''}; trying next model…`);
          continue;
        }
        throw err;
      }
    }
    throw new Error(`All Gemini models failed:\n${errors.join('\n')}`);
  }

  private isRetryableWithNextModel(err: unknown) {
    const e = err as { statusCode?: number; lastError?: { statusCode?: number }; message?: string; errors?: unknown[] };
    const status = APICallError.isInstance(err) ? err.statusCode : e?.statusCode ?? e?.lastError?.statusCode;
    if (status && [400, 403, 404, 429, 500, 502, 503, 504].includes(status)) {
      // 400 only when the model itself is unknown / unsupported
      if (status === 400) return /model|not found|unsupported|not supported/i.test(e.message ?? '');
      return true;
    }
    return /quota|rate|exhausted|overloaded|high demand|unavailable|not found|no longer available|did not submit|timeout|timed out|aborted/i.test(e?.message ?? '');
  }

  private buildContent(input: AgentInput): ModelMessage[] {
    const envelope = buildMessageEnvelope({
      channel: input.channel,
      receivedAt: input.receivedAt,
      sender: input.sender,
      subject: input.subject,
      body: input.body,
      attachments: input.attachments.map((a) => ({ kind: a.kind, mimeType: a.mimeType, name: a.name })),
      thread: input.thread,
    });
    const parts: any[] = [{ type: 'text', text: envelope }];
    for (const a of input.attachments) {
      if (a.kind === 'image') parts.push({ type: 'file', data: a.data, mediaType: a.mimeType, filename: a.name ?? 'image' });
      else if (a.kind === 'audio') parts.push({ type: 'file', data: a.data, mediaType: a.mimeType, filename: a.name ?? 'voice-note' });
      else if (a.mimeType === 'application/pdf') parts.push({ type: 'file', data: a.data, mediaType: a.mimeType, filename: a.name ?? 'document.pdf' });
    }
    return [{ role: 'user', content: parts }];
  }

  private async runWithModel(modelId: string, input: AgentInput): Promise<AgentOutput> {
    const started = Date.now();
    const trace: TraceEntry[] = [];
    let currentStep = 0;
    let submitted: SubmitResult | null = null;

    const toolset: ToolSet = {};
    for (const def of this.tools.definitions()) {
      toolset[def.name] = tool({
        description: def.description,
        inputSchema: z.object(def.shape),
        execute: async (args: unknown) => {
          const t0 = Date.now();
          let output: unknown;
          try {
            output = await def.handler(args as never);
          } catch (e) {
            output = { error: e instanceof Error ? e.message : String(e) };
          }
          trace.push({ step: currentStep, name: def.name, input: args, output, durationMs: Date.now() - t0 });
          return output;
        },
      });
    }
    toolset.submit_result = tool({
      description: 'Submit the final structured result (draft records + optional follow-up question). Call exactly once, after the lookups.',
      inputSchema: SubmitResultSchema,
      execute: async (args: SubmitResult) => {
        submitted = args;
        trace.push({ step: currentStep, name: 'submit_result', input: args, output: { accepted: true }, durationMs: 0 });
        return { accepted: true, note: 'Draft submitted for human review.' };
      },
    });

    const maxSteps = Math.max(2, config.maxAgentSteps);
    const result = await generateText({
      model: this.google(modelId),
      instructions: buildSystemPrompt(ORG_NAME),
      messages: this.buildContent(input),
      tools: toolset,
      toolChoice: 'required',
      stopWhen: [hasToolCall('submit_result'), stepCountIs(maxSteps)],
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(config.llmTimeoutMs),
      ...(config.temperature !== undefined ? { temperature: config.temperature } : {}),
      prepareStep: ({ stepNumber }: { stepNumber: number }) => {
        currentStep = stepNumber + 1;
        // Last step: force the structured submission so we never end without a result.
        if (stepNumber >= maxSteps - 1) return { activeTools: ['submit_result'], toolChoice: { type: 'tool', toolName: 'submit_result' } } as any;
        return undefined;
      },
    } as any);

    if (!submitted) {
      // Fallback: the model may have produced a malformed submit_result — try to repair it.
      const calls = (result.steps ?? []).flatMap((s: any) => s.toolCalls ?? []).filter((c: any) => c.toolName === 'submit_result');
      for (const c of calls.reverse()) {
        const parsed = SubmitResultSchema.safeParse(c.input ?? c.args);
        if (parsed.success) {
          submitted = parsed.data;
          break;
        }
      }
    }
    if (!submitted) throw new Error(`Model ${modelId} did not submit a valid result after ${result.steps?.length ?? 0} steps.`);

    const usage: any = (result as any).totalUsage ?? (result as any).usage ?? {};
    return {
      result: submitted,
      trace,
      model: modelId,
      steps: result.steps?.length ?? 0,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      latencyMs: Date.now() - started,
    };
  }
}
