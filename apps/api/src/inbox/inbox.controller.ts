import { Body, Controller, Get, Param, Patch, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { AuthGuard, CurrentUser, type AuthUser } from '../auth/auth';
import { InboxService } from './inbox.service';
import { parseEml } from './eml';

const UPLOAD_LIMIT = { limits: { fileSize: 20 * 1024 * 1024 } };

@Controller()
@UseGuards(AuthGuard)
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get('inbox')
  list(@Query() q: { status?: string; department?: string; channel?: string; q?: string }) {
    return this.inbox.list({ status: q.status, department: q.department, channel: q.channel, search: q.q });
  }

  @Get('inbox/stats')
  stats() {
    return this.inbox.stats();
  }

  @Get('inbox/:id')
  detail(@Param('id') id: string) {
    return this.inbox.detail(id);
  }

  /** Manual intake for other channels: pasted bank SMS, email (text or .eml), or a manual note with attachments. */
  @Post('inbox')
  @UseInterceptors(FilesInterceptor('files', 5, UPLOAD_LIMIT))
  async create(
    @Body() body: { channel?: string; senderName?: string; senderContact?: string; subject?: string; body?: string },
    @UploadedFiles() files: Express.Multer.File[] = [],
  ) {
    const channel = (['sms', 'email', 'manual'].includes(body.channel ?? '') ? body.channel : 'manual') as 'sms' | 'email' | 'manual';
    let { subject, senderName, senderContact } = body;
    let text = body.body;
    const rest: Express.Multer.File[] = [];
    for (const f of files) {
      if (/\.eml$/i.test(f.originalname) || f.mimetype === 'message/rfc822') {
        const eml = parseEml(f.buffer.toString('utf8'));
        subject = subject || eml.subject;
        senderContact = senderContact || eml.fromEmail;
        senderName = senderName || eml.fromName;
        text = [text, eml.text].filter(Boolean).join('\n\n');
        rest.push(...eml.attachments.map((a) => ({ ...f, buffer: a.buffer, originalname: a.filename, mimetype: a.mimeType }) as Express.Multer.File));
      } else rest.push(f);
    }
    return this.inbox.create({ channel: channel === 'manual' && files.some((f) => /\.eml$/i.test(f.originalname)) ? 'email' : channel, senderName, senderContact, subject, body: text, files: rest });
  }

  @Post('inbox/:id/reprocess')
  reprocess(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.inbox.reprocess(id, user.id);
  }

  @Post('inbox/:id/follow-up-answer')
  answer(@Param('id') id: string, @Body() body: { answer: string }, @CurrentUser() user: AuthUser) {
    return this.inbox.answerFollowUp(id, body.answer, user);
  }

  @Patch('proposals/:id')
  update(@Param('id') id: string, @Body() body: { data?: Record<string, unknown>; recordType?: string }, @CurrentUser() user: AuthUser) {
    return this.inbox.updateProposal(id, body, user.id);
  }

  @Post('proposals/:id/approve')
  approve(@Param('id') id: string, @Body() body: { data?: Record<string, unknown> }, @CurrentUser() user: AuthUser) {
    return this.inbox.approve(id, body ?? {}, user);
  }

  @Post('proposals/:id/reject')
  reject(@Param('id') id: string, @Body() body: { reason?: string }, @CurrentUser() user: AuthUser) {
    return this.inbox.reject(id, body?.reason ?? '', user);
  }
}
