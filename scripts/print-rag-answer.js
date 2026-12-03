// 打印已落盘的问答消息
const fs = require('fs');
const d = JSON.parse(fs.readFileSync('docs/screens/rag-flow/api-messages.json', 'utf8'));
const msgs = d.messages ?? [];
console.log(`会话: ${d.session?.title}`);
console.log(`消息数: ${msgs.length}\n`);

for (const m of msgs) {
  const content = String(m.content ?? m.text ?? '');
  console.log(`=== ${m.role} (${content.length} 字) ===`);
  console.log(content.slice(0, 2000));
  for (const k of Object.keys(m)) {
    if (!['id', 'role', 'content', 'text', 'createdAt', 'sessionId'].includes(k)) {
      console.log(`[${k}]`, JSON.stringify(m[k]).slice(0, 400));
    }
  }
  console.log();
}
