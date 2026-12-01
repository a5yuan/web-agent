import type { Page } from 'playwright';
import type { Observation } from '../types';

const MAX_CHARS = Number(process.env.OBS_MAX_CHARS ?? 6000);

/**
 * 观察 = accessibility tree 的裁剪文本。截图不进观察（ADR-0002）。
 *
 * 两级裁剪：
 * 1. 裁掉 landmark 噪声（banner / navigation / complementary / contentinfo）。
 *    books.toscrape 的侧边栏有 60 个分类链接，不裁的话一次观察就把预算吃光，
 *    模型看不到商品列表 —— 这类失败会被归因成「观察不足」，但根因在观察策略。
 * 2. 按字符预算截断，并把截断事实写进 Observation，避免模型以为看全了。
 */
export async function observe(page: Page): Promise<Observation> {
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

  return {
    url,
    title,
    aria: truncated ? `${pruned.slice(0, MAX_CHARS)}\n…[truncated]` : pruned,
    truncated,
    rawChars: normalized.length,
    chars: Math.min(pruned.length, MAX_CHARS),
  };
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
