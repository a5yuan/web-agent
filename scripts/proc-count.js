// 数一下各类进程，判断是不是残留把机器拖慢了
const { execSync } = require('child_process');

const out = execSync('tasklist /FO CSV /NH', { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const counts = {};
for (const line of out.split('\n')) {
  const m = /^"([^"]+)"/.exec(line.trim());
  if (!m) continue;
  counts[m[1]] = (counts[m[1]] ?? 0) + 1;
}

const interesting = ['chrome.exe', 'node.exe', 'msedge.exe', 'conhost.exe', 'cmd.exe'];
for (const k of interesting) console.log(k.padEnd(14), counts[k] ?? 0);

const total = Object.values(counts).reduce((a, b) => a + b, 0);
console.log('总进程数'.padEnd(14), total);
