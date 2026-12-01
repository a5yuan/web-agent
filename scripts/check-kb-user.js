// 查 zhangsan 的角色与文档可见性
const base = 'http://localhost:3000';

(async () => {
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'zhangsan', password: '123456' }),
  });
  const data = await login.json();
  console.log('login:', login.status, 'token=', !!data.accessToken);
  const token = data.accessToken;
  if (!token) return;

  const me = await fetch(`${base}/user/profile`, { headers: { Authorization: `Bearer ${token}` } });
  console.log('/user/profile ->', me.status, (await me.text()).slice(0, 300));

  const docs = await fetch(`${base}/document?page=1&pageSize=10`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await docs.text();
  console.log('/document ->', docs.status, body.slice(0, 300));
})();
