import { Module } from '@nestjs/common';
import { AgentModule } from './agent/agent.module';
import { BrowserModule } from './browser/browser.module';
import { EvalModule } from './eval/eval.module';
import { HealthController } from './health.controller';
import { RunsController } from './runs.controller';
import { TasksController } from './tasks.controller';
import { LlmModule } from './llm/llm.module';
import { ToolsModule } from './tools/tools.module';
import { TraceModule } from './trace/trace.module';

@Module({
  imports: [BrowserModule, TraceModule, LlmModule, ToolsModule, AgentModule, EvalModule],
  controllers: [HealthController, TasksController, RunsController],
})
export class AppModule {}
