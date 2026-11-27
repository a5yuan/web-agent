import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { StepRunner } from '../src/agent/step-runner';
import { TraceService } from '../src/trace/trace.service';
import type { PlannedStep } from '../src/types';

/**
 * D1 验收脚本：不接模型，用固定步骤跑通「读列表 → 翻页 → 再读 → 存证据」。
 * 目的是证明工具与 trace 是对的，而不是证明 Agent 聪明。
 * 断言失败 = D1 没过。
 */
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  const runner = app.get(StepRunner);
  const trace = app.get(TraceService);
  const runId = trace.newRunId('d1-books');

  const steps: PlannedStep[] = [
    {
      action: 'goto',
      args: { url: 'https://books.toscrape.com/' },
      decisionReason: '打开书籍列表首页，先确认站点可达',
    },
    {
      action: 'read',
      args: { selector: '.product_pod h3 a', limit: 5 },
      decisionReason: '提取第一页前 5 本书的书名',
    },
    {
      action: 'screenshot',
      args: { name: 'page-1' },
      decisionReason: '留证：第一页长什么样',
    },
    {
      action: 'click',
      args: { selector: '.next a' },
      decisionReason: '点击 next 翻到第二页',
    },
    {
      action: 'read',
      args: { selector: '.product_pod h3 a', limit: 5 },
      decisionReason: '提取第二页前 5 本书的书名',
    },
    {
      action: 'screenshot',
      args: { name: 'page-2' },
      decisionReason: '留证：翻页后的页面',
    },
  ];

  const summary = await runner.run(runId, steps);

  const titles1 = (summary.results[1]?.data as string[]) ?? [];
  const titles2 = (summary.results[4]?.data as string[]) ?? [];
  const pageChanged = titles1.length > 0 && titles2.length > 0 && titles1[0] !== titles2[0];

  const checks = [
    { name: '全部步骤执行成功', pass: summary.ok },
    { name: '第一页读到至少 3 本书', pass: titles1.length >= 3 },
    { name: '翻页后读到至少 3 本书', pass: titles2.length >= 3 },
    { name: '翻页确实换了内容', pass: pageChanged },
    { name: 'trace 目录已生成', pass: Boolean(summary.dir) },
  ];

  console.log('\n=== D1 验收 ===');
  for (const c of checks) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}`);
  console.log(`\nrunId: ${summary.runId}`);
  console.log(`steps: ${summary.stepCount}  total: ${summary.totalMs}ms`);
  console.log(`page1[0]: ${titles1[0] ?? '-'}`);
  console.log(`page2[0]: ${titles2[0] ?? '-'}`);

  await app.close();
  const failed = checks.filter((c) => !c.pass);
  if (failed.length) {
    console.error(`\n${failed.length} 项未通过`);
    process.exit(1);
  }
  console.log('\nD1 通过');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
