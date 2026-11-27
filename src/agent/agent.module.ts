import { Module } from '@nestjs/common';
import { AgentLoop } from './agent-loop';
import { StepExecutor } from './step-executor';
import { StepRunner } from './step-runner';

@Module({
  providers: [StepExecutor, StepRunner, AgentLoop],
  exports: [StepExecutor, StepRunner, AgentLoop],
})
export class AgentModule {}
