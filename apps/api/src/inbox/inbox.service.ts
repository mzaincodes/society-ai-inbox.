import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService, kindForMime, normalizeMime } from '../storage/storage.service';
import { AgentService, type AgentInput } from '../agent/agent.service';
import { PostprocessService } from '../agent/postprocess.service';
import { ChatService } from '../chat/chat.service';
import { CommitService } from './commit.service';
import { config } from '../config';
import { normalizePhone } from '../common/normalize';
import { availabilityText, type Availability } from '../common/replies';
import { DEPARTMENTS, missingRequired, recordTypeDef, RECORD_TYPES } from '../domain/record-types';
import type { SenderContext } from '../agent/prompt';

export interface IncomingFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

export interface CreateMessageInput {
  channel: 'chat' | 'sms' | 'email' | 'manual' | 'mcp';
  senderName?: string | null;
  senderContact?: string | null;
  subject?: string | null;
  body?: string | null;
  files?: IncomingFile[];
  conversationId?: string | null;
  receivedAt?: Date;
}

const json = (v: unknown) => v as Prisma.InputJsonValue;

@Injectable()
export class InboxService {
  private readonly log = new Logger(InboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly agent: AgentService,
    private readonly post: PostprocessService,
    private readonly chat: ChatService,
    private readonly commitSvc: CommitService,
  ) {}

  // ───────────────────────── ingestion ─────────────────────────

  async saveAttachments(files: IncomingFile[] = [], inboxMessageId?: string) {
    const out = [];
    for (const f of files) {
      const mime = normalizeMime(f.mimetype, f.originalname);
      const stored = await this.storage.save(f.buffer, f.originalname, mime);
      out.push(
        await this.prisma.attachment.create({
          data: { inboxMessageId, kind: kindForMime(mime, f.originalname), mimeType: mime, path: stored.path, size: stored.size, sha256: stored.sha256, originalName: f.originalname },
        }),
      );
    }
    return out;
  }

  async create(input: CreateMessageInput, opts: { process?: boolean } = {}) {
    if (!input.body?.trim() && !input.files?.length) throw new BadRequestException('A message needs text or an attachment.');
    const msg = await this.prisma.inboxMessage.create({
      data: {
        channel: input.channel,
        senderName: input.senderName,
        senderContact: input.senderContact,
        subject: input.subject,
        body: input.body,
        conversationId: input.conversationId,
        receivedAt: input.receivedAt ?? new Date(),
      },
    });
    await this.saveAttachments(input.files, msg.id);
    if (opts.process !== false) this.enqueue(msg.id);
    return msg;
  }

  /** Fire-and-forget processing (the agent itself serialises LLM calls). */
  enqueue(id: string) {
    this.process(id).catch((e) => this.log.error(`Processing ${id} failed: ${e?.message ?? e}`));
  }

  // ───────────────────────── chat bridge ─────────────────────────

