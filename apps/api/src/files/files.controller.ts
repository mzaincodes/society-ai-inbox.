import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

/** Serves stored attachments (voice notes, images). IDs are unguessable cuids. Supports HTTP Range for audio seeking. */
@Controller('files')
export class FilesController {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  @Get(':id')
  async get(@Param('id') id: string, @Res() res: Response) {
    const a = await this.prisma.attachment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    res.setHeader('Content-Type', a.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(this.storage.absolute(a.path), { headers: { 'Content-Type': a.mimeType } }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  }
}
