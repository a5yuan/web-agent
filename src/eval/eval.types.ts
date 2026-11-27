export type Category = 'navigation' | 'extract' | 'filter' | 'form';

export type Assertion =
  | { kind: 'urlMatches'; pattern: string }
  | { kind: 'selectorCount'; selector: string; min?: number; max?: number }
  | { kind: 'selectorTextContains'; selector: string; text: string }
  | { kind: 'pageTextContains'; text: string }
  | { kind: 'inputValue'; selector: string; equals: string }
  | { kind: 'answerContains'; all?: string[]; any?: string[] }
  | { kind: 'answerMatches'; pattern: string };

export interface EvalTask {
  id: string;
  category: Category;
  task: string;
  maxSteps?: number;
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
  byCategory: Record<Category, { total: number; passed: number }>;
  results: TaskResult[];
}
