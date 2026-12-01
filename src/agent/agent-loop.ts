import { Injectable, Logger } from '@nestjs/common';
import { BrowserService } from '../browser/browser.service';
import { ModelClient, type ChatMessage, type ToolSchema } from '../llm/model.client';
import { TraceService } from '../trace/trace.service';
import { ToolRegistry } from '../tools/tool.registry';
import type { ToolResult } from '../types';
import { ConfirmGateway } from './confirm';
import { RunBus } from './events';
import { observe } from './observation';
import { feedbackBlock, observationBlock, systemPrompt, taskBlock } from './prompts';
import { redactArgs } from './redact';
import { assessRisk } from './risk';
import { StepExecutor } from './step-executor';

export type Verdict = 'passed' | 'failed' | 'inconclusive';

export interface TaskRun {
  runId: string;
  dir: string;
  task: string;
  /** 流程是否正常结束（能 finish）—— 与任务是否完成是两件事 */
  ok: boolean;
  /** 任务判定：done→passed / impossible→failed / 其他→inconclusive */
  verdict: Verdict;
  answer: string;
  reason: string;
  stepCount: number;
  totalMs: number;
  usage: { prompt: number; completion: number; cached: number; calls: number };
}

const FINISH_TOOL: ToolSchema = {
  name: 'finish',
  description:
    '任务完成、或确认无法继续时调用。answer 写最终结果；如果是因为等待人工确认而停下，在 answer 里写明。',
  parameters: {
    type: 'object',
    properties: {
      answer: { type: 'string', description: '最终结果，直接给人看' },
      status: {
        type: 'string',
        enum: ['done', 'blocked', 'impossible'],
        description: 'done=任务已按要求完成；blocked=需要人工确认才能继续；impossible=目标在当前站点无法达成',
      },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    },
    required: ['answer'],
  },
};

/** 观察-决策-执行的单 Agent 循环。步数预算由代码强制，不靠提示词自觉。 */
@Injectable()
export class AgentLoop {
  private readonly logger = new Logger(AgentLoop.name);

  constructor(
    private readonly model: ModelClient,
    private readonly executor: StepExecutor,
    private readonly tools: ToolRegistry,
    private readonly trace: TraceService,
    private readonly browser: BrowserService,
    private readonly bus: RunBus,
    private readonly confirms: ConfirmGateway,
  ) {}