  async chatInbound(conversationId: string, text: string | undefined, file?: IncomingFile) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) throw new NotFoundException('Conversation not found');
    if (!text?.trim() && !file) throw new BadRequestException('Empty message');

    const [attachment] = file ? await this.saveAttachments([file]) : [];
    const kind = attachment ? attachment.kind : 'text';

    // Is this a reply to an open follow-up question in this conversation?
    const open = await this.prisma.inboxMessage.findFirst({
      where: { conversationId, status: 'needs_info', updatedAt: { gte: new Date(Date.now() - 48 * 3600_000) } },
      orderBy: { updatedAt: 'desc' },
      include: { followUps: { where: { status: 'open' } } },
    });

    const chatMsg = await this.prisma.chatMessage.create({
      data: { conversationId, direction: 'inbound', kind, text: text?.trim() || null, attachmentId: attachment?.id, inboxMessageId: open?.id },
    });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });

    if (open) {
      if (attachment) await this.prisma.attachment.update({ where: { id: attachment.id }, data: { inboxMessageId: open.id } });
      await this.prisma.followUp.updateMany({
        where: { inboxMessageId: open.id, status: 'open' },
        data: { status: 'answered', answerText: text?.trim() || `(sent ${kind})`, answeredBy: 'sender', answeredAt: new Date() },
      });
      await this.prisma.inboxMessage.update({ where: { id: open.id }, data: { status: 'processing' } });
      this.enqueue(open.id);
      return { chatMessage: chatMsg, inboxMessageId: open.id, isReply: true };
    }

    const msg = await this.prisma.inboxMessage.create({
      data: { channel: 'chat', senderName: conv.senderName, senderContact: conv.senderPhone, body: text?.trim() || null, conversationId },
    });
    if (attachment) await this.prisma.attachment.update({ where: { id: attachment.id }, data: { inboxMessageId: msg.id } });
    await this.prisma.chatMessage.update({ where: { id: chatMsg.id }, data: { inboxMessageId: msg.id } });
    this.enqueue(msg.id);
    return { chatMessage: chatMsg, inboxMessageId: msg.id, isReply: false };
  }

  // ───────────────────────── processing ─────────────────────────

  async senderContext(msg: { senderName: string | null; senderContact: string | null; conversationId: string | null }): Promise<SenderContext> {
    const phone = normalizePhone(msg.senderContact);
    const conv = msg.conversationId ? await this.prisma.conversation.findUnique({ where: { id: msg.conversationId } }) : null;
    const person = phone ? await this.prisma.person.findUnique({ where: { phone }, include: { ownerships: { where: { toDate: null } } } }) : null;
    const dealer = phone ? await this.prisma.dealer.findFirst({ where: { phone } }) : null;
    return {
      name: msg.senderName,
      contact: msg.senderContact,
      role: conv?.senderRole ?? (dealer ? 'dealer' : person ? 'resident' : null),
      knownPerson: person ? { name: person.name, plots: person.ownerships.map((o) => o.plotId) } : null,
      dealer: dealer ? { name: dealer.name, agents: dealer.agents } : null,
    };
  }

  async buildAgentInput(id: string): Promise<{ input: AgentInput; rawText: string; sender: SenderContext; receivedAt: Date; channel: string }> {
    const msg = await this.prisma.inboxMessage.findUniqueOrThrow({
      where: { id },
      include: { attachments: { orderBy: { createdAt: 'asc' } }, followUps: { orderBy: { createdAt: 'asc' } }, chatMessages: { orderBy: { createdAt: 'asc' }, include: { attachment: true } } },
    });
    const sender = await this.senderContext(msg);
    const attachments: AgentInput['attachments'] = [];
    for (const a of msg.attachments) {
      if (a.kind === 'file' && a.mimeType !== 'application/pdf') continue;
      attachments.push({ kind: a.kind as 'audio' | 'image' | 'file', mimeType: a.mimeType, name: a.originalName, data: await this.storage.read(a.path) });
    }

    // Thread: follow-up questions and the answers that came back (chat replies or staff answers).
    const thread: { direction: string; text: string; at: Date }[] = [];
    if (msg.followUps.length) {
      const firstChatId = msg.chatMessages[0]?.id;
      for (const c of msg.chatMessages) {
        if (c.id === firstChatId && c.direction === 'inbound') continue; // the original message itself
        thread.push({ direction: c.direction, text: c.text ?? (c.attachment ? `(sent ${c.attachment.kind} attachment — included below)` : ''), at: c.createdAt });
      }
      for (const f of msg.followUps) {
        if (f.deliveredVia === 'dashboard') {
          thread.push({ direction: 'outbound', text: f.question, at: f.createdAt });
          if (f.answerText) thread.push({ direction: 'inbound', text: `${f.answerText} (answered by staff: ${f.answeredBy})`, at: f.answeredAt ?? f.createdAt });
        }
      }
      thread.sort((a, b) => a.at.getTime() - b.at.getTime());
    }

    const input: AgentInput = { channel: msg.channel, receivedAt: msg.receivedAt, sender, subject: msg.subject, body: msg.body, attachments, thread };
    const rawText = [msg.subject, msg.body, ...thread.filter((t) => t.direction === 'inbound').map((t) => t.text)].filter(Boolean).join('\n');
    return { input, rawText, sender, receivedAt: msg.receivedAt, channel: msg.channel };
  }

  async process(id: string) {
    const msg = await this.prisma.inboxMessage.findUnique({ where: { id }, include: { conversation: true } });
    if (!msg) return;
    await this.prisma.inboxMessage.update({ where: { id }, data: { status: 'processing', error: null } });
    const run = await this.prisma.agentRun.create({ data: { inboxMessageId: id, model: config.geminiModels[0] ?? 'gemini', promptVersion: config.promptVersion } });

    try {
      const { input, rawText, sender, receivedAt, channel } = await this.buildAgentInput(id);
      const out = await this.agent.run(input);
      const post = await this.post.build(out.result, { channel, receivedAt, sender, rawText: [rawText, out.result.transcript, out.result.imageText].filter(Boolean).join('\n') });

      await this.prisma.$transaction(async (tx) => {
        await tx.agentRun.update({
          where: { id: run.id },
          data: { model: out.model, status: 'succeeded', steps: out.steps, inputTokens: out.inputTokens, outputTokens: out.outputTokens, latencyMs: out.latencyMs, rawOutput: json(out.result), finishedAt: new Date() },
        });
        if (out.trace.length) {
          await tx.toolCall.createMany({ data: out.trace.map((t) => ({ runId: run.id, step: t.step, name: t.name, input: json(t.input ?? {}), output: json(t.output ?? null), durationMs: t.durationMs })) });
        }
        // supersede earlier unapproved drafts of this message (re-run after a follow-up answer)
        await tx.proposedRecord.updateMany({ where: { inboxMessageId: id, status: { in: ['draft', 'needs_info'] } }, data: { status: 'superseded' } });
        for (const d of post.drafts) {
          await tx.proposedRecord.create({
            data: {
              inboxMessageId: id,
              runId: run.id,
              department: d.department,
              recordType: d.recordType,
              data: json(d.data),
              originalData: json(d.data),
              confidence: d.confidence,
              evidence: json(d.evidence),
              checks: json(d.checks),
              flags: json(d.flags),
              missingFields: json(d.missingFields),
              status: d.missingFields.length ? 'needs_info' : 'draft',
            },
          });
        }
        // attachment text for the UI
        const atts = await tx.attachment.findMany({ where: { inboxMessageId: id } });
        for (const a of atts) {
          const text = a.kind === 'audio' ? out.result.transcript : a.kind === 'image' ? out.result.imageText : null;
          if (text && !a.extractedText) await tx.attachment.update({ where: { id: a.id }, data: { extractedText: text } });
        }
      });

      let status = post.drafts.length ? 'needs_review' : 'completed';
      // plot availability found in the DB for an enquiry; never answered for a flagged message
      const availability = post.injection.detected ? undefined : post.drafts.find((d) => d.availability)?.availability;
      if (post.followUp) {
        status = 'needs_info';
        const viaChat = !!msg.conversationId;
        await this.prisma.followUp.updateMany({ where: { inboxMessageId: id, status: 'open' }, data: { status: 'closed' } });
        await this.prisma.followUp.create({ data: { inboxMessageId: id, question: post.followUp.question, missingFields: json(post.followUp.missingFields), deliveredVia: viaChat ? 'chat' : 'dashboard' } });
        if (viaChat) {
          if (availability) await this.chat.sendOutbound(msg.conversationId!, availabilityText(availability, out.result.language !== 'english'), id, 'system');
          await this.chat.sendOutbound(msg.conversationId!, post.followUp.question, id);
        }
      } else if (msg.conversationId) {
        await this.chat.sendOutbound(msg.conversationId, this.ackText(out.result.language, post.drafts.map((d) => d.department), out.result.noActionReason, post.injection.detected, availability), id, 'system');
      }

      await this.prisma.inboxMessage.update({
        where: { id },
        data: {
          status,
          language: out.result.language,
          summary: out.result.summary,
          transcript: out.result.transcript ?? undefined,
          imageText: out.result.imageText ?? undefined,
          injectionDetected: post.injection.detected,
          flags: json([...post.messageFlags, ...post.injection.notes.map((n) => `injection: ${n}`)]),
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.prisma.agentRun.update({ where: { id: run.id }, data: { status: 'failed', error: message.slice(0, 2000), finishedAt: new Date() } });
      await this.prisma.inboxMessage.update({ where: { id }, data: { status: 'failed', error: message.slice(0, 2000) } });
      if (msg.conversationId) {
        await this.chat.sendOutbound(msg.conversationId, 'Message received. Our team will review it shortly.', id, 'system');
      }
      throw err;
    }
  }

  ackText(language: string, departments: string[], noActionReason?: string, injection?: boolean, availability?: Availability) {
    const urdu = language !== 'english';
    const label = (k: string) => DEPARTMENTS.find((d) => d.key === k)?.label ?? k;
    const labels = [...new Set(departments)].map(label);
    if (availability) {
      // answer the enquiry from the DB; mention any other department the message also went to
      const others = [...new Set(departments.filter((k) => k !== 'marketing'))].map(label);
      const text = availabilityText(availability, urdu);
      if (!others.length) return text;
      return `${text} ${urdu ? `Aap ki doosri request ${others.join(' aur ')} ko bhej di gayi hai.` : `Your other request has been sent to ${others.join(' and ')}.`}`;
    }
    if (!labels.length) {
      if (injection) return urdu ? 'Aap ka message mil gaya hai. Hamara staff is ko dekh lega.' : 'Your message has been received and will be reviewed by our staff.';
      return urdu ? 'Shukriya! Hum aap ki kya madad kar sakte hain? Plot number aur apni request likh dein.' : 'Thank you! How can we help? Please share your plot number and request.';
    }
    return urdu
      ? `Shukriya! Aap ki request ${labels.join(' aur ')} ko bhej di gayi hai. Staff confirm kar ke aap ko update karega.`
      : `Thank you! Your request has been sent to ${labels.join(' and ')}. Our staff will confirm and update you.`;
  }

  // ───────────────────────── queries ─────────────────────────

  async list(q: { status?: string; department?: string; channel?: string; search?: string; take?: number }) {
    const where: Prisma.InboxMessageWhereInput = {};
    if (q.status) where.status = q.status === 'open' ? { in: ['needs_review', 'needs_info', 'processing', 'failed'] } : q.status;
    if (q.channel) where.channel = q.channel;
    if (q.department) where.proposals = { some: { department: q.department, status: { not: 'superseded' } } };
    if (q.search) {
      where.OR = [
        { body: { contains: q.search, mode: 'insensitive' } },
        { senderName: { contains: q.search, mode: 'insensitive' } },
        { summary: { contains: q.search, mode: 'insensitive' } },
        { transcript: { contains: q.search, mode: 'insensitive' } },
        { senderContact: { contains: q.search, mode: 'insensitive' } },
      ];
    }
    const rows = await this.prisma.inboxMessage.findMany({
      where,
      orderBy: { receivedAt: 'desc' },
      take: Math.min(q.take ?? 100, 300),
      include: {
        attachments: { select: { id: true, kind: true, mimeType: true } },
        proposals: { where: { status: { not: 'superseded' } }, select: { id: true, department: true, recordType: true, status: true, confidence: true } },
        followUps: { where: { status: 'open' }, select: { id: true } },
      },
    });
    return rows;
  }

  async stats() {
    const [byStatus, byDept, today] = await Promise.all([
      this.prisma.inboxMessage.groupBy({ by: ['status'], _count: true }),
      this.prisma.proposedRecord.groupBy({ by: ['department', 'status'], where: { status: { not: 'superseded' } }, _count: true }),
      this.prisma.proposedRecord.count({ where: { status: 'approved', reviewedAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } } }),
    ]);
    const s = Object.fromEntries(byStatus.map((r) => [r.status, r._count]));
    const departments = DEPARTMENTS.map((d) => ({
      ...d,
      pending: byDept.filter((r) => r.department === d.key && ['draft', 'needs_info'].includes(r.status)).reduce((a, r) => a + r._count, 0),
      approved: byDept.filter((r) => r.department === d.key && r.status === 'approved').reduce((a, r) => a + r._count, 0),
    }));
    const injections = await this.prisma.inboxMessage.count({ where: { injectionDetected: true } });
    return { status: s, approvedToday: today, departments, injections, total: byStatus.reduce((a, r) => a + r._count, 0), aiConfigured: this.agent.configured, models: config.geminiModels };
  }

  async detail(id: string) {
    const msg = await this.prisma.inboxMessage.findUnique({
      where: { id },
      include: {
        attachments: { orderBy: { createdAt: 'asc' } },
        proposals: { orderBy: [{ createdAt: 'asc' }] },
        followUps: { orderBy: { createdAt: 'asc' } },
        runs: { orderBy: { startedAt: 'desc' }, include: { toolCalls: { orderBy: [{ step: 'asc' }, { createdAt: 'asc' }] } } },
        conversation: true,
        chatMessages: { orderBy: { createdAt: 'asc' }, include: { attachment: true } },
      },
    });
    if (!msg) throw new NotFoundException('Message not found');
    const audit = await this.prisma.auditLog.findMany({ where: { OR: [{ entityId: id }, { entityId: { in: msg.proposals.map((p) => p.id) } }] }, orderBy: { createdAt: 'desc' }, include: { user: { select: { name: true } } } });
    return { ...msg, audit };
  }

  // ───────────────────────── review actions ─────────────────────────

  async reprocess(id: string, userId?: string) {
    await this.prisma.inboxMessage.findUniqueOrThrow({ where: { id } });
    await this.prisma.inboxMessage.update({ where: { id }, data: { status: 'processing' } });
    await this.audit(userId, 'reprocess', 'InboxMessage', id);
    this.enqueue(id);
    return { ok: true };
  }

  async answerFollowUp(id: string, answer: string, user: { id: string; name: string }) {
    if (!answer?.trim()) throw new BadRequestException('Answer is required');
    const msg = await this.prisma.inboxMessage.findUniqueOrThrow({ where: { id }, include: { followUps: { where: { status: 'open' } } } });
    if (!msg.followUps.length) throw new BadRequestException('There is no open follow-up question on this message.');
    await this.prisma.followUp.updateMany({ where: { inboxMessageId: id, status: 'open' }, data: { status: 'answered', answerText: answer.trim(), answeredBy: user.name, answeredAt: new Date(), deliveredVia: 'dashboard' } });
    await this.audit(user.id, 'answer_follow_up', 'InboxMessage', id, null, { answer });
    await this.prisma.inboxMessage.update({ where: { id }, data: { status: 'processing' } });
    this.enqueue(id);
    return { ok: true };
  }

  async updateProposal(pid: string, patch: { data?: Record<string, any>; recordType?: string }, userId: string) {
    const p = await this.prisma.proposedRecord.findUnique({ where: { id: pid } });
    if (!p) throw new NotFoundException('Record not found');
    if (['approved', 'rejected', 'superseded'].includes(p.status)) throw new BadRequestException(`Record is already ${p.status}.`);
    let recordType = p.recordType;
    let department = p.department;
    if (patch.recordType && patch.recordType !== p.recordType) {
      const def = recordTypeDef(patch.recordType);
      if (!def) throw new BadRequestException('Unknown record type');
      recordType = def.key;
      department = def.department;
    }
    const data = { ...(p.data as Record<string, any>), ...(patch.data ?? {}) };
    const missing = missingRequired(recordType, data);
    const updated = await this.prisma.proposedRecord.update({
      where: { id: pid },
      data: { data: json(data), recordType, department, missingFields: json(missing), status: missing.length ? 'needs_info' : 'draft' },
    });
    await this.audit(userId, recordType !== p.recordType ? 'reassign' : 'edit', 'ProposedRecord', pid, { recordType: p.recordType, data: p.data }, { recordType, data });
    return updated;
  }

  async approve(pid: string, body: { data?: Record<string, any> }, user: { id: string; name: string }) {
    const p = await this.prisma.proposedRecord.findUnique({ where: { id: pid }, include: { inboxMessage: true } });
    if (!p) throw new NotFoundException('Record not found');
    if (p.status === 'approved') throw new BadRequestException('Already approved.');
    if (['rejected', 'superseded'].includes(p.status)) throw new BadRequestException(`Record is ${p.status}.`);
    const finalData = { ...(p.data as Record<string, any>), ...(body.data ?? {}) };
    const { committedId, data } = await this.commitSvc.commit(p, finalData, user.id, async (tx, committedId, data) => {
      // guard against a double click / two staff approving at once: only a still-open draft can be approved
      const res = await tx.proposedRecord.updateMany({
        where: { id: pid, status: { in: ['draft', 'needs_info'] } },
        data: { status: 'approved', data: json(data), committedId, reviewedById: user.id, reviewedAt: new Date(), missingFields: json([]) },
      });
      if (res.count !== 1) throw new BadRequestException('This record was already decided by someone else.');
      await tx.auditLog.create({ data: { userId: user.id, action: 'approve', entityType: 'ProposedRecord', entityId: pid, before: p.originalData === null ? Prisma.JsonNull : json(p.originalData), after: json(data) } });
    });
    await this.refreshStatus(p.inboxMessageId);
    if (p.inboxMessage.conversationId) {
      const label = (RECORD_TYPES as any)[p.recordType]?.label ?? p.recordType;
      const urdu = p.inboxMessage.language && p.inboxMessage.language !== 'english';
      const ref = data.plotId ? ` (${data.plotId})` : '';
      await this.chat.sendOutbound(
        p.inboxMessage.conversationId,
        urdu ? `Confirmed: aap ki ${label}${ref} approve ho gayi hai. Shukriya!` : `Confirmed: your ${label}${ref} has been approved. Thank you!`,
        p.inboxMessageId,
        'system',
      );
    }
    return { ok: true, committedId };
  }

  async reject(pid: string, reason: string, user: { id: string }) {
    const p = await this.prisma.proposedRecord.findUnique({ where: { id: pid } });
    if (!p) throw new NotFoundException('Record not found');
    if (p.status === 'approved') throw new BadRequestException('Already approved.');
    await this.prisma.proposedRecord.update({ where: { id: pid }, data: { status: 'rejected', rejectReason: reason || 'Rejected', reviewedById: user.id, reviewedAt: new Date() } });
    await this.audit(user.id, 'reject', 'ProposedRecord', pid, null, { reason });
    await this.refreshStatus(p.inboxMessageId);
    return { ok: true };
  }

  async refreshStatus(messageId: string) {
    const props = await this.prisma.proposedRecord.findMany({ where: { inboxMessageId: messageId, status: { not: 'superseded' } } });
    const pending = props.some((p) => ['draft', 'needs_info'].includes(p.status));
    // once staff has decided every record, an unanswered follow-up is no longer needed
    if (props.length && !pending) await this.prisma.followUp.updateMany({ where: { inboxMessageId: messageId, status: 'open' }, data: { status: 'closed' } });
    const open = await this.prisma.followUp.count({ where: { inboxMessageId: messageId, status: 'open' } });
    let status = 'completed';
    if (open) status = 'needs_info';
    else if (props.some((p) => ['draft', 'needs_info'].includes(p.status))) status = 'needs_review';
    else if (props.length && props.every((p) => p.status === 'rejected')) status = 'rejected';
    await this.prisma.inboxMessage.update({ where: { id: messageId }, data: { status } });
  }

  async audit(userId: string | undefined, action: string, entityType: string, entityId: string, before?: unknown, after?: unknown) {
    await this.prisma.auditLog.create({
      data: { userId: userId ?? null, action, entityType, entityId, before: before === undefined || before === null ? Prisma.JsonNull : json(before), after: after === undefined || after === null ? Prisma.JsonNull : json(after) },
    });
  }
}
