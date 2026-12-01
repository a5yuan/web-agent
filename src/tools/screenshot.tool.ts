import { Injectable } from '@nestjs/common';
import type { Tool, ToolContext, ToolResult } from '../types';
import { message } from './click.tool';

@Injectable()
export class ScreenshotTool implements Tool {
  name = 'screenshot';
  description =
    '给人类留证的截图：只在需要让人看到页面外观时调用，例如任务收尾或关键页面确认。不是每步都要调；取数据用 read，不要用 screenshot 代替读取。';
  inputSchema = {
    type: 'object',
    properties: {
      name: { type: 'string', description: '证据标签，例如 "page2"' },
      fullPage: { type: 'boolean', description: '是否整页截图，默认 false' },
    },
  };

  async execute(
    args: { name?: string; fullPage?: boolean },
    ctx: ToolContext,
  ): Promise<ToolResult> {
    try {
      const buffer = await ctx.page.screenshot({ type: 'png', fullPage: args?.fullPage ?? false });
      const file = await ctx.trace.saveScreenshot(ctx.runId, ctx.stepIndex, buffer);
      return { ok: true, summary: `screenshot ${args?.name ?? file}`, data: { file, bytes: buffer.length } };
    } catch (err) {
      return { ok: false, summary: 'screenshot failed', error: message(err), failureClass: 'unknown' };
    }
  }
}
