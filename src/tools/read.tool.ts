import { Injectable } from '@nestjs/common';
import type { Tool, ToolContext, ToolResult } from '../types';
import { message } from './click.tool';

@Injectable()
export class ReadTool implements Tool {
  name = 'read';
  description =
    '读取页面上匹配 selector 的元素的可见文本，按顺序返回数组。不传 selector 时读整个 body。用于提取数据，不做推理。';
  inputSchema = {
    type: 'object',
    properties: {
      selector: { type: 'string', description: 'CSS 选择器，例如 ".product_pod h3 a"' },
      limit: { type: 'number', description: '最多返回多少条，默认 20' },
      maxChars: { type: 'number', description: '单条文本最大长度，默认 300' },
    },
  };

  async execute(
    args: { selector?: string; limit?: number; maxChars?: number },
    ctx: ToolContext,
  ): Promise<ToolResult> {
    const limit = Math.min(args?.limit ?? 20, 200);
    const maxChars = args?.maxChars ?? 300;
    try {
      const locator = args?.selector ? ctx.page.locator(args.selector) : ctx.page.locator('body');
      const total = await locator.count();
      const items: string[] = [];
      for (let i = 0; i < Math.min(total, limit); i += 1) {
        const raw = (await locator.nth(i).innerText()).replace(/\s+/g, ' ').trim();
        if (raw) items.push(raw.length > maxChars ? `${raw.slice(0, maxChars)}…` : raw);
      }
      return {
        ok: items.length > 0,
        summary: items.length
          ? `read ${items.length}/${total} items from ${args?.selector ?? 'body'}`
          : `no text matched ${args?.selector ?? 'body'}`,
        data: items,
        failureClass: items.length ? undefined : 'observation',
        error: items.length ? undefined : 'empty read',
      };
    } catch (err) {
      return { ok: false, summary: 'read failed', error: message(err), failureClass: 'locator' };
    }
  }
}
