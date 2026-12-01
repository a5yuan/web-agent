import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { EvalRunner, renderMarkdown } from '../src/eval/runner';
import type { Category } from '../src/eval/eval.types';
import { assertSiteUp, loadSite, siteSummary } from '../src/sites/site-config';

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

  // --site <name|path>：读该站点的 tasksFile 与观察预算
  const siteArg = arg('site');
  let siteTasksFile: string | undefined;
  if (siteArg) {
    try {
      const site = await loadSite(siteArg);
      await assertSiteUp(site);
      console.log(siteSummary(site));
      siteTasksFile = site.tasksFile;
      if (site.observation?.maxChars) process.env.OBS_MAX_CHARS = String(site.observation.maxChars);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(2);
    }
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const runner = app.get(EvalRunner);

  const report = await runner.run({
    file: arg('file') ?? siteTasksFile ?? 'evals/tasks.json',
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
