// 校验任务集 JSON 与断言档位分布
const fs = require('fs');
const p = process.argv[2] ?? 'evals/knowledge-hub/tasks.json';
const d = JSON.parse(fs.readFileSync(p, 'utf8'));
const tasks = d.tasks ?? [];
const strict = tasks.filter((t) => t.assertLevel === 'strict').length;
console.log(`文件: ${p}`);
console.log(`任务数: ${tasks.length}`);
console.log(`strict: ${strict}  loose: ${tasks.length - strict}`);
const ids = tasks.map((t) => t.id);
const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dup.length) console.log('重复 id:', dup.join(', '));
for (const t of tasks) {
  if (!Array.isArray(t.assertions) || t.assertions.length === 0) console.log(`无断言: ${t.id}`);
}
console.log('OK');
