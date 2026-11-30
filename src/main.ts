import 'reflect-metadata';
import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useStaticAssets(join(process.cwd(), 'public'));
  app.enableCors({ origin: true });

  // 可选口令：只挡写操作（烧 token 的那些）。读接口和截图保持开放，方便直接分享链接
  const accessKey = process.env.ACCESS_KEY;
  if (accessKey) {
    app.use((req: any, res: any, next: () => void) => {
      if (req.method !== 'POST') return next();
      const given = req.headers['x-access-key'] ?? req.query?.key;
      if (given === accessKey) return next();
      res.status(401).json({ error: 'invalid access key' });
    });
  }

  const port = Number(process.env.PORT ?? 3100);
  await app.listen(port, '0.0.0.0');
  new Logger('bootstrap').log(`web-agent listening on http://localhost:${port}`);
}

void bootstrap();
