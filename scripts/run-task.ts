import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { AgentLoop } from '../src/agent/agent-loop';

/**
 * D2 入口：给一句任务，让模型自己决定每一步。
 * 用法：npm run task -- "在 books.toscrape.com 首页找出价格最低的书名和价格"
 */
async function main() {
  const task = process.argv.slice(2).join(' ').trim();
  if (!task) {
    console.error('用法: npm run task -- "<任务描述>"');
    process.exit(2);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const loop = app.get(AgentLoop);

  const run = await loop.run(task);
  console.log('\n=== 任务结果 ===');
  console.log(`判定:   ${run.verdict.toUpperCase()} (${run.reason})`);
  console.log(`步数:   ${run.stepCount}`);
  console.log(`耗时:   ${run.totalMs}ms`);
  console.log(`tokens: in ${run.usage.prompt} / out ${run.usage.completion} / cached ${run.usage.cached} (${run.usage.calls} 次调用)`);
  console.log(`trace:  ${run.dir}`);
  console.log(`回答:   ${run.answer || '(无)'}`);

  await app.close();
  process.exit(run.verdict === 'passed' ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
