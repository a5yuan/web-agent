import type { Locator, Page } from 'playwright';

export interface TargetArgs {
  selector?: string;
  role?: string;
  name?: string;
  text?: string;
  exact?: boolean;
}

/**
 * 目标元素解析优先级：selector > role+name > text。
 * MVP 只支持这三种，不引入 AI 定位 —— 定位失败要能被归因，而不是被第二次模型猜测掩盖。
 */
export function resolveTarget(page: Page, args: TargetArgs): Locator {
  if (args.selector) return page.locator(args.selector).first();
  if (args.role) return page.getByRole(args.role as any, { name: args.name, exact: args.exact }).first();
  if (args.text) return page.getByText(args.text, { exact: args.exact ?? false }).first();
  throw new Error('no target given: pass selector / role+name / text');
}
