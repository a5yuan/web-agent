import { Injectable } from '@nestjs/common';

export type AgentEvent =
  | { type: 'run.start'; runId: string; task: string; maxSteps: number; at: string }
  | { type: 'decision'; index: number; action: string; reason: string }
  | { type: 'step.end'; index: number; action: string; ok: boolean; summary: string; error?: string; failureClass?: string; failureReason?: string; durationMs: number; url: string; targetBox?: unknown; hasBefore?: boolean }
  | { type: 'observation'; index: number; url: string; title: string; chars: number; truncated: boolean }
  | { type: 'confirm.request'; index: number; action: string; args: unknown; keyword: string; reason: string }
  | { type: 'confirm.resolved'; index: number; approved: boolean }
  | { type: 'run.end'; ok: boolean; verdict: string; reason: string; answer: string; stepCount: number; usage: { prompt: number; completion: number; cached: number; calls: number } }
  | { type: 'error'; message: string };

type Subscriber = (event: AgentEvent) => void;

/**
 * 单进程内存事件总线。POST /tasks 起任务，GET /tasks/:id/events 订阅 SSE。
 * 保留完整事件数组是为了支持「晚一点连上来」的订阅者 —— 演示时页面刷新不至于空屏。
 */
@Injectable()
export class RunBus {
  private readonly runs = new Map<string, { events: AgentEvent[]; subscribers: Set<Subscriber>; done: boolean }>();
  private readonly maxEvents = 1000;

  /** 幂等：控制器先 open 以便订阅，循环内部再 open 一次不会清空缓冲。 */
  open(runId: string): void {
    if (this.runs.has(runId)) return;
    this.runs.set(runId, { events: [], subscribers: new Set(), done: false });
  }

  publish(runId: string, event: AgentEvent): void {
    const run = this.runs.get(runId);
    if (!run) return;
    if (run.events.length < this.maxEvents) run.events.push(event);
    if (event.type === 'run.end' || event.type === 'error') run.done = true;
    for (const sub of run.subscribers) {
      try {
        sub(event);
      } catch {
        // 单个订阅者出错不影响其他订阅者
      }
    }
  }

  /** 先补历史再订阅增量，返回取消函数。 */
  subscribe(runId: string, onEvent: Subscriber, onDone?: () => void): () => void {
    const run = this.runs.get(runId);
    if (!run) {
      onEvent({ type: 'error', message: `run ${runId} not found` });
      onDone?.();
      return () => undefined;
    }
    for (const event of run.events) onEvent(event);
    if (run.done) {
      onDone?.();
      return () => undefined;
    }
    run.subscribers.add(onEvent);
    return () => run.subscribers.delete(onEvent);
  }

  status(runId: string): { events: number; done: boolean } | undefined {
    const run = this.runs.get(runId);
    return run ? { events: run.events.length, done: run.done } : undefined;
  }
}
