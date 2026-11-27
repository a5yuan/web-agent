import { Injectable } from '@nestjs/common';
import type { Tool } from '../types';
import { ClickTool } from './click.tool';
import { GotoTool } from './goto.tool';
import { ReadTool } from './read.tool';
import { ScreenshotTool } from './screenshot.tool';
import { TypeTool } from './type.tool';

/**
 * 工具白名单。原子动作只有五个，加第六个之前先问：它是新的语义，还是两个动作的拼接？
 * 拼接的工具会让失败归因失去锐度（PROJECT-BRIEF D6）。
 */
@Injectable()
export class ToolRegistry {
  private readonly tools: Map<string, Tool>;

  constructor(
    private readonly goto: GotoTool,
    private readonly click: ClickTool,
    private readonly type: TypeTool,
    private readonly read: ReadTool,
    private readonly screenshot: ScreenshotTool,
  ) {
    this.tools = new Map(
      [this.goto, this.click, this.type, this.read, this.screenshot].map((t) => [t.name, t]),
    );
  }

  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  /** D2 会把它直接序列化进 function calling 的 tools 字段 */
  definitions() {
    return [...this.tools.values()].map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    }));
  }
}
