import { Global, Module } from '@nestjs/common';
import { ModelClient } from './model.client';

@Global()
@Module({
  providers: [ModelClient],
  exports: [ModelClient],
})
export class LlmModule {}
