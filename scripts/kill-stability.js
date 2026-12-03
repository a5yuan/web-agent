// 找到并杀掉卡住的 run-eval / stability-run 进程（不动 web-agent 服务本身）
const { execSync } = require('child_process');

const ps = execSync('wmic process where "name=\'node.exe\'" get ProcessId,CommandLine /format:csv', {
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
});

const lines = ps.split('\n').filter(Boolean);
let killed = 0;
for (const line of lines) {
  if (!/stability-run|run-eval\.js/.test(line)) continue;
  const parts = line.trim().split(',');
  const pid = parts[parts.length - 1];
  if (!/^\d+$/.test(pid)) continue;
  console.log('杀进程', pid, ':', line.slice(0, 120));
  try {
    execSync(`taskkill /PID ${pid} /F /T`, { stdio: 'ignore' });
    killed += 1;
  } catch (e) {
    console.log('  失败:', e.message.split('\n')[0]);
  }
}
console.log('共杀掉', killed, '个');
