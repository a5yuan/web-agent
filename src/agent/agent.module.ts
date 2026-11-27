import { Module } from '@nestjs/common';
import { AgentLoop } from './agent-loop';
import { RunBus } from './events';
import { StepExecutor } from './step-executor';
import { StepRunner } from './step-runner';

@Module({
  providers: [StepExecutor, StepRunner, AgentLoop, RunBus],
  exports: [StepExecutor, StepRunner, AgentLoop, RunBus],
})
export class AgentModule {}
