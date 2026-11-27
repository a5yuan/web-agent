import { Injectable } from '@nestjs/common';
import type { Tool, ToolContext, ToolResult } from '../types';

@Injectable()
export class GotoTool implements Tool {
  name = 'goto';
  description = '在浏览器中打开一个 URL。返回 HTTP 状态码与最终地址。';
  inputSchema = {
    type: 'object',
    properties: {
      url: { type: 'string', description: '要访问的完整 URL' },
    },
    required: ['url'],
  };

  async execute(args: { url: string }, ctx: ToolContext): Promise<ToolResult> {
    if (!args?.url) {
      return { ok: false, summary: 'goto 缺少 url', error: 'missing url', failureClass: 'planning' };
    }
    const res = await ctx.page.goto(args.url, { waitUntil: 'domcontentloaded' });
    await ctx.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    const status = res?.status() ?? 0;
    return {
      ok: status > 0 && status < 400,
      summary: `GET ${args.url} → ${status}`,
      data: { status, finalUrl: ctx.page.url() },
      failureClass: status >= 400 ? 'locator' : undefined,
      error: status >= 400 ? `http ${status}` : undefined,
    };
  }
}
