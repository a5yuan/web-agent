import { Global, Module } from '@nestjs/common';
import { ClickTool } from './click.tool';
import { GotoTool } from './goto.tool';
import { ReadTool } from './read.tool';
import { ScreenshotTool } from './screenshot.tool';
import { ToolRegistry } from './tool.registry';
import { TypeTool } from './type.tool';

@Global()
@Module({
  providers: [GotoTool, ClickTool, TypeTool, ReadTool, ScreenshotTool, ToolRegistry],
  exports: [ToolRegistry],
})
export class ToolsModule {}
