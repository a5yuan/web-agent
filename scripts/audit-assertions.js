// 审计任务集：找出"空断言"（没有判据，修复前会恒真）
const fs = require('fs');

for (const file of process.argv.slice(2)) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const tasks = d.tasks ?? [];
  console.log(`\n=== ${file} (${tasks.length} 条) ===`);

  let vacuous = 0;
  let usesText = 0;
  for (const t of tasks) {
    for (const a of t.assertions ?? []) {
      if (a.kind !== 'answerContains') continue;
      if (a.text) usesText += 1;
      const hasCriteria = Boolean(a.text) || (a.all?.length ?? 0) > 0 || (a.any?.length ?? 0) > 0;
      if (!hasCriteria) {
        vacuous += 1;
        console.log(`  ✗ 空断言 ${t.id}`);
      }
    }
  }
  console.log(`  answerContains 用 text 的: ${usesText} 条`);
  console.log(`  空断言（无判据）: ${vacuous} 条`);
}
