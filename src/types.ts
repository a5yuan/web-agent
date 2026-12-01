import type { Page } from 'playwright';
import type { TraceService } from './trace/trace.service';

/** 失败归因四类。tool 层只能产出 locator，observation/planning 由循环层判定（D3）。 */
export type FailureClass = 'locator' | 'observation' | 'planning' | 'assertion' | 'unknown';

export interface ToolContext {
  page: Page;
  runId: string;
  stepIndex: number;
  trace: TraceService;
}

export interface ToolResult {
  ok: boolean;
  /** 一句话结果，给模型和 trace 共用 */
  summary: string;
  data?: unknown;
  error?: string;
  failureClass?: FailureClass;
}

export interface Tool {
  name: string;
  /** 给模型看的工具描述（D2 进 system prompt） */
  description: string;
  /** JSON Schema，D2 用于 function calling */
  inputSchema: Record<string, unknown>;
  execute(args: any, ctx: ToolContext): Promise<ToolResult>;
}

export interface PlannedStep {
  action: string;
  args: Record<string, unknown>;
  decisionReason?: string;
}

export interface Observation {
  url: string;
  /** 模型上一次看到的 URL；仅当它与当前 url 不同时存在 */
  urlChangedFrom?: string;
  title: string;
  aria: string;
  truncated: boolean;
  /** 裁剪前字符数，用于观察策略调优 */
  rawChars?: number;
  /** 进入模型上下文的字符数 */
  chars?: number;
}

export interface TraceRecord {
  runId: string;
  index: number;
  action: string;
  args: unknown;
  decisionReason?: string;
  url: string;
  title: string;
  ok: boolean;
  summary: string;
  error?: string;
  failureClass?: FailureClass;
  failureReason?: string;
  durationMs: number;
  observationFile?: string;
  evidenceFile?: string;
  /** 动作执行前的快照 —— 高亮框对应的是这一刻的页面 */
  beforeFile?: string;
  /** 被操作元素在视口中的位置，前端用来画高亮框 */
  targetBox?: { x: number; y: number; w: number; h: number; vw: number; vh: number } | null;
}

export interface RunSummary {
  runId: string;
  dir: string;
  ok: boolean;
  stepCount: number;
  totalMs: number;
  failures: { index: number; action: string; failureClass?: FailureClass; error?: string }[];
  results: { index: number; action: string; ok: boolean; data?: unknown }[];
}
