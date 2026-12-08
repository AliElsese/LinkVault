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
  await new Promise<void>((resolve, reject) => {
    res.on('finish', resolve);
    res.on('close', resolve);
    res.on('error', reject);
    server(req, res);
  });
}

if (!process.env.VERCEL) {
  void (async () => {
    const app = await createApp();
    await app.listen(process.env.PORT ?? 3000);
  })();
}
