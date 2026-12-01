import 'reflect-metadata';
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { AgentLoop } from '../src/agent/agent-loop';
import { BrowserService } from '../src/browser/browser.service';
import type { Assertion, CheckResult } from '../src/eval/eval.types';
import { Verifier } from '../src/eval/verifier';
import { TraceService } from '../src/trace/trace.service';
import { assertSiteUp, loadSite, siteSummary, type SiteConfig } from '../src/sites/site-config';

/**
 * D2 入口：给一句任务，让模型自己决定每一步。
 * 用法：
 *   npm run task -- "在 books.toscrape.com 首页找出价格最低的书名和价格"
 *   npm run task -- "<任务描述>" path/to/assertions.json
 *
 * 最后一个参数以 .json 结尾、且前面还有任务文本时视为断言文件，它前面的参数 join 成任务。
 * 两条排除规则，都是为了不让任务文本被误吞：
 * 1. 形如 http://…/data.json 的 URL 是任务内容，不是文件路径。
 * 2. 整句任务被引号包住时只有一个参数，那个参数就是任务。
 * 路径写错仍走 readFile 失败、退出码 2，不会静默少跑断言。
 * 断言文件格式（二选一，结构同 evals/tasks.json 单个 task 的 assertions）：
 *   [ { "kind": "urlMatches", "pattern": "/catalogue" } ]
 *   { "assertions": [ ... ] }
 * 有断言时以断言判定成败，没有时才回落到模型自报的 verdict。
 */
async function main() {
  const argv = process.argv.slice(2);

  // --site <name|path>：从参数里摘出来，剩下的才是任务文本
  const siteIdx = argv.indexOf('--site');
  const siteArg = siteIdx >= 0 ? argv.splice(siteIdx, 2)[1] : undefined;

  const last = argv[argv.length - 1];
  const looksLikePath = last?.endsWith('.json') && !/^[a-z]+:\/\//i.test(last) && argv.length > 1;
  const assertionFile = looksLikePath ? argv.pop() : undefined;
  const task = argv.join(' ').trim();
  if (!task) {
    console.error('用法: npm run task -- "<任务描述>" [assertions.json] [--site <站点名>]');
    process.exit(2);
  }

  let site: SiteConfig | undefined;
  if (siteArg) {
    try {
      site = await loadSite(siteArg);
      await assertSiteUp(site);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(2);
    }
    console.log(siteSummary(site));
    if (site.observation?.maxChars) process.env.OBS_MAX_CHARS = String(site.observation.maxChars);
  }

  let assertions: Assertion[] | undefined;
  if (assertionFile) {
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(assertionFile, 'utf8'));
    } catch (err) {
      console.error(`断言文件读取失败: ${assertionFile}: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(2);
    }
    const list = Array.isArray(raw) ? raw : (raw as { assertions?: unknown })?.assertions;
    if (!Array.isArray(list) || list.length === 0) {
      console.error(`断言文件缺少非空 assertions 数组: ${assertionFile}`);
      process.exit(2);
    }
    assertions = list as Assertion[];
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const loop = app.get(AgentLoop);

  const run = await loop.run(task);

  let verdict = run.verdict;
  let reason = run.reason;
  let checks: CheckResult[] | undefined;
  if (assertions) {
    const page = await app.get(BrowserService).getPage();
    checks = await app.get(Verifier).check(page, run.answer, assertions);
    const passed = checks.filter((c) => c.ok).length;
    verdict = passed === checks.length ? 'passed' : 'failed';
    reason = `assert:${passed}/${checks.length}`;
  }

  await app.get(TraceService).saveSummary(run.runId, { ...run, verdict, reason, checks });

  console.log('\n=== 任务结果 ===');
  console.log(`判定:   ${verdict.toUpperCase()} (${reason})`);
  if (checks) {
    for (const c of checks) {
      console.log(`  ${c.ok ? '✓' : '✗'} ${c.detail}`);
    }
  }
  console.log(`步数:   ${run.stepCount}`);
  console.log(`耗时:   ${run.totalMs}ms`);
  console.log(`tokens: in ${run.usage.prompt} / out ${run.usage.completion} / cached ${run.usage.cached} (${run.usage.calls} 次调用)`);
  console.log(`trace:  ${run.dir}`);
  console.log(`回答:   ${run.answer || '(无)'}`);

  await app.close();
  process.exit(verdict === 'passed' ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
