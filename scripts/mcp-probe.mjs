/**
 * 探针：启动 Playwright MCP，量三件事 —— 工具数量、工具描述总字符、单页快照字符数。
 * 只做测量，不评价好坏。用法：node scripts/mcp-probe.mjs
 */
import { spawn } from 'node:child_process';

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
      /* 非 JSON 行忽略 */
    }
  }
});

child.stderr.on('data', () => undefined);

function rpc(method, params, timeoutMs = 60_000) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error(`${method} timeout`));
    }, timeoutMs);
    waiting.set(id, (msg) => {
      clearTimeout(timer);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
}

function notify(method, params) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
}

const out = {};

try {
  await rpc('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'probe', version: '0.1.0' },
  });
  notify('notifications/initialized', {});

  const tools = await rpc('tools/list', {});
  out.toolCount = tools.tools.length;
  out.toolNameChars = tools.tools.reduce((n, t) => n + t.name.length, 0);
  out.schemaChars = JSON.stringify(tools.tools).length;
  out.sampleTools = tools.tools.slice(0, 8).map((t) => t.name);

  const findTool = (needle) => tools.tools.find((t) => t.name.includes(needle))?.name;
  const navTool = findTool('navigate');
  const snapTool = findTool('snapshot');

  out.navigateTool = navTool;
  out.snapshotTool = snapTool;

  if (navTool) {
    await rpc('tools/call', {
      name: navTool,
      arguments: { url: 'https://books.toscrape.com/' },
    }, 90_000);
  }

  if (snapTool) {
    const snap = await rpc('tools/call', { name: snapTool, arguments: {} }, 90_000);
    const text = JSON.stringify(snap);
    out.snapshotChars = text.length;
    out.snapshotPreview = text.slice(0, 200);
  }
} catch (err) {
  out.error = String(err).slice(0, 300);
} finally {
  child.kill();
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}
