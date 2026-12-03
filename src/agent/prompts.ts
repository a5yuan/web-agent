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
    '2b. 观察开头出现 [URL 已变：…] 时，页面在上一动作后跳转了：按本次观察重新定位，禁止沿用上一步的元素。',
    '2c. 禁止凭框架经验猜 CSS 类名（例如 .ant-layout-sider 是 Ant Design，本站多为 Element Plus 的 .el-*；即便同框架，类名也不等于观察里出现的结构）。selector 里的关键类名必须能在当前观察中找到出处，否则改用 role+name 或文本定位。',
    '2d. read 连续两次读空，说明定位方式错了，不要再试第三个猜出来的选择器——先 read body 把页面看清楚。',
    '3. 区分可逆与不可逆：登录、搜索、翻页、加购、填表这些可逆操作直接做；下单、支付、删除、发布、发送这类不可逆操作必须停下，用 finish 说明「等待人工确认」。',
    '3b. 任务要求「登录」「进入某页」「筛选」时，该点的按钮要正常点下去，不要停在填完表就交差。',
    '4. 信息够了就调用 finish，把结果写进 answer。不要为了多走几步而空转。',
    '5. 如果工具报错，先判断是定位问题还是观察不足，再换策略；同样的动作同样的参数不要重试超过一次。',
    '6. read 返回的数据已经在「最近几步」里了，不要为了同一个 selector 反复读取，也不要换 limit 重读。数据够了就直接算、直接 finish。',
    '6b. 需要比大小（最高价、最低价、数量统计）时，用 read 的 numeric + aggregate（max/min/sum/avg）或 sort，让工具算，不要自己在一长串数字里挑。',
    `7. 步数预算 ${maxSteps}，超预算会被强制终止并判为失败。`,
  ].join('\n');
}

export function observationBlock(obs: Observation): string {
  // 只显示 pathname + search + hash：完整 URL 下一行本来就有，两个全长 URL 挤在一行会盖掉真正的跳转信息
  const changed = obs.urlChangedFrom
    ? `[URL 已变：${urlPath(obs.urlChangedFrom)} → ${urlPath(obs.url)}]`
    : '';
  return [
    changed,
    `URL: ${obs.url}`,
    `TITLE: ${obs.title}`,
    obs.truncated ? '（注意：本次观察已被截断，页面还有未展示的部分）' : '',
    'ACCESSIBILITY TREE:',
    obs.aria || '(空)',
  ]
    .filter(Boolean)
    .join('\n');
}

function urlPath(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return raw;
  }
}

export function taskBlock(task: string, step: number, maxSteps: number): string {
  return [`任务：${task}`, `当前是第 ${step}/${maxSteps} 步。`].join('\n');
}

export function feedbackBlock(lines: string[]): string {
  return lines.length ? `最近几步：\n${lines.join('\n')}` : '（还没有执行过动作）';
}
