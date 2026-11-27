import { Injectable, Logger } from '@nestjs/common';
import { BrowserService } from '../browser/browser.service';
import { TraceService } from '../trace/trace.service';
import { ToolRegistry } from '../tools/tool.registry';
import type { PlannedStep, RunSummary, TraceRecord } from '../types';
import { observe } from './observation';

/**
 * 执行一串已决定好的步骤，并把每一步变成可复盘的记录。
 * D1 由脚本提供步骤；D2 换成模型决策，这个循环本身不变。
 */
@Injectable()
export class StepRunner {
  private readonly logger = new Logger(StepRunner.name);

  constructor(
    private readonly browser: BrowserService,
    private readonly tools: ToolRegistry,
    private readonly trace: TraceService,
  ) {}

  async run(runId: string, steps: PlannedStep[]): Promise<RunSummary> {
    const dir = await this.trace.initRun(runId);
    const page = await this.browser.getPage();
    const started = Date.now();
    const results: RunSummary['results'] = [];
    const failures: RunSummary['failures'] = [];
    let index = 0;

    for (const step of steps) {
      index += 1;
      const tool = this.tools.get(step.action);
      const t0 = Date.now();

      const result = tool
        ? await tool.execute(step.args, { page, runId, stepIndex: index, trace: this.trace })
        : {
            ok: false,
            summary: `unknown action: ${step.action}`,
            error: 'unknown action',
            failureClass: 'planning' as const,
          };

      const durationMs = Date.now() - t0;
      const observation = await observe(page).catch(() => ({
        url: page.url(),
        title: '',
        aria: '',
        truncated: false,
      }));

      const observationFile = await this.trace
        .saveObservation(runId, index, observation)
        .catch(() => undefined);
      const evidenceFile =
        step.action === 'screenshot'
          ? undefined
          : await page
              .screenshot({ type: 'png', fullPage: false })
              .then((buf) => this.trace.saveScreenshot(runId, index, buf))
              .catch(() => undefined);

      const record: TraceRecord = {
        runId,
        index,
        action: step.action,
        args: step.args,
        decisionReason: step.decisionReason,
        url: observation.url,
        title: observation.title,
        ok: result.ok,
        summary: result.summary,
        error: result.error,
        failureClass: result.failureClass,
        durationMs,
        observationFile,
        evidenceFile,
      };
      await this.trace.append(record);

      this.logger.log(
        `#${index} ${step.action} ${result.ok ? 'ok' : 'FAIL'} ${durationMs}ms — ${result.summary}`,
      );
      results.push({ index, action: step.action, ok: result.ok, data: result.data });

      if (!result.ok) {
        failures.push({ index, action: step.action, failureClass: result.failureClass, error: result.error });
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
