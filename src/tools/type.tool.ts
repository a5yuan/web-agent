import { Injectable } from '@nestjs/common';
import type { Tool, ToolContext, ToolResult } from '../types';
import { resolveTarget, type TargetArgs } from './locator';
import { message } from './click.tool';

@Injectable()
export class TypeTool implements Tool {
  name = 'type';
  description =
    '把文本填入输入框（覆盖原值）。只填不提交 —— 提交必须由人工确认点放行，本工具没有提交能力。';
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
      await locator.fill(args.value);
      return { ok: true, summary: `filled ${args.value.length} chars`, data: { value: args.value } };
    } catch (err) {
      return { ok: false, summary: 'type failed', error: message(err), failureClass: 'locator' };
    }
  }
}
