import { BadRequestException, Body, Controller, Get, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ChatService } from './chat.service';
import { InboxService } from '../inbox/inbox.service';

/**
 * Public endpoints used by the separate chatbox app (the WhatsApp stand-in).
 * Senders are simulated personas; no staff login is required here.
 */
@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService, private readonly inbox: InboxService) {}

  @Get('conversations')
  list() {
    return this.chat.listConversations();
  }

  @Post('conversations')
  create(@Body() body: { senderName?: string; senderPhone?: string; senderRole?: string }) {
    if (!body.senderName?.trim() || !body.senderPhone?.trim()) throw new BadRequestException('Name and phone are required');
    return this.chat.createConversation({ senderName: body.senderName.trim(), senderPhone: body.senderPhone, senderRole: body.senderRole });
  }

  @Get('conversations/:id/messages')
  messages(@Param('id') id: string, @Query('after') after?: string) {
    return this.chat.messages(id, after);
  }

  @Post('conversations/:id/messages')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  send(@Param('id') id: string, @Body() body: { text?: string }, @UploadedFile() file?: Express.Multer.File) {
    return this.inbox.chatInbound(id, body.text, file ? { buffer: file.buffer, originalname: file.originalname, mimetype: file.mimetype } : undefined);
  }
}
