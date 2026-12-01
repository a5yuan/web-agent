// 统一知识库任务集的密码变量名，避免 .env 里两套命名对不上
const fs = require('fs');

const p = 'evals/knowledge-hub/tasks.json';
const d = JSON.parse(fs.readFileSync(p, 'utf8'));

let changed = 0;
const RENAME = { wrong_password_123: 'KB_WRONG_PASSWORD' };

for (const t of d.tasks) {
  for (const [from, to] of Object.entries(RENAME)) {
    const before = t.task;
    t.task = t.task.split(`{{${from}}}`).join(`{{${to}}}`);
    if (t.task !== before) {
      console.log(`${t.id}: {{${from}}} -> {{${to}}}`);
      changed += 1;
    }
  }
}

fs.writeFileSync(p, JSON.stringify(d, null, 2) + '\n');
console.log('changed:', changed);
