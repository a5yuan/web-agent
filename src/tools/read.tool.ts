import { Injectable } from '@nestjs/common';
import type { Tool, ToolContext, ToolResult } from '../types';
import { message } from './click.tool';

type Aggregate = 'max' | 'min' | 'sum' | 'avg';

/**
 * 读取 + 可选数值聚合。
 *
 * 为什么要有聚合：20 个价格里挑最大值，模型会漏项（实测 flt-04 就错报过）。
 * 比较是确定性运算，交给代码；模型负责决定「比什么」。
 */
@Injectable()
export class ReadTool implements Tool {
  name = 'read';
  description =
    '读取页面上匹配 selector 的元素的可见文本，按顺序返回数组。不传 selector 时读整个 body。' +
    '涉及价格、数量这类数值比较时，加 numeric=true 并指定 aggregate（max/min/sum/avg）或 sort（asc/desc），' +
    '由代码完成比较 —— 不要自己在一长串数字里挑最值。';
  inputSchema = {
    type: 'object',
    properties: {
      selector: { type: 'string', description: 'CSS 选择器，例如 ".product_pod .price_color"' },
      limit: { type: 'number', description: '最多读取多少条，默认 20' },
      maxChars: { type: 'number', description: '单条文本最大长度，默认 300' },
      numeric: { type: 'boolean', description: '从每条文本里抽出第一个数字参与比较' },
      aggregate: { type: 'string', enum: ['max', 'min', 'sum', 'avg'], description: '数值聚合方式' },
      sort: { type: 'string', enum: ['asc', 'desc'], description: '按数值排序' },
    },
  };

  async execute(
    args: {
      selector?: string;
      limit?: number;
      maxChars?: number;
      numeric?: boolean;
      aggregate?: Aggregate;
      sort?: 'asc' | 'desc';
    },
    ctx: ToolContext,
  ): Promise<ToolResult> {
    const limit = Math.min(args?.limit ?? 20, 200);
    const maxChars = args?.maxChars ?? 300;
    try {
      const locator = args?.selector ? ctx.page.locator(args.selector) : ctx.page.locator('body');
      const total = await locator.count();
      const items: string[] = [];
      for (let i = 0; i < Math.min(total, limit); i += 1) {
        const raw = (await locator.nth(i).innerText()).replace(/\s+/g, ' ').trim();
        if (raw) items.push(raw.length > maxChars ? `${raw.slice(0, maxChars)}…` : raw);
      }

      if (!items.length) {
        return {
          ok: false,
          summary: `no text matched ${args?.selector ?? 'body'}`,
          error: 'empty read',
          failureClass: 'observation',
        };
      }

      const wantsNumeric = args?.numeric || args?.aggregate || args?.sort;
      if (wantsNumeric) {
        return this.numericResult(items, args);
      }

      return {
        ok: true,
        summary: `read ${items.length}/${total} items from ${args?.selector ?? 'body'}`,
        data: items,
      };
    } catch (err) {
      return { ok: false, summary: 'read failed', error: message(err), failureClass: 'locator' };
    }
  }

  private numericResult(
    items: string[],
    args: { aggregate?: Aggregate; sort?: 'asc' | 'desc' },
  ): ToolResult {
    const parsed = items
      .map((text) => ({ text, value: firstNumber(text) }))
      .filter((v): v is { text: string; value: number } => v.value !== null);

    if (!parsed.length) {
      return {
        ok: false,
        summary: '未在文本中找到数字',
        error: 'no numeric value parsed',
        failureClass: 'observation',
      };
    }

    const values = parsed.map((p) => p.value);
    let ordered = parsed;
    if (args.sort) {
      ordered = [...parsed].sort((a, b) => (args.sort === 'asc' ? a.value - b.value : b.value - a.value));
    }

    if (!args.aggregate) {
      return {
        ok: true,
        summary: `parsed ${parsed.length} numbers, sorted ${args.sort}`,
        data: ordered.map((p) => `${p.value} — ${p.text}`),
      };
    }

    const agg = aggregateValues(values, args.aggregate);
    const hit = parsed.find((p) => p.value === agg);
    return {
      ok: true,
      summary: `${args.aggregate}(${parsed.length} 个数值) = ${agg}`,
      data: {
        op: args.aggregate,
        value: agg,
        matchedText: hit?.text ?? null,
        count: parsed.length,
        top3: ordered.slice(0, 3).map((p) => `${p.value} — ${p.text}`),
        all: parsed.map((p) => p.value),
      },
    };
  }
}

function aggregateValues(values: number[], op: Aggregate): number {
  switch (op) {
    case 'max':
      return Math.max(...values);
    case 'min':
      return Math.min(...values);
    case 'sum':
      return values.reduce((a, b) => a + b, 0);
    case 'avg':
      return Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2));
  }
}

/** 抽第一个数字，兼容 £13.99 / $7.99 / 1,234 / 3 星 */
function firstNumber(text: string): number | null {
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(text);
  if (!m) return null;
  const value = Number(m[0].replace(/,/g, ''));
  return Number.isFinite(value) ? value : null;
}
