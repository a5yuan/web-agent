// 只读探查：知识库的用户 ID 与现有文档状态，用于设计种子数据
const base = 'http://localhost:3000';

async function login(username, password) {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const d = await res.json();
  return d.accessToken;
}

async function get(path, token) {
  const res = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) };
  } catch {
    return { status: res.status, body: text.slice(0, 200) };
  }
}

(async () => {
  const token = await login('admin', '123456');
  if (!token) {
    console.log('admin 登录失败');
    return;
  }

  console.log('=== 用户（含 ID）===');
  const users = await get('/user?page=1&pageSize=30', token);
  const list = users.body.items ?? users.body.list ?? users.body.data ?? [];
  for (const u of list) {
    console.log(`  id=${u.id} username=${u.username} role=${u.role ?? u.roleCode ?? '?'} status=${u.status ?? '?'}`);
  }

  console.log('\n=== 现有文档 ===');
  const docs = await get('/document?page=1&pageSize=30', token);
  const items = docs.body.items ?? [];
  console.log(`  总数: ${docs.body.total ?? items.length}`);
  for (const d of items) {
    console.log(
      `  id=${d.id} status=${d.status} is_public=${d.is_public} author=${d.author_id} team=${d.team_id} title=${d.title}`,
    );
  }
})();
