import { Injectable, Logger } from '@nestjs/common';
import { BrowserService } from '../browser/browser.service';
import { ModelClient, type ChatMessage, type ToolSchema } from '../llm/model.client';
import { TraceService } from '../trace/trace.service';
import { ToolRegistry } from '../tools/tool.registry';
import type { ToolResult } from '../types';
import { observe } from './observation';
import { feedbackBlock, observationBlock, systemPrompt, taskBlock } from './prompts';
import { redactArgs } from './redact';
import { StepExecutor } from './step-executor';

export interface TaskRun {
  runId: string;
  dir: string;
  ok: boolean;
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
  ) {}

  async run(task: string, opts: { maxSteps?: number } = {}): Promise<TaskRun> {
    const maxSteps = opts.maxSteps ?? Number(process.env.MAX_STEPS ?? 12);
    const runId = this.trace.newRunId('task');
    const dir = await this.trace.initRun(runId);
    const page = await this.browser.getPage();
    const schemas = [...this.tools.definitions(), FINISH_TOOL];

    const feedback: string[] = [];
    const usage = { prompt: 0, completion: 0, cached: 0, calls: 0 };
    const started = Date.now();

    let index = 0;
    let consecutiveFailures = 0;
    let lastSignature = '';
    let ok = false;
    let answer = '';
    let reason = 'step budget exhausted';

    while (index < maxSteps) {
      const stepNo = index + 1;
      const observation = await observe(page);

      const messages: ChatMessage[] = [
        { role: 'system', content: systemPrompt(maxSteps) },
        {
          role: 'user',
          content: [
            taskBlock(task, stepNo, maxSteps),
            feedbackBlock(feedback.slice(-3)),
            observationBlock(observation),
          ].join('\n\n'),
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
        if (consecutiveFailures >= 2) {
          reason = 'invalid tool arguments twice';
          break;
        }
        continue;
      }

      if (call.function.name === 'finish') {
        answer = String((args as any).answer ?? '');
        reason = 'finish';
        ok = true;
        await this.trace.append({
          runId,
          index: index + 1,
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

      const signature = `${call.function.name}:${JSON.stringify(args)}`;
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

      index += 1;
      const { result } = await this.executor.execute(
        runId,
        { action: call.function.name, args: args as Record<string, unknown>, decisionReason: response.content.slice(0, 200) },
        index,
      );

      feedback.push(describeStep(index, call.function.name, result));
      if (result.ok) {
        consecutiveFailures = 0;
      } else {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) {
          reason = `failed ${consecutiveFailures} steps in a row`;
          break;
        }
      }
    }

    const summary: TaskRun = {
      runId,
      dir,
      ok,
      answer,
      reason,
      stepCount: index,
      totalMs: Date.now() - started,
      usage,
    };
    await this.trace.saveSummary(runId, summary);
    this.logger.log(
      `task ${ok ? 'PASS' : 'FAIL'} (${reason}) steps=${index} tokens=${usage.prompt + usage.completion}`,
    );
    return summary;
  }
}

function describeStep(index: number, action: string, result: ToolResult): string {
  const data =
    result.data === undefined ? '' : ` data=${JSON.stringify(result.data).slice(0, 300)}`;
  return `#${index} ${action} ${result.ok ? 'ok' : 'FAIL'} — ${result.summary}${data}`;
}

function safeJson(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw || '{}');
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}
