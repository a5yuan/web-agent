// 探针：用 Playwright 走前端登录，看 zhangsan 到底卡在哪（每个账号独立 context）
const { chromium } = require('playwright');

const BASE = 'http://localhost:5173';

async function tryLogin(browser, username, password) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  const responses = [];
  page.on('response', (r) => {
    if (/\/auth\/(login|permissions)/.test(r.url())) {
      responses.push(`${r.status()} ${r.url().replace(BASE, '')}`);
    }
  });

  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2500);

  const pwd = page.locator('input[type="password"]').first();
  const user = page.locator('input').filter({ hasNot: page.locator('[type=radio]') }).first();

  // 用 placeholder 精确定位，避开 dashboard 上的 radio
  await page.locator('input[placeholder="用户名"]').fill(username).catch(async () => {
    await page.locator('input').nth(0).fill(username);
  });
  await pwd.fill(password).catch(async () => {
    await page.locator('input').nth(1).fill(password);
  });

  await page.locator('button').first().click();
  await page.waitForTimeout(6000);

  console.log(`  url=${page.url()}`);
  console.log(`  请求: ${responses.join(' | ') || '(未捕获)'}`);

  const bodyText = await page.locator('body').innerText().catch(() => '');
  const err = bodyText.match(/[^\n]*(错误|失败|不存在|禁用|无权限)[^\n]*/);
  if (err) console.log(`  页面提示: ${err[0].slice(0, 100)}`);

  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  for (const [u, p] of [
    ['admin', '123456'],
    ['zhangsan', '123456'],
  ]) {
    console.log(`=== ${u} ===`);
    await tryLogin(browser, u, p);
  }
  await browser.close();
})();
