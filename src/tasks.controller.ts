import {
  BadRequestException,
  Body,
  Controller,
  Get,
  MessageEvent,
  NotFoundException,
  Param,
  Post,
  Res,
  Sse,
} from '@nestjs/common';
import type { Response } from 'express';
import { existsSync } from 'node:fs';
import { Observable } from 'rxjs';
import { AgentLoop } from './agent/agent-loop';
import { ConfirmGateway } from './agent/confirm';
import { RunBus } from './agent/events';
import { TraceService } from './trace/trace.service';

/**
 * 事件协议（D3/D5）：
 *   POST /tasks                     → { runId, events }
 *   GET  /tasks/:id/events          → SSE
 *   POST /tasks/:id/confirm         → { approved } 人工确认点决议
 *   GET  /tasks/:id/steps/:n.png    → 该步证据截图
 */
@Controller('tasks')
export class TasksController {
  constructor(
    private readonly loop: AgentLoop,
    private readonly bus: RunBus,
    private readonly trace: TraceService,
    private readonly confirms: ConfirmGateway,
  ) {}

  @Post()
  create(@Body() body: { task?: string; maxSteps?: number }) {
    const task = (body?.task ?? '').trim();
    if (!task) throw new BadRequestException('task is required');
    if (task.length > 500) throw new BadRequestException('task too long');

    const runId = this.trace.newRunId('task');
    this.bus.open(runId);
    void this.loop.run(task, { runId, maxSteps: body?.maxSteps }).catch(() => undefined);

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

  @Post(':runId/confirm')
  confirm(@Param('runId') runId: string, @Body() body: { approved?: boolean }) {
    if (typeof body?.approved !== 'boolean') {
      throw new BadRequestException('approved must be boolean');
    }
    const accepted = this.confirms.resolve(runId, body.approved);
    if (!accepted) throw new BadRequestException('no pending confirmation for this run');
    return { runId, approved: body.approved };
  }

  @Get(':runId/steps/:file')
  step(@Param('runId') runId: string, @Param('file') file: string, @Res() res: Response) {
    const match = /^step-(\d{2})\.png$/.exec(file);
    if (!match) throw new BadRequestException('bad step file name');
    const filePath = this.trace.screenshotPath(runId, Number(match[1]));
    if (!filePath || !existsSync(filePath)) throw new NotFoundException('screenshot not found');
    res.type('png').sendFile(filePath);
  }

  @Get(':runId')
  status(@Param('runId') runId: string) {
    const status = this.bus.status(runId);
    if (!status) throw new NotFoundException(`run ${runId} not found`);
    return { runId, waitingConfirm: this.confirms.isWaiting(runId), ...status };
  }
}
