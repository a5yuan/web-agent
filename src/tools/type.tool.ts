import { Injectable } from '@nestjs/common';
import type { Tool, ToolContext, ToolResult } from '../types';
import { resolveTarget, type TargetArgs } from './locator';
import { message } from './click.tool';

@Injectable()
export class TypeTool implements Tool {
  name = 'type';
  description =
    '把文本填入输入框（覆盖原值）；目标若是下拉框（<select>），自动切换为「按选项文本选择」，传 value 写选项文字即可。' +
    '只填不提交 —— 提交必须由人工确认点放行，本工具没有提交能力。';
  inputSchema = {
    type: 'object',
    properties: {
      selector: { type: 'string' },
      role: { type: 'string' },
      name: { type: 'string' },
      text: { type: 'string' },
      value: { type: 'string', description: '要填入的文本' },
    },
    required: ['value'],
  };

  async execute(args: TargetArgs & { value: string }, ctx: ToolContext): Promise<ToolResult> {
    if (typeof args?.value !== 'string') {
      return { ok: false, summary: 'type 缺少 value', error: 'missing value', failureClass: 'planning' };
    }
    try {
      const locator = resolveTarget(ctx.page, args);
      await locator.waitFor({ state: 'visible' });
      const box = await locator
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight };
        })
        .catch(() => null);

      // 下拉框不能 fill：按选项文本选择，失败再退回按 value 选择
      const tag = await locator.evaluate((el) => el.tagName.toLowerCase()).catch(() => '');
      if (tag === 'select') {
        try {
          await locator.selectOption({ label: args.value });
        } catch {
          await locator.selectOption(args.value);
        }
        const chosen = await locator.evaluate((el: any) => el.selectedOptions?.[0]?.text ?? '');
        return { ok: true, summary: `selected "${args.value}" (now "${chosen}")`, data: { value: args.value, chosen, box } };
      }

      await locator.fill(args.value);
      return { ok: true, summary: `filled ${args.value.length} chars`, data: { value: args.value, box } };
    } catch (err) {
      return { ok: false, summary: 'type failed', error: message(err), failureClass: 'locator' };
    }
  }
}
