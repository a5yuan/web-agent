import { Injectable } from '@nestjs/common';
import { TraceService } from '../trace/trace.service';
import type { PlannedStep, RunSummary } from '../types';
import { StepExecutor } from './step-executor';

/**
 * 执行一串已决定好的步骤（D1 验收用）。
 * 模型决策走 AgentLoop，两者共用 StepExecutor，trace 格式完全一致 —— 评测才能横向比。
 */
@Injectable()
export class StepRunner {
  constructor(
    private readonly executor: StepExecutor,
    private readonly trace: TraceService,
  ) {}

  async run(runId: string, steps: PlannedStep[]): Promise<RunSummary> {
    const dir = await this.trace.initRun(runId);
    const started = Date.now();
    const results: RunSummary['results'] = [];
    const failures: RunSummary['failures'] = [];
    let index = 0;

    for (const step of steps) {
      index += 1;
      const { record, result } = await this.executor.execute(runId, step, index);
      results.push({ index, action: step.action, ok: result.ok, data: result.data });
      if (!result.ok) {
        failures.push({
          index,
          action: step.action,
          failureClass: record.failureClass,
          error: record.error,
        });
        break;
      }
    }

    const summary: RunSummary = {
      runId,
      dir,
      ok: failures.length === 0,
      stepCount: index,
      totalMs: Date.now() - started,
      failures,
      results,
    };
    await this.trace.saveSummary(runId, summary);
    return summary;
  }
}