  async run(task: string, opts: { maxSteps?: number; runId?: string } = {}): Promise<TaskRun> {
    const maxSteps = opts.maxSteps ?? Number(process.env.MAX_STEPS ?? 12);
    const runId = opts.runId ?? this.trace.newRunId('task');
    const dir = await this.trace.initRun(runId);
    const page = await this.browser.getPage();
    const schemas = [...this.tools.definitions(), FINISH_TOOL];

    this.bus.open(runId);
    this.bus.publish(runId, { type: 'run.start', runId, task, maxSteps, at: new Date().toISOString() });

    const feedback: string[] = [];
    const usage = { prompt: 0, completion: 0, cached: 0, calls: 0 };
    const started = Date.now();

    let index = 0;
    let previousUrl: string | undefined;
    let consecutiveFailures = 0;
    let lastSignature = '';
    let ok = false;
    let verdict: Verdict = 'inconclusive';
    let answer = '';
    let reason = 'step budget exhausted';

    try {
      while (index < maxSteps) {
        const stepNo = index + 1;
        const observation = await observe(page, previousUrl);
        previousUrl = observation.url;
        this.bus.publish(runId, {
          type: 'observation',
          index: stepNo,
          url: observation.url,
          title: observation.title,
          chars: observation.chars ?? observation.aria.length,
          truncated: observation.truncated,
        });

        const messages: ChatMessage[] = [
          { role: 'system', content: systemPrompt(maxSteps) },
          {
            role: 'user',
            content: [
              taskBlock(task, stepNo, maxSteps),
              maxSteps - stepNo <= 1 ? '注意：预算只剩最后一步，本轮必须调用 finish 收尾。' : '',
              feedbackBlock(feedback.slice(-3)),
              observationBlock(observation),
            ]
              .filter(Boolean)
              .join('\n\n'),
          },
        ];

        const response = await this.model.chat(messages, schemas);
        usage.prompt += response.usage.prompt;
        usage.completion += response.usage.completion;
        usage.cached += response.usage.cached;
        usage.calls += 1;

        const call = response.toolCalls[0];
        if (!call) {
          consecutiveFailures += 1;
          feedback.push('上一轮没有调用任何工具 —— 必须调用一个工具。');
          this.bus.publish(runId, { type: 'error', message: 'model returned no tool call' });
          if (consecutiveFailures >= 2) {
            reason = 'model returned no tool call twice';
            break;
          }
          continue;
        }

        const args = safeJson(call.function.arguments);
        if (args === null) {
          consecutiveFailures += 1;
          feedback.push(`工具 ${call.function.name} 的参数不是合法 JSON，重新给出。`);
          this.bus.publish(runId, { type: 'error', message: 'invalid tool arguments' });
          if (consecutiveFailures >= 2) {
            reason = 'invalid tool arguments twice';
            break;
          }
          continue;
        }

        this.bus.publish(runId, {
          type: 'decision',
          index: stepNo,
          action: call.function.name,
          reason: response.content.slice(0, 400),
        });

        if (call.function.name === 'finish') {
          answer = String((args as any).answer ?? '');
          const status = String((args as any).status ?? 'done');
          reason = `finish:${status}`;
          ok = true;
          verdict = status === 'done' ? 'passed' : status === 'impossible' ? 'failed' : 'inconclusive';
          await this.trace.append({
            runId,
            index: stepNo,
            action: 'finish',
            args: redactArgs('finish', args),
            decisionReason: response.content.slice(0, 400),
            url: observation.url,
            title: observation.title,
            ok: true,
            summary: answer.slice(0, 300),
            durationMs: response.latencyMs,
          });
          index += 1;
          break;
        }

        const signature = stepSignature(call.function.name, args as Record<string, unknown>);
        if (signature === lastSignature) {
          consecutiveFailures += 1;
          feedback.push(`你刚才已经执行过完全相同的动作（${signature.slice(0, 80)}），不要重复，换策略。`);
          if (consecutiveFailures >= 3) {
            reason = 'repeated identical action';
            break;
          }
          continue;
        }
        lastSignature = signature;

        // 不可逆动作前插入人工确认点：模型无权绕过，超时按拒绝
        const risk = assessRisk(call.function.name, args as Record<string, unknown>);
        if (risk.risky) {
          this.bus.publish(runId, {
            type: 'confirm.request',
            index: stepNo,
            action: call.function.name,
            args: redactArgs(call.function.name, args),
            keyword: risk.keyword,
            reason: risk.reason,
          });
          const approved = await this.confirms.wait(runId);
          this.bus.publish(runId, { type: 'confirm.resolved', index: stepNo, approved });
          await this.trace.append({
            runId,
            index: stepNo,
            action: 'confirm',
            args: { keyword: risk.keyword, approved },
            decisionReason: risk.reason,
            url: observation.url,
            title: observation.title,
            ok: approved,
            summary: approved ? 'human approved' : 'human denied / timeout',
            failureClass: approved ? undefined : 'planning',
            failureReason: approved ? undefined : '不可逆动作未获人工批准',
            durationMs: 0,
          });
          if (!approved) {
            reason = 'human denied irreversible action';
            verdict = 'inconclusive';
            answer = `已暂停：${risk.reason}，等待人工确认未获批准。`;
            index += 1;
            break;
          }
        }

        index += 1;
        const { record, result } = await this.executor.execute(
          runId,
          {
            action: call.function.name,
            args: args as Record<string, unknown>,
            decisionReason: response.content.slice(0, 200),
          },
          index,
        );

        this.bus.publish(runId, {
          type: 'step.end',
          index,
          action: record.action,
          ok: record.ok,
          summary: record.summary,
          error: record.error,
          failureClass: record.failureClass,
          failureReason: record.failureReason,
          durationMs: record.durationMs,
          url: record.url,
          targetBox: record.targetBox ?? null,
          hasBefore: Boolean(record.beforeFile),
        });

        feedback.push(describeStep(index, call.function.name, result));
        if (record.ok) {
          consecutiveFailures = 0;
        } else {
          consecutiveFailures += 1;
          if (consecutiveFailures >= 3) {
            reason = `failed ${consecutiveFailures} steps in a row`;
            break;
          }
        }
      }
    } catch (err) {
      reason = `loop crashed: ${err instanceof Error ? err.message : String(err)}`;
      this.bus.publish(runId, { type: 'error', message: reason });
    }

    const summary: TaskRun = {
      runId,
      dir,
      task,
      ok,
      verdict,
      answer,
      reason,
      stepCount: index,
      totalMs: Date.now() - started,
      usage,
    };
    await this.trace.saveSummary(runId, summary);
    this.bus.publish(runId, {
      type: 'run.end',
      ok,
      verdict,
      reason,
      answer,
      stepCount: index,
      usage,
    });
    this.logger.log(
      `task ${verdict} (${reason}) steps=${index} tokens=${usage.prompt + usage.completion}`,
    );
    return summary;
  }
}

function describeStep(index: number, action: string, result: ToolResult): string {
  // 数组型结果（read 的文本列表）展开给模型看，否则它会以为没拿到数据、反复重读
  let data = '';
  if (Array.isArray(result.data)) {
    const all = result.data.map((v) => String(v)).join(' | ');
    const cap = 1500;
    // 必须显式告诉模型「数据被截断了」——否则它会拿一部分数据当成全集去下结论（实测里因此报错过最高价）
    const clipped = all.length > cap;
    data = ` data(${result.data.length} items)${clipped ? ' [已截断，请分页或缩小 selector 再读]' : ''}=[${all.slice(0, cap)}]`;
  } else if (result.data !== undefined) {
    data = ` data=${JSON.stringify(result.data).slice(0, 600)}`;
  }
  const status = result.ok ? 'ok' : `FAIL(${result.failureClass ?? 'unknown'})`;
  return `#${index} ${action} ${status} — ${result.summary}${data}`;
}

/**
 * 去重签名。read 只比 selector —— 否则模型换个 limit/maxChars 就算"新动作"，
 * 会在同一批数据上无限重读（实测里就这么空转了 8 步）。
 */
function stepSignature(action: string, args: Record<string, unknown>): string {
  if (action === 'read') {
    // 聚合/排序是不同的「意图」，允许在同一 selector 上追加一次，但不允许反复重读
    const mode = [args.aggregate, args.sort, args.numeric ? 'numeric' : '']
      .filter(Boolean)
      .join('/');
    return `read:${String(args.selector ?? 'body')}:${mode}`;
  }
  return `${action}:${JSON.stringify(args)}`;
}

function safeJson(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw || '{}');
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}
