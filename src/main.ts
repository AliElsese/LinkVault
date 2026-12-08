import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { AppModule } from './app.module.js';

let cachedServerPromise: Promise<Express> | null = null;

async function createApp() {
  const app = await NestFactory.create(AppModule);

  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  return app;
}

function getServer(): Promise<Express> {
  if (!cachedServerPromise) {
    cachedServerPromise = (async () => {
      const app = await createApp();
      await app.init();
      return app.getHttpAdapter().getInstance() as Express;
    })().catch((err) => {
      cachedServerPromise = null;
      throw err;
    });
  }
  return cachedServerPromise;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const server = await getServer();
  server(req, res);
}

if (!process.env.VERCEL) {
  const app = await createApp();
  await app.listen(process.env.PORT ?? 3000);
}
