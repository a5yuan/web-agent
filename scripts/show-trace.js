// 打印某个 run 的步骤摘要：node scripts/show-trace.js <runId>
const fs = require('fs');
const path = require('path');

const runId = process.argv[2];
if (!runId) {
  console.error('用法: node scripts/show-trace.js <runId 或 trace 目录>');
  process.exit(2);
}
const dir = fs.existsSync(runId) ? runId : path.join('traces', runId);
const file = path.join(dir, 'trace.jsonl');
if (!fs.existsSync(file)) {
  console.error('找不到:', file);
  process.exit(2);
}

for (const line of fs.readFileSync(file, 'utf8').trim().split('\n')) {
  if (!line.trim()) continue;
  const r = JSON.parse(line);
  const args = r.args || {};
  const target = args.selector || args.name || args.text || args.url || '';
  const flag = r.ok ? ' ' : 'X';
  console.log(
    `${String(r.index).padStart(2)} ${flag} ${String(r.action).padEnd(10)} ${String(target).slice(0, 46).padEnd(48)} ${String(r.summary || '').slice(0, 60)}`,
  );
}
