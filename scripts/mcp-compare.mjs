/**
 * 端到端对照：同一个任务、同一个模型，分别用 Playwright MCP 和本项目跑一遍。
 *
 * 用法：node scripts/mcp-compare.mjs "<任务>"
 * 输出：MCP 侧的步数 / token / 答案；本项目侧请另跑 `node dist/scripts/run-task.js "<任务>"` 取数。
 *
 * 公平性说明（写进结论里）：
 * - 两边用同一个模型网关、同一句任务、同样的步数上限（8 步）
 * - 两边都能调用 finish 结束
 * - MCP 侧没有做任何提示词调优，模型拿到的是 MCP 原生的工具名和 schema
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const TASK = process.argv[2] ?? '打开 https://books.toscrape.com/ ，找出首页价格最低的书名和价格';
const MAX_STEPS = Number(process.argv[3] ?? 8);
const BASE_URL = process.env.MODEL_BASE_URL ?? 'http://127.0.0.1:3425/v1';
const MODEL = process.env.MODEL_NAME ?? 'auto/deepseek-v4.1-flash';

const child = spawn('npx', ['-y', '@playwright/mcp@latest', '--headless', '--isolated'], {
  shell: true,
  stdio: ['pipe', 'pipe', 'pipe'],
});

let buffer = '';
const waiting = new Map();
let nextId = 1;

child.stdout.on('data', (chunk) => {
  buffer += chunk.toString('utf8');
  let idx;
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id && waiting.has(msg.id)) {
        waiting.get(msg.id)(msg);
        waiting.delete(msg.id);
      }
    } catch {
      /* ignore */
    }
  }
});
child.stderr.on('data', () => undefined);

function rpc(method, params, timeoutMs = 90_000) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error(`${method} timeout`));
    }, timeoutMs);
    waiting.set(id, (msg) => {
      clearTimeout(timer);
      msg.error ? reject(new Error(JSON.stringify(msg.error).slice(0, 200))) : resolve(msg.result);
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
}

function notify(method, params) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
}

async function callModel(messages, tools) {
  const started = Date.now();
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages,
      temperature: 0.2,
      tools,
      tool_choice: 'auto',
    }),
  });
  if (!res.ok) throw new Error(`model http ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json();
  return {
    message: body.choices?.[0]?.message ?? {},
    usage: {
      prompt: body.usage?.prompt_tokens ?? 0,
      completion: body.usage?.completion_tokens ?? 0,
      cached: body.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    },
    latencyMs: Date.now() - started,
  };
}

const FINISH = {
  type: 'function',
  function: {
    name: 'finish',
    description: '任务完成时调用，answer 写最终结果',
    parameters: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
  },
};

const summary = { task: TASK, model: MODEL, steps: 0, usage: { prompt: 0, completion: 0, cached: 0 }, answer: '', toolErrors: 0, durationMs: 0 };

try {
  const t0 = Date.now();

  await rpc('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'compare', version: '0.1.0' },
  });
  notify('notifications/initialized', {});

  const listed = await rpc('tools/list', {});
  const tools = [
    ...listed.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.inputSchema ?? { type: 'object', properties: {} } },
    })),
    FINISH,
  ];

  const system = [
    '你是浏览器操作 Agent。每轮只调用一个工具。',
    '信息够了就调用 finish，把结果写进 answer。',
    `步数上限 ${MAX_STEPS}。`,
  ].join('\n');

  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: TASK },
  ];

  while (summary.steps < MAX_STEPS) {
    const out = await callModel(messages, tools);
    summary.usage.prompt += out.usage.prompt;
    summary.usage.completion += out.usage.completion;
    summary.usage.cached += out.usage.cached;

    const call = out.message.tool_calls?.[0];
    if (!call) {
      messages.push({ role: 'assistant', content: out.message.content ?? '' });
      messages.push({ role: 'user', content: '必须调用一个工具。' });
      summary.steps += 1;
      continue;
    }

    const args = JSON.parse(call.function.arguments || '{}');
    summary.steps += 1;

    if (call.function.name === 'finish') {
      summary.answer = String(args.answer ?? '');
      break;
    }

    messages.push({
      role: 'assistant',
      content: out.message.content ?? '',
      tool_calls: [call],
    });

    try {
      const result = await rpc('tools/call', { name: call.function.name, arguments: args });
      const text = (result.content ?? [])
        .map((c) => (c.type === 'text' ? c.text : `[${c.type}]`))
        .join('\n');
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: text.slice(0, 20_000),
      });
    } catch (err) {
      summary.toolErrors += 1;
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: `ERROR: ${String(err).slice(0, 200)}`,
      });
    }
  }

  summary.durationMs = Date.now() - t0;
} catch (err) {
  summary.error = String(err).slice(0, 300);
} finally {
  child.kill();
  // 结果自动落盘，避免手工转录出错
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  mkdirSync('evals/comparisons', { recursive: true });
  const file = `evals/comparisons/mcp-${stamp}.json`;
  writeFileSync(file, JSON.stringify({ ...summary, impl: 'playwright-mcp' }, null, 2), 'utf8');
  console.log(JSON.stringify({ ...summary, savedTo: file }, null, 2));
  process.exit(0);
}
