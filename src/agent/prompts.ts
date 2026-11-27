import type { Observation } from '../types';

/**
 * 提示词只有三段：身份与边界、当前观察、最近几步的结果。
 * 刻意不塞完整历史 —— 浏览器任务的每步观察就有几千字符，全量历史会先把成本打爆（本项目的成本线要能对外说）。
 */
export function systemPrompt(maxSteps: number): string {
  return [
    '你是一个浏览器操作 Agent。你只能通过工具操作页面，看不到页面渲染结果，只能看到 accessibility tree。',
    '',
    '规则：',
    '1. 每轮只调用一个工具。先观察再动手，不要凭猜测指定 selector。',
    '2. 目标元素必须能在当前观察里找到依据；找不到就换定位方式（selector / role+name / text）或先翻页、先导航。',
    '3. 绝不执行提交、删除、支付类操作；填表填完即停，用 finish 报告并说明「等待人工确认」。',
    '4. 信息够了就调用 finish，把结果写进 answer。不要为了多走几步而空转。',
    '5. 如果工具报错，先判断是定位问题还是观察不足，再换策略；同样的动作同样的参数不要重试超过一次。',
    `6. 步数预算 ${maxSteps}，超预算会被强制终止并判为失败。`,
  ].join('\n');
}

export function observationBlock(obs: Observation): string {
  return [
    `URL: ${obs.url}`,
    `TITLE: ${obs.title}`,
    obs.truncated ? '（注意：本次观察已被截断，页面还有未展示的部分）' : '',
    'ACCESSIBILITY TREE:',
    obs.aria || '(空)',
  ]
    .filter(Boolean)
    .join('\n');
}

export function taskBlock(task: string, step: number, maxSteps: number): string {
  return [`任务：${task}`, `当前是第 ${step}/${maxSteps} 步。`].join('\n');
}

export function feedbackBlock(lines: string[]): string {
  return lines.length ? `最近几步：\n${lines.join('\n')}` : '（还没有执行过动作）';
}
