import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = () => process.env.TRACE_DIR ?? path.resolve(process.cwd(), 'traces');

interface RunEntry {
  runId: string;
  task: string;
  verdict: string;
  reason: string;
  steps: number;
  totalMs: number;
  tokens: number;
  startedAt: string;
}

/** 历史运行：直接读 traces/ 目录，不建数据库。 */
@Controller('runs')
export class RunsController {
  @Get()
  async list(@Query('limit') limit = '30'): Promise<{ runs: RunEntry[] }> {
    const dirs = (await readdir(ROOT(), { withFileTypes: true }))
      .filter((d) => d.isDirectory() && d.name.startsWith('task-'))
      .map((d) => d.name)
      .sort()
      .reverse()
      .slice(0, Math.min(Number(limit) || 30, 200));

    const runs: RunEntry[] = [];
    for (const runId of dirs) {
      const summaryPath = path.join(ROOT(), runId, 'summary.json');
      if (!existsSync(summaryPath)) continue;
      try {
        const s = JSON.parse(await readFile(summaryPath, 'utf8'));
        runs.push({
          runId,
          task: s.task ?? '',
          verdict: s.verdict ?? (s.ok ? 'passed' : 'failed'),
          reason: s.reason ?? '',
          steps: s.stepCount ?? 0,
          totalMs: s.totalMs ?? 0,
          tokens: (s.usage?.prompt ?? 0) + (s.usage?.completion ?? 0),
          startedAt: runId.slice(5, 24).replace(/-/g, ':').replace('T', ' '),
        });
      } catch {
        /* 跳过坏文件 */
      }
    }
    return { runs };
  }

  @Get('templates')
  async templates(): Promise<{ templates: unknown[] }> {
    const file = path.resolve(process.cwd(), 'evals/templates.json');
    if (!existsSync(file)) return { templates: [] };
    const raw = JSON.parse(await readFile(file, 'utf8'));
    const tasksFile = path.resolve(process.cwd(), 'evals/tasks.json');
    const tasks: any[] = existsSync(tasksFile)
      ? JSON.parse(await readFile(tasksFile, 'utf8')).tasks
      : [];

    const templates = (raw.templates ?? []).map((t: any) => {
      const source = t.evalId ? tasks.find((x) => x.id === t.evalId) : undefined;
      return {
        id: t.id,
        title: t.title,
        category: t.category ?? source?.category ?? 'custom',
        task: t.task ?? source?.task ?? '',
        fromEval: Boolean(source),
      };
    });
    return { templates };
  }

  @Get(':runId')
  async detail(@Param('runId') runId: string) {
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(runId)) throw new NotFoundException('bad runId');
    const dir = path.join(ROOT(), runId);
    const tracePath = path.join(dir, 'trace.jsonl');
    if (!existsSync(tracePath)) throw new NotFoundException('run not found');

    const lines = (await readFile(tracePath, 'utf8')).split('\n').filter(Boolean);
    const steps = lines.map((line) => {
      const r = JSON.parse(line);
      return {
        index: r.index,
        action: r.action,
        ok: r.ok,
        summary: r.summary,
        error: r.error,
        failureClass: r.failureClass,
        durationMs: r.durationMs,
        url: r.url,
        title: r.title,
        decisionReason: r.decisionReason,
        targetBox: r.targetBox ?? null,
        screenshot: r.evidenceFile ? `/tasks/${runId}/steps/${r.evidenceFile}` : null,
        // 动作前的快照：高亮框画在这张上才对得上
        beforeScreenshot: r.beforeFile ? `/tasks/${runId}/steps/${r.beforeFile}` : null,
      };
    });

    let summary: any = {};
    const summaryPath = path.join(dir, 'summary.json');
    if (existsSync(summaryPath)) summary = JSON.parse(await readFile(summaryPath, 'utf8'));

    return {
      runId,
      task: summary.task ?? '',
      verdict: summary.verdict ?? '',
      reason: summary.reason ?? '',
      answer: summary.answer ?? '',
      usage: summary.usage ?? null,
      totalMs: summary.totalMs ?? null,
      steps,
    };
  }
}
