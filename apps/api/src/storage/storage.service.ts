import { Global, Injectable, Module } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { config } from '../config';

export interface StoredFile {
  path: string;
  size: number;
  sha256: string;
}

@Injectable()
export class StorageService {
  private root = path.resolve(config.uploadDir);

  async save(buffer: Buffer, originalName = 'file', mimeType = 'application/octet-stream'): Promise<StoredFile> {
    await fs.mkdir(this.root, { recursive: true });
    const ext = path.extname(originalName) || extFor(mimeType);
    const name = `${new Date().toISOString().slice(0, 10)}-${randomUUID()}${ext}`;
    const full = path.join(this.root, name);
    await fs.writeFile(full, buffer);
    return { path: name, size: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') };
  }

  async read(relPath: string): Promise<Buffer> {
    const full = path.join(this.root, path.basename(relPath));
    return fs.readFile(full);
  }

  absolute(relPath: string) {
    return path.join(this.root, path.basename(relPath));
  }
}

function extFor(mime: string) {
  const map: Record<string, string> = {
    'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a',
    'audio/webm': '.webm', 'audio/aac': '.aac', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
    'message/rfc822': '.eml',
  };
  return map[mime] ?? '';
}

export function kindForMime(mime: string, name = ''): 'audio' | 'image' | 'file' {
  if (mime.startsWith('audio/') || /\.(ogg|opus|mp3|m4a|wav|aac|webm|flac)$/i.test(name)) return 'audio';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|heic|gif)$/i.test(name)) return 'image';
  return 'file';
}

/** Gemini-friendly MIME type for audio (WhatsApp .opus is ogg). */
export function normalizeMime(mime: string, name = ''): string {
  const n = name.toLowerCase();
  if (n.endsWith('.opus') || n.endsWith('.ogg')) return 'audio/ogg';
  if (n.endsWith('.m4a')) return 'audio/mp4';
  if (n.endsWith('.mp3')) return 'audio/mpeg';
  if (n.endsWith('.wav')) return 'audio/wav';
  if (mime === 'audio/x-wav') return 'audio/wav';
  if (mime === 'image/jpg') return 'image/jpeg';
  return mime || 'application/octet-stream';
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
