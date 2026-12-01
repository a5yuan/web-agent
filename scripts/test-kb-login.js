// 验证知识库账号能否登录：node scripts/test-kb-login.js
const base = 'http://localhost:3000';

(async () => {
  const candidates = [
    ['admin', '123456'],
    ['zhangsan', '123456'],
    ['reviewer', '123456'],
    ['user', '123456'],
  ];
  for (const [username, password] of candidates) {
    try {
      const res = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const body = await res.text();
      const hasToken = /accessToken/.test(body);
      console.log(`${username}/${password} -> ${res.status} token=${hasToken}`);
    } catch (err) {
      console.log(`${username} -> ERR ${err.message}`);
    }
  }
})();
