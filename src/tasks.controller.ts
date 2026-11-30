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
import { readFile } from 'node:fs/promises';
import path from 'node:path';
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
  async create(@Body() body: { task?: string; maxSteps?: number; previousRunId?: string }) {
    let task = (body?.task ?? '').trim();
    if (!task) throw new BadRequestException('task is required');
    if (task.length > 500) throw new BadRequestException('task too long');

    // 追加指令：把上一次的结论和最后几步带进上下文。只继承「文字」，不继承页面状态
    if (body?.previousRunId) {
      const context = await this.previousContext(body.previousRunId);
      if (context) task = `${context}

---
新指令（基于上面的上下文）：${task}`;
    }

    const runId = this.trace.newRunId('task');
    this.bus.open(runId);
    void this.loop.run(task, { runId, maxSteps: body?.maxSteps }).catch(() => undefined);

    return { runId, events: `/tasks/${runId}/events` };
  }

  private async previousContext(runId: string): Promise<string | null> {
    if (!this.trace.isSafeRunId(runId)) return null;
    const dir = path.join(process.env.TRACE_DIR ?? path.resolve(process.cwd(), 'traces'), runId);
    try {
      const summary = JSON.parse(await readFile(path.join(dir, 'summary.json'), 'utf8'));
      const lines = (await readFile(path.join(dir, 'trace.jsonl'), 'utf8'))
        .split(String.fromCharCode(10))
        .filter(Boolean)
        .slice(-3)
        .map((line) => {
          const r = JSON.parse(line);
          return `#${r.index} ${r.action} ${r.ok ? 'ok' : 'FAIL'} — ${r.summary}`;
        });
      const nl = String.fromCharCode(10);
      return [
        `上一次任务：${summary.task ?? ''}`,
        `结论（${summary.verdict ?? ''}）：${(summary.answer ?? '').slice(0, 600)}`,
        `最后几步：${nl}${lines.join(nl)}`,
      ].join(nl);
    } catch {
      return null;
    }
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
    const parsed = this.trace.evidenceName(file);
    if (!parsed) throw new BadRequestException('bad step file name');
    const filePath = this.trace.screenshotPath(runId, parsed.index, parsed.suffix);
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
