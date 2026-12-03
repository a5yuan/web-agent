// 从 API 取回那次问答的完整消息（含引用），落盘并打印
const API = 'http://localhost:3000';
const fs = require('fs');

(async () => {
  const login = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: '123456' }),
  });
  const { accessToken } = await login.json();
  const h = { Authorization: `Bearer ${accessToken}` };

  const sres = await fetch(`${API}/ai/sessions`, { headers: h });
  const { list } = await sres.json();
  const target = list.find((s) => String(s.title).includes('预算审批'));
  console.log(`会话: ${target.id}  "${target.title}"`);

  const mres = await fetch(`${API}/ai/sessions/${target.id}/messages`, { headers: h });
  const body = await mres.json();
  const arr = Array.isArray(body) ? body : (body.list ?? body.items ?? []);
  console.log(`消息数: ${arr.length}\n`);

  fs.writeFileSync('docs/screens/rag-flow/api-messages.json', JSON.stringify(body, null, 2), 'utf8');

  for (const m of arr) {
    const role = m.role ?? m.type ?? '?';
    const content = String(m.content ?? m.text ?? '');
    console.log(`--- ${role} (${content.length} 字) ---`);
    console.log(content.slice(0, 1500));
    for (const k of ['citations', 'sources', 'references', 'metadata']) {
      if (m[k]) console.log(`[${k}]`, JSON.stringify(m[k]).slice(0, 500));
    }
    console.log();
  }
})();
