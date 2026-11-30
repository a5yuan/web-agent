import { Injectable } from '@nestjs/common';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Observation, TraceRecord } from '../types';

/**
 * 一次任务 = 一个 traces/<runId>/ 目录：
 *   trace.jsonl        每步一行，可被评测脚本直接读
 *   obs-01.json        该步的 accessibility tree 快照
 *   step-01.png        该步的证据截图
 */
@Injectable()
export class TraceService {
  private readonly root = process.env.TRACE_DIR ?? path.resolve(process.cwd(), 'traces');

  newRunId(prefix = 'run'): string {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const rand = Math.random().toString(36).slice(2, 6);
    return `${prefix}-${ts}-${rand}`;
  }

  async initRun(runId: string): Promise<string> {
    const dir = path.join(this.root, runId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'trace.jsonl'), '', 'utf8');
    return dir;
  }

  async append(record: TraceRecord): Promise<void> {
    const dir = path.join(this.root, record.runId);
    await appendFile(path.join(dir, 'trace.jsonl'), `${JSON.stringify(record)}\n`, 'utf8');
  }

  async saveObservation(runId: string, index: number, obs: Observation): Promise<string> {
    const name = `obs-${pad(index)}.json`;
    await writeFile(
      path.join(this.root, runId, name),
      JSON.stringify(obs, null, 2),
      'utf8',
    );
    return name;
  }

  async saveScreenshot(runId: string, index: number, buffer: Buffer, suffix = ''): Promise<string> {
    const tail = suffix === 'before' ? '-before' : '';
    const name = `step-${pad(index)}${tail}.png`;
    await writeFile(path.join(this.root, runId, name), buffer);
    return name;
  }

  /** 校验 runId 形状，防止路径穿越 */
  isSafeRunId(runId: string): boolean {
    return /^[a-zA-Z0-9._-]{1,120}$/.test(runId);
  }

  screenshotPath(runId: string, index: number, suffix = ''): string | null {
    if (!this.isSafeRunId(runId)) return null;
    if (!Number.isInteger(index) || index < 1 || index > 999) return null;
    const tail = suffix === 'before' ? '-before' : '';
    return path.join(this.root, runId, `step-${String(index).padStart(2, '0')}${tail}.png`);
  }

  /** 通用证据文件名校验：step-01.png / step-01-before.png */
  evidenceName(name: string): { index: number; suffix: string } | null {
    const m = /^step-(\d{2})(-before)?\.png$/.exec(name);
    if (!m) return null;
    return { index: Number(m[1]), suffix: m[2] ? 'before' : '' };
  }

  async saveSummary(runId: string, summary: unknown): Promise<void> {
    await writeFile(
      path.join(this.root, runId, 'summary.json'),
      JSON.stringify(summary, null, 2),
      'utf8',
    );
  }
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
