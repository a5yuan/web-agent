import type { Page } from 'playwright';
import type { Observation } from '../types';

const MAX_CHARS = Number(process.env.OBS_MAX_CHARS ?? 6000);

/**
 * 观察 = accessibility tree 的裁剪文本。截图不进观察（ADR-0002）。
 *
 * 两级裁剪：
 * 1. 裁掉噪声角色（NOISE_ROLES，含 landmark 与 SPA 菜单）。
 *    books.toscrape 的侧边栏有 60 个分类链接，不裁的话一次观察就把预算吃光，
 *    模型看不到商品列表 —— 这类失败会被归因成「观察不足」，但根因在观察策略。
 * 2. 按字符预算截断，并把截断事实写进 Observation，避免模型以为看全了。
 *
 * 上一页 URL 由调用方传入，而不是存成模块级变量：
 * 1. step-executor 每个动作后也会调 observe，模块变量会被这次调用「消费」掉，
 *    主循环下一轮永远看不到变化。
 * 2. 评测一个进程连跑 20 个任务，模块状态会跨任务泄漏，新任务第一步就误报跳转。
 */
export async function observe(page: Page, previousUrl?: string): Promise<Observation> {
  const url = page.url();
  const title = await page.title().catch(() => '');

  let aria = '';
  try {
    aria = await page.locator('body').ariaSnapshot();
  } catch {
    aria = await page.locator('body').innerText().catch(() => '');
  }

  const normalized = aria.replace(/\n{3,}/g, '\n\n').trim();
  const pruned = pruneAria(normalized).replace(/\n{3,}/g, '\n\n').trim();
  const truncated = pruned.length > MAX_CHARS;

  const observation: Observation = {
    url,
    title,
    aria: truncated ? `${pruned.slice(0, MAX_CHARS)}\n…[truncated]` : pruned,
    truncated,
    rawChars: normalized.length,
    chars: Math.min(pruned.length, MAX_CHARS),
  };
  if (previousUrl !== undefined && previousUrl !== url) {
    observation.urlChangedFrom = previousUrl;
  }
  return observation;
}

/**
 * 噪声角色整块丢弃，其余保持原结构。
 *
 * 两类来源，各自有实测依据：
 * 1. 语义 landmark（banner / navigation / complementary / contentinfo）
 *    —— books.toscrape 的侧边栏有 60 个分类链接，不裁一次观察就把预算吃光。
 * 2. SPA 导航菜单（menubar / toolbar）
 *    —— 企业知识库（Element Plus）用 div + role=menubar 搭左侧菜单，8 个菜单项
 *       每个都是 img + text 两行，约 500 字符，而 landmark 裁剪对它完全无效
 *       （dashboard 裁剪前后都是 2,890）。ai-qa 页裁掉它之前是 5,977/6,000，
 *       只剩 23 字符余量，对话多聊两轮必然截断。
 */
const NOISE_ROLES = new Set([
  'banner',
  'navigation',
  'complementary',
  'contentinfo',
  'menubar',
  'toolbar',
]);

export function pruneAria(aria: string): string {
  const lines = aria.split('\n');
  const kept: string[] = [];
  let skippingIndent = -1;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const indent = line.length - line.trimStart().length;

    if (skippingIndent >= 0) {
      // 仍在被丢弃节点的子树里：缩进更深就继续跳
      if (indent > skippingIndent) continue;
      skippingIndent = -1;
    }

    const role = /^-\s+([a-zA-Z]+)\b/.exec(trimmed)?.[1]?.toLowerCase();
    if (role && NOISE_ROLES.has(role)) {
      skippingIndent = indent;
      continue;
    }
    kept.push(line);
  }

  return kept.join('\n');
}
