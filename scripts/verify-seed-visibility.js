// 验证种子数据的权限隔离：不同账号看到的 [E2E] 文档数量应该不同
const base = process.env.KB_BASE ?? 'http://localhost:3000';
const PREFIX = '[E2E]';

async function login(username, password) {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const d = await res.json();
  return d.accessToken;
}

async function listSeeds(token) {
  const res = await fetch(`${base}/document?page=1&pageSize=100`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const d = await res.json();
  const items = d.items ?? [];
  return {
    total: d.total ?? items.length,
    seeds: items.filter((x) => typeof x.title === 'string' && x.title.startsWith(PREFIX)),
  };
}

(async () => {
  for (const [name, pwd, expect] of [
    ['admin', '123456', 6],
    ['zhangsan', '123456', 2],
    ['reviewer', '123456', null],
  ]) {
    const token = await login(name, pwd);
    if (!token) {
      console.log(`${name}: 登录失败`);
      continue;
    }
    const { total, seeds } = await listSeeds(token);
    const flag = expect === null ? '' : seeds.length === expect ? ' ✓' : ` ✗ 期望 ${expect}`;
    console.log(`${name}: 总文档 ${total}，可见 [E2E] ${seeds.length} 篇${flag}`);
    for (const s of seeds) console.log(`    - status=${s.status} public=${s.is_public} ${s.title}`);
  }
})();
