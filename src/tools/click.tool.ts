import { Injectable } from '@nestjs/common';
import type { Tool, ToolContext, ToolResult } from '../types';
import { resolveTarget, type TargetArgs } from './locator';

@Injectable()
export class ClickTool implements Tool {
  name = 'click';
  description =
    '点击页面上的一个元素。用 selector（CSS）、role+name（无障碍名）或 text 指定目标。元素不存在或不可见时返回失败，不自动猜第二个目标。';
  inputSchema = {
    type: 'object',
    properties: {
      selector: { type: 'string' },
      role: { type: 'string' },
      name: { type: 'string' },
      text: { type: 'string' },
      exact: { type: 'boolean' },
    },
  };

  async execute(args: TargetArgs, ctx: ToolContext): Promise<ToolResult> {
    try {
      const locator = resolveTarget(ctx.page, args);
      await locator.waitFor({ state: 'visible' });
      await locator.scrollIntoViewIfNeeded();
      await locator.click();
      await ctx.page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => undefined);
      return { ok: true, summary: `click ${describe(args)} ok`, data: { url: ctx.page.url() } };
    } catch (err) {
      return {
        ok: false,
        summary: `click ${describe(args)} failed`,
        error: message(err),
        failureClass: 'locator',
      };
    }
  }
}

function describe(args: TargetArgs): string {
  return args.selector ?? (args.role ? `${args.role}[${args.name ?? ''}]` : `"${args.text ?? ''}"`);
}

export function message(err: unknown): string {
  return err instanceof Error ? err.message.split('\n')[0] : String(err);
}
