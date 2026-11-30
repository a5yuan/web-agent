/**
 * 只拦「真的收不回来」的动作。
 *
 * 曾经把 checkout 也拦了，结果「进入结算页」这种纯导航被挡住 —— 门槛设错的代价和设太低一样大：
 * 拦得太宽，Agent 连正常流程都走不完。
 *
 * 注意 finish 是裸词匹配：saucedemo 的最终下单按钮就叫 "Finish"，不拦它等于不设防。
 */
const RISK_PATTERN =
  /place\s*order|submit\s*order|finish\s*order|complete\s*order|confirm\s*order|order\s*now|pay\s*now|make\s*payment|purchase|delete\s*account|remove\s*account|publish|\bfinish\b|提交订单|确认下单|立即支付|支付|下单|删除|发布|发送/i;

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
