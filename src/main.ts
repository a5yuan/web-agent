import 'reflect-metadata';
import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = Number(process.env.PORT ?? 3100);
  await app.listen(port);
  new Logger('bootstrap').log(`web-agent listening on http://localhost:${port}`);
}

void bootstrap();
