// 多轮稳定性：同一套知识库回归集连跑 N 轮，统计每条任务的稳定性与方差
// 用法: node scripts/stability-run.js [轮数，默认 3]
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROUNDS = Number(process.argv[2] ?? 3);
const REPORT = 'evals/reports/latest.json';
const OUTDIR = 'evals/reports';

function runOnce(round) {
  console.log(`\n${'='.repeat(60)}\n第 ${round}/${ROUNDS} 轮开始 ${new Date().toISOString()}\n${'='.repeat(60)}`);
  const roundStart = new Date().toISOString();
  const t0 = Date.now();
  const r = spawnSync('node', ['dist/scripts/run-eval.js', '--site', 'knowledge-hub'], {
    stdio: 'inherit',
    shell: false,
  });
  const sec = Math.round((Date.now() - t0) / 1000);
  console.log(`第 ${round} 轮结束: exit=${r.status} 用时 ${sec}s`);

  /**
   * 关键校验：不能只看到 latest.json 存在就当成"这一轮跑完了"。
   * 实测踩过——后端中途挂掉时 run-eval 4 秒就退出（exit=2），
   * latest.json 还是上一轮的旧文件，脚本却把它复制成 r2/r3，
   * 于是三轮成绩完全相同、"标准差 0.0"，看起来像"极其稳定"，其实是只跑了一轮。
   *
   * 判据：报告里的 startedAt 必须晚于本轮开始时间。
   */
  if (!fs.existsSync(REPORT)) {
    console.log(`  !! 第 ${round} 轮没有产出报告，判为失败`);
    return null;
  }
  const raw = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
  if (!(raw.startedAt >= roundStart)) {
    console.log(
      `  !! 第 ${round} 轮的报告是旧的（startedAt=${raw.startedAt} < 本轮开始 ${roundStart}），` +
        `说明这一轮没真正跑起来，不采信`,
    );
    return null;
  }
  if (r.status !== 0 && raw.passed === raw.total) {
    console.log('  !! exit 非 0 但报告全过，可疑，不采信');
    return null;
  }

  const dst = path.join(OUTDIR, `stability-r${round}.json`);
  fs.writeFileSync(dst, JSON.stringify(raw, null, 2), 'utf8');
  console.log(`  已存 ${dst}: ${raw.passed}/${raw.total}`);
  return raw;
}

/** 开跑前确认被测站点活着，别等到跑完才发现全浪费了 */
async function health() {
  const site = JSON.parse(fs.readFileSync('sites/knowledge-hub.json', 'utf8'));
  const url = site.healthCheck ?? site.baseUrl;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return res.ok || res.status === 401 || res.status === 403;
  } catch {
    return false;
  }
}

(async () => {
  const reports = [];
  for (let i = 1; i <= ROUNDS; i++) {
    if (!(await health())) {
      console.log(`\n!! 第 ${i} 轮开跑前后端不可用，停止后续轮次`);
      break;
    }
    const r = runOnce(i);
    if (r) reports.push(r);
  }
  summarize(reports);
})();

function summarize(reports) {
if (reports.length === 0) {
  console.error('没有任何一轮成功，退出');
  process.exitCode = 1;
  return;
}

// ---- 汇总 ----
console.log(`\n${'='.repeat(60)}\n汇总（有效轮次 ${reports.length}）\n${'='.repeat(60)}`);

const taskIds = [];
for (const rep of reports) for (const t of rep.results) if (!taskIds.includes(t.id)) taskIds.push(t.id);

console.log('\n每轮结果:');
reports.forEach((rep, i) => {
  const steps = rep.results.reduce((a, r) => a + r.steps, 0) / rep.results.length;
  const tok = rep.results.reduce((a, r) => a + r.tokens.prompt + r.tokens.completion, 0) / rep.results.length;
  console.log(
    `  第 ${i + 1} 轮: ${rep.passed}/${rep.total}  平均 ${steps.toFixed(1)} 步  ${Math.round(tok)} token/条`,
  );
});

const rates = reports.map((r) => r.passed / r.total);
const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
const variance = rates.reduce((a, b) => a + (b - mean) ** 2, 0) / rates.length;
const sd = Math.sqrt(variance);
console.log(`\n通过率: 均值 ${(mean * 100).toFixed(1)}%  标准差 ${(sd * 100).toFixed(1)} 个百分点`);
console.log(`极差: ${(Math.max(...rates) * 100).toFixed(0)}% ~ ${(Math.min(...rates) * 100).toFixed(0)}%`);

console.log('\n逐条稳定性:');
console.log('  任务'.padEnd(34), '通过轮次', '  说明');
const flaky = [];
for (const id of taskIds) {
  const marks = reports.map((rep) => {
    const t = rep.results.find((x) => x.id === id);
    return t ? (t.verdict === 'passed' ? '✓' : '✗') : '-';
  });
  const passCount = marks.filter((m) => m === '✓').length;
  const note = passCount === reports.length ? '稳定' : passCount === 0 ? '稳定失败' : '**不稳定**';
  if (passCount !== reports.length && passCount !== 0) flaky.push(id);
  console.log('  ' + id.padEnd(34), `${'    '}${marks.join(' ')}  ${passCount}/${reports.length}`.padEnd(14), note);
}

console.log('\n不稳定的任务:', flaky.length ? flaky.join(', ') : '(无)');

// 失败原因汇总
const failures = [];
for (let i = 0; i < reports.length; i++) {
  for (const t of reports[i].results) {
    if (t.verdict !== 'passed') {
      const reason = t.checks.filter((c) => !c.ok).map((c) => c.detail).join('; ');
      failures.push({ round: i + 1, id: t.id, reason, runId: t.runId });
    }
  }
}
if (failures.length) {
  console.log('\n失败明细:');
  for (const f of failures) console.log(`  R${f.round} ${f.id} — ${f.reason} (${f.runId})`);
}

fs.writeFileSync(
  path.join(OUTDIR, 'stability-summary.json'),
  JSON.stringify({ rounds: reports.length, rates, mean, sd, flaky, failures }, null, 2),
  'utf8',
);
console.log('\n已写 evals/reports/stability-summary.json');
}
