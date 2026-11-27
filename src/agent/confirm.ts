import { Injectable } from '@nestjs/common';

interface Pending {
  resolve: (approved: boolean) => void;
  timer: NodeJS.Timeout;
}

/** 人工确认点：循环停在这里等前端点同意/拒绝，超时按拒绝处理。 */
@Injectable()
export class ConfirmGateway {
  private readonly pending = new Map<string, Pending>();

  wait(runId: string, timeoutMs = Number(process.env.CONFIRM_TIMEOUT_MS ?? 120_000)): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(runId);
        resolve(false);
      }, timeoutMs);
      this.pending.set(runId, { resolve, timer });
    });
  }

  /**
   * 只有「pending 存在」时才算有效决议：没人等的时候收到 approve 不能算数，
   * 否则前端重放一个旧请求就能绕过确认。
   */
  resolve(runId: string, approved: boolean): boolean {
    const pending = this.pending.get(runId);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.pending.delete(runId);
    pending.resolve(approved);
    return true;
  }

  isWaiting(runId: string): boolean {
    return this.pending.has(runId);
  }
}
