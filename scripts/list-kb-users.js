// 用 admin 查知识库真实用户列表，确认 member 账号到底叫什么
const base = 'http://localhost:3000';

(async () => {
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: '123456' }),
  });
  const { accessToken } = await login.json();
  if (!accessToken) {
    console.log('admin 登录失败');
    return;
  }

  for (const p of ['/user?page=1&pageSize=20', '/user/list', '/user']) {
    const res = await fetch(base + p, { headers: { Authorization: `Bearer ${accessToken}` } });
    const text = await res.text();
    console.log(`${p} -> ${res.status}`);
    if (res.ok) {
      try {
        const d = JSON.parse(text);
        const list = d.list ?? d.items ?? d.data ?? d;
        if (Array.isArray(list)) {
          console.log('  用户:', list.map((u) => `${u.username}(${u.nickname ?? u.name ?? ''})`).join(', '));
        } else {
          console.log('  keys:', Object.keys(d).join(','));
        }
      } catch {
        console.log('  ', text.slice(0, 200));
      }
      break;
    }
  }
})();
