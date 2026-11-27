import { Module } from '@nestjs/common';
import { AgentLoop } from './agent-loop';
import { ConfirmGateway } from './confirm';
import { RunBus } from './events';
import { StepExecutor } from './step-executor';
import { StepRunner } from './step-runner';

@Module({
  providers: [StepExecutor, StepRunner, AgentLoop, RunBus, ConfirmGateway],
  exports: [StepExecutor, StepRunner, AgentLoop, RunBus, ConfirmGateway],
})
export class AgentModule {}
