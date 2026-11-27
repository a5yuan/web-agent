import {
  BadRequestException,
  Body,
  Controller,
  Get,
  MessageEvent,
  NotFoundException,
  Param,
  Post,
  Sse,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { AgentLoop } from './agent/agent-loop';
import { RunBus } from './agent/events';
import { TraceService } from './trace/trace.service';

/**
 * 事件协议（D3）：
 *   POST /tasks              → { runId, events: "/tasks/<runId>/events" }
 *   GET  /tasks/:id/events   → SSE，事件类型见 AgentEvent
 *   GET  /tasks/:id          → 事件计数与是否结束（给断线重连用）
 */
@Controller('tasks')
export class TasksController {
  constructor(
    private readonly loop: AgentLoop,
    private readonly bus: RunBus,
    private readonly trace: TraceService,
  ) {}

  @Post()
  create(@Body() body: { task?: string; maxSteps?: number }) {
    const task = (body?.task ?? '').trim();
    if (!task) throw new BadRequestException('task is required');

    const runId = this.trace.newRunId('task');
    this.bus.open(runId);
    void this.loop
      .run(task, { runId, maxSteps: body?.maxSteps })
      .catch(() => undefined);

    return { runId, events: `/tasks/${runId}/events` };
  }

  @Sse(':runId/events')
  events(@Param('runId') runId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const unsubscribe = this.bus.subscribe(
        runId,
        (event) => subscriber.next({ data: event } as MessageEvent),
        () => subscriber.complete(),
      );
      return () => unsubscribe();
    });
  }

  @Get(':runId')
  status(@Param('runId') runId: string) {
    const status = this.bus.status(runId);
    if (!status) throw new NotFoundException(`run ${runId} not found`);
    return { runId, ...status };
  }
}
