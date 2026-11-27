/**
 * 风险动作识别。只看意图词，不看站点 —— 换站点也成立。
 * 命中就必须走人工确认点，模型没有权限绕过。
 */
const RISK_PATTERN =
  /place\s*order|submit\s*order|pay|payment|checkout|purchase|delete|remove\s*account|confirm\s*order|send\s*message|publish|提交|支付|下单|删除|发布|发送/i;

export interface RiskHit {
  risky: boolean;
  keyword: string;
  reason: string;
}

export function assessRisk(action: string, args: Record<string, unknown>): RiskHit {
  if (action !== 'click') return { risky: false, keyword: '', reason: '' };
  const haystack = [args.text, args.name, args.selector, args.value]
    .filter((v): v is string => typeof v === 'string')
    .join(' | ');
  const match = RISK_PATTERN.exec(haystack);
  if (!match) return { risky: false, keyword: '', reason: '' };
  return {
    risky: true,
    keyword: match[0],
    reason: `命中不可逆动作关键词「${match[0]}」，需要人工确认`,
  };
}
