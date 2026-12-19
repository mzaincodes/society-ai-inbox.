import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { config } from './config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: true });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: true, credentials: true });
  app.useBodyParser('json', { limit: '5mb' });
  app.enableShutdownHooks();
  // No host = IPv6 + IPv4 where available (Railway's private network is IPv6); HOST overrides.
  await (process.env.HOST ? app.listen(config.port, process.env.HOST) : app.listen(config.port));
  const log = new Logger('Bootstrap');
  log.log(`API listening on http://localhost:${config.port}/api`);
  log.log(`MCP (Streamable HTTP) at http://localhost:${config.port}/api/mcp`);
  if (!config.googleApiKey) log.warn('GOOGLE_GENERATIVE_AI_API_KEY is not set — messages will be stored but not processed by the AI.');
  else log.log(`Gemini models: ${config.geminiModels.join(' → ')}`);
}
bootstrap();
