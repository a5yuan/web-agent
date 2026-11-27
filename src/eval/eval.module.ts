import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { EvalRunner } from './runner';
import { Verifier } from './verifier';

@Module({
  imports: [AgentModule],
  providers: [Verifier, EvalRunner],
  exports: [Verifier, EvalRunner],
})
export class EvalModule {}
