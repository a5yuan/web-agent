/**
 * 分类不再枚举：20 条基线用 navigation/extract/filter/form，
 * 知识库回归集用 auth/documents/review/permission/search/qa/graph。
 * 枚举会把"加一份新任务集"变成"改类型定义"。
 */
export type Category = string;

export type Assertion =
  | { kind: 'urlMatches'; pattern: string }
  | { kind: 'selectorCount'; selector: string; min?: number; max?: number }
  | { kind: 'selectorTextContains'; selector: string; text: string }
  | { kind: 'pageTextContains'; text: string }
  | { kind: 'inputValue'; selector: string; equals: string }
  /** `text` 是 `all: [text]` 的简写；三者至少给一个，否则断言判失败 */
  | { kind: 'answerContains'; text?: string; all?: string[]; any?: string[] }
  | { kind: 'answerMatches'; pattern: string };

export interface EvalTask {
  id: string;
  category: Category;
  task: string;
  maxSteps?: number;
  /** 单条任务的墙钟上限（毫秒），不填用默认 240s */
  timeoutMs?: number;
  assertions: Assertion[];
}

export interface CheckResult {
  assertion: Assertion;
  ok: boolean;
  detail: string;
}

export interface TaskResult {
  id: string;
  category: Category;
  verdict: 'passed' | 'failed' | 'inconclusive';
  checks: CheckResult[];
  steps: number;
  tokens: { prompt: number; completion: number; cached: number };
  durationMs: number;
  runId: string;
  answer: string;
  /** 没有断言、只能靠模型自报时标记，报告里要标注占比 */
  judgedByModel: boolean;
}

export interface EvalReport {
  startedAt: string;
  finishedAt: string;
  total: number;
  passed: number;
  byCategory: Record<string, { total: number; passed: number }>;
  results: TaskResult[];
}
