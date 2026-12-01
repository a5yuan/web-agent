import { Injectable, Logger } from '@nestjs/common';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { AgentLoop } from '../agent/agent-loop';
import { BrowserService } from '../browser/browser.service';
import type { Category, EvalReport, EvalTask, TaskResult } from './eval.types';
import { Verifier } from './verifier';

export interface RunEvalOptions {
  file: string;
  limit?: number;
  category?: Category;
  ids?: string[];
}

/**
 * 评测执行器。每个任务前重置浏览器上下文 —— 否则上一个任务的登录态会污染下一个，
 * pass rate 就会虚高，这类虚高最难被发现。
 */
/** 任务文本与断言里的 {{VAR}} 从环境变量取值，密码不进仓库。 */
export function interpolate(value: string): string {
  return value.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, name: string) => process.env[name] ?? '');
}

function interpolateTask(task: EvalTask): EvalTask {
  return {
    ...task,
    task: interpolate(task.task),
    assertions: task.assertions.map((a) => {
      const copy: Record<string, unknown> = { ...a };
      for (const [k, v] of Object.entries(copy)) {
        if (typeof v === 'string') copy[k] = interpolate(v);
        if (Array.isArray(v)) copy[k] = v.map((s) => (typeof s === 'string' ? interpolate(s) : s));
      }
      return copy as EvalTask['assertions'][number];
    }),
  };
}

@Injectable()
export class EvalRunner {
  private readonly logger = new Logger(EvalRunner.name);

  constructor(
    private readonly loop: AgentLoop,
    private readonly verifier: Verifier,
    private readonly browser: BrowserService,
  ) {}

  async loadTasks(file: string): Promise<EvalTask[]> {
    const raw = JSON.parse(await readFile(file, 'utf8'));
    return (raw.tasks as EvalTask[]).map(interpolateTask);
  }

  async run({ file, limit, category, ids }: RunEvalOptions): Promise<EvalReport> {
    let tasks = await this.loadTasks(file);
    if (category) tasks = tasks.filter((t) => t.category === category);
    if (ids?.length) tasks = tasks.filter((t) => ids.includes(t.id));
    if (limit) tasks = tasks.slice(0, limit);

    const startedAt = new Date().toISOString();
    const results: TaskResult[] = [];

    for (const task of tasks) {
      this.logger.log(`▶ ${task.id} (${task.category})`);
      await this.browser.reset();

      const run = await this.loop.run(task.task, { maxSteps: task.maxSteps });
      const page = await this.browser.getPage();
      const checks = await this.verifier.check(page, run.answer, task.assertions);
      const assertionPassed = checks.length > 0 && checks.every((c) => c.ok);
      const judgedByModel = task.assertions.length === 0;

      const verdict = judgedByModel
        ? run.verdict
        : assertionPassed
          ? 'passed'
          : 'failed';

      results.push({
        id: task.id,
        category: task.category,
        verdict,
        checks,
        steps: run.stepCount,
        tokens: {
          prompt: run.usage.prompt,
          completion: run.usage.completion,
          cached: run.usage.cached,
        },
        durationMs: run.totalMs,
        runId: run.runId,
        answer: run.answer,
        judgedByModel,
      });
      this.logger.log(`  ${verdict} ${run.stepCount} 步`);
    }

    /**
     * 分类统计按数据动态聚合，不预置分类名。
     * 原实现硬编码 navigation/extract/filter/form 四类，换成知识库回归集
     * （auth/documents/review/permission/search/qa/graph）时直接崩在
     * `acc[r.category].total` —— 报错还指向 reduce 内部，看不出是分类名对不上。
     * 空分类不再出现在报告里；要保留"这一类 0 条"的语义，靠 tasks.json 本身表达。
     */
    const byCategory = results.reduce<Record<string, { total: number; passed: number }>>((acc, r) => {
      acc[r.category] ??= { total: 0, passed: 0 };
      acc[r.category].total += 1;
      if (r.verdict === 'passed') acc[r.category].passed += 1;
      return acc;
    }, {});

    const report: EvalReport = {
      startedAt,
      finishedAt: new Date().toISOString(),
      total: results.length,
      passed: results.filter((r) => r.verdict === 'passed').length,
      byCategory,
      results,
    };

    await this.save(report);
    return report;
  }

  private async save(report: EvalReport): Promise<void> {
    const dir = path.resolve(process.cwd(), 'evals/reports');
    await mkdir(dir, { recursive: true });
    const stamp = report.startedAt.replace(/[:.]/g, '-');
    await writeFile(path.join(dir, `report-${stamp}.json`), JSON.stringify(report, null, 2), 'utf8');
    await writeFile(path.join(dir, 'latest.json'), JSON.stringify(report, null, 2), 'utf8');
    await writeFile(path.join(dir, 'latest.md'), renderMarkdown(report), 'utf8');
  }
}

export function renderMarkdown(report: EvalReport): string {
  const rows = (Object.keys(report.byCategory) as Category[]).map((c) => {
    const { total, passed } = report.byCategory[c];
    const rate = total ? Math.round((passed / total) * 100) : 0;
    return `| ${c} | ${passed}/${total} | ${rate}% |`;
  });

  const failed = report.results.filter((r) => r.verdict !== 'passed');
  const failLines = failed.length
    ? failed
        .map((r) => {
          const reason = r.checks
            .filter((c) => !c.ok)
            .map((c) => c.detail)
            .join('; ');
          return `- **${r.id}** — ${reason || '模型自报未完成'}（${r.runId}）`;
        })
        .join('\n')
    : '- 无';

  const tokens = report.results.reduce(
    (acc, r) => ({ p: acc.p + r.tokens.prompt, c: acc.c + r.tokens.completion, cached: acc.cached + r.tokens.cached }),
    { p: 0, c: 0, cached: 0 },
  );
  const steps = report.results.reduce((acc, r) => acc + r.steps, 0);

  return `# 评测报告

- 时间：${report.startedAt} → ${report.finishedAt}
- 总数：${report.total}，通过：${report.passed}
- tokens：in ${tokens.p} / out ${tokens.c} / cached ${tokens.cached}
- 平均步数：${report.total ? (steps / report.total).toFixed(1) : '0'}

| 类别 | 通过 | pass rate |
|:--|:--:|:--:|
${rows.join('\n')}

## 未通过

${failLines}

> 判定以断言为准；断言无法表达时才回落到模型自报，本报告中回落任务数：${report.results.filter((r) => r.judgedByModel).length}
`;
}
