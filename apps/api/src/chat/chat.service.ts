import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { normalizePhone } from '../common/normalize';

/** Low-level chat persistence (the WhatsApp-style simulator). */
@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  listConversations() {
    return this.prisma.conversation.findMany({
      orderBy: { updatedAt: 'desc' },
      include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
  }

  async createConversation(input: { senderName: string; senderPhone: string; senderRole?: string }) {
    const phone = normalizePhone(input.senderPhone) ?? input.senderPhone.trim();
    return this.prisma.conversation.upsert({
      where: { senderPhone: phone },
      update: { senderName: input.senderName, senderRole: input.senderRole ?? 'public' },
      create: { senderName: input.senderName, senderPhone: phone, senderRole: input.senderRole ?? 'public' },
    });
  }

  messages(conversationId: string, after?: string) {
    return this.prisma.chatMessage.findMany({
      where: { conversationId, ...(after ? { createdAt: { gt: new Date(after) } } : {}) },
      orderBy: { createdAt: 'asc' },
      include: { attachment: true, inboxMessage: { select: { id: true, status: true, transcript: true } } },
    });
  }

  async sendOutbound(conversationId: string, text: string, inboxMessageId?: string, kind = 'text') {
    const msg = await this.prisma.chatMessage.create({ data: { conversationId, direction: 'outbound', kind, text, inboxMessageId } });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    return msg;
  }
}
