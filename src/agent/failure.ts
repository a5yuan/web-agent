import type { FailureClass, Observation, ToolResult } from '../types';

/**
 * 失败归因。区别只在两个问题：
 *   1. 目标在观察里存在吗？不存在 → 观察不足（模型凭记忆猜的）；存在但没点到 → 元素定位失败。
 *   2. 动作本身是否合法？非法 → 规划错误。
 * 断言的失败由 verifier 在 D4 补上，归 'assertion'。
 */
export function classifyFailure(
  action: string,
  args: Record<string, unknown>,
  result: ToolResult,
  observation: Observation,
): { failureClass: FailureClass; reason: string } {
  if (result.failureClass === 'planning') {
    return { failureClass: 'planning', reason: result.error ?? 'illegal action' };
  }

  const target = describeTarget(args);
  const seen = target ? appearsInObservation(target, observation.aria) : true;

  if (action === 'read' && !result.ok) {
    return {
      failureClass: 'observation',
      reason: '读取为空：当前观察里没有匹配内容，需要先导航或换定位',
    };
  }

  if (result.failureClass === 'locator') {
    if (target && !seen) {
      return {
        failureClass: 'observation',
        reason: `目标 "${target}" 不在本次观察中（可能被截断，或需要先翻页/展开）`,
      };
    }
    return {
      failureClass: 'locator',
      reason: `目标 "${target ?? '(未指定)'}" 在观察中存在但定位失败：${result.error ?? 'not found'}`,
    };
  }

  return { failureClass: result.failureClass ?? 'unknown', reason: result.error ?? 'unclassified' };
}

function describeTarget(args: Record<string, unknown>): string {
  const selector = typeof args.selector === 'string' ? args.selector : '';
  const name = typeof args.name === 'string' ? args.name : '';
  const text = typeof args.text === 'string' ? args.text : '';
  return [selector, name, text].filter(Boolean).join(' | ');
}

/** 粗判：把定位串拆成词，任一词在 aria 里出现即视为「看到过」。 */
function appearsInObservation(target: string, aria: string): boolean {
  const haystack = aria.toLowerCase();
  const tokens = target
    .toLowerCase()
    .split(/[\s>#.[\]=:'"]+/)
    .filter((t) => t.length >= 3);
  if (!tokens.length) return haystack.includes(target.toLowerCase());
  return tokens.some((t) => haystack.includes(t));
}
