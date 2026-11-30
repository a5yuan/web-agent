import { Injectable, Logger } from '@nestjs/common';
import { BrowserService } from '../browser/browser.service';
import { TraceService } from '../trace/trace.service';
import { ToolRegistry } from '../tools/tool.registry';
import type { Observation, PlannedStep, ToolResult, TraceRecord } from '../types';
import { classifyFailure } from './failure';
import { observe } from './observation';
import { redactArgs } from './redact';

export interface StepExecution {
  record: TraceRecord;
  result: ToolResult;
  observation: Observation;
}

/** 执行一个动作并把这一步变成可复盘的记录。脚本与模型循环共用。 */
@Injectable()
export class StepExecutor {
  private readonly logger = new Logger(StepExecutor.name);

  constructor(
    private readonly browser: BrowserService,
    private readonly tools: ToolRegistry,
    private readonly trace: TraceService,
  ) {}

  async execute(runId: string, step: PlannedStep, index: number): Promise<StepExecution> {
    const page = await this.browser.getPage();
    const tool = this.tools.get(step.action);
    const t0 = Date.now();

    // 动作发生之前先拍一张：高亮框量的是这一瞬间的页面，跟「事后的页面」往往不是同一个
    const beforeBuf = await page.screenshot({ type: 'png', fullPage: false }).catch(() => null);

    const result: ToolResult = tool
      ? await tool.execute(step.args, { page, runId, stepIndex: index, trace: this.trace })
      : {
          ok: false,
          summary: `unknown action: ${step.action}`,
          error: 'unknown action',
          failureClass: 'planning',
        };

    const durationMs = Date.now() - t0;
    const observation = await observe(page).catch(() => ({
      url: page.url(),
      title: '',
      aria: '',
      truncated: false,
    }));
    const attribution = result.ok
      ? undefined
      : classifyFailure(step.action, step.args, result, observation);

    const observationFile = await this.trace
      .saveObservation(runId, index, observation)
      .catch(() => undefined);
    const beforeFile = beforeBuf
      ? await this.trace
          .saveScreenshot(runId, index, beforeBuf, 'before')
          .catch(() => undefined)
      : undefined;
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
      args: redactArgs(step.action, step.args),
      decisionReason: step.decisionReason,
      url: observation.url,
      title: observation.title,
      ok: result.ok,
      summary: result.summary,
      error: result.error,
      failureClass: attribution?.failureClass ?? result.failureClass,
      failureReason: attribution?.reason,
      durationMs,
      observationFile,
      evidenceFile,
      beforeFile,
      targetBox: (result.data as any)?.box ?? null,
    };
    await this.trace.append(record);
    this.logger.log(
      `#${index} ${step.action} ${result.ok ? 'ok' : 'FAIL'} ${durationMs}ms — ${result.summary}`,
    );

    return { record, result, observation };
  }
}
