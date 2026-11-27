import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { EvalRunner, renderMarkdown } from '../src/eval/runner';
import type { Category } from '../src/eval/eval.types';

/**
 * 用法：
 *   npm run eval                              # 全量 20 条
 *   npm run eval -- --category extract        # 只跑一类
 *   npm run eval -- --limit 4                 # 先跑 4 条试水
 *   npm run eval -- --ids nav-01-home,ext-01-total
 */
async function main() {
  const argv = process.argv.slice(2);
  const arg = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const runner = app.get(EvalRunner);

  const report = await runner.run({
    file: arg('file') ?? 'evals/tasks.json',
    limit: arg('limit') ? Number(arg('limit')) : undefined,
    category: arg('category') as Category | undefined,
    ids: arg('ids')?.split(',').map((s) => s.trim()),
  });

  console.log(renderMarkdown(report));
  await app.close();
  process.exit(report.passed === report.total ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
