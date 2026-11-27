import { Module } from '@nestjs/common';
import { StepRunner } from './step-runner';

@Module({
  providers: [StepRunner],
  exports: [StepRunner],
})
export class AgentModule {}
