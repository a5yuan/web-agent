// 从最新评测报告里打印每条任务的判定与回答（截断到 300 字）
const fs = require('fs');
const p = process.argv[2] ?? 'evals/reports/latest.json';
const d = JSON.parse(fs.readFileSync(p, 'utf8'));
console.log(`报告: ${p}  通过 ${d.passed}/${d.total}`);
for (const r of d.results) {
  console.log(`\n--- ${r.id} [${r.verdict}] steps=${r.steps} ---`);
  const bad = r.checks.filter((c) => !c.ok);
  if (bad.length) console.log('失败断言:', bad.map((c) => c.detail).join(' | '));
  console.log('回答:', String(r.answer ?? '').replace(/\n/g, ' ').slice(0, 300));
}
