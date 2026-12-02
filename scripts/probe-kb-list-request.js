// 探针：抓文档管理页真实发出的列表请求参数，以及搜索 [E2E] 后的请求
const { chromium } = require('playwright');

const BASE = 'http://localhost:5173';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  const calls = [];
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/real/document') || u.includes('/document?')) {
      calls.push(`${r.method()} ${u.replace(BASE, '')}`);
    }
  });

  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  await page.locator('input[placeholder="用户名"]').fill('admin');
  await page.locator('input[type="password"]').fill('123456');
  await page.locator('button').first().click();
  await page.waitForTimeout(4000);

  console.log('=== 登录后进入文档管理 ===');
  await page.goto(`${BASE}/documents`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  for (const c of calls) console.log('  ', c);
  calls.length = 0;

  console.log('\n=== 搜索 [E2E] ===');
  const searchBox = page.locator('input[placeholder*="搜索"]').first();
  await searchBox.fill('[E2E]');
  await page.waitForTimeout(500);
  await searchBox.press('Enter');
  await page.waitForTimeout(4000);
  for (const c of calls) console.log('  ', c);

  const bodyText = await page.locator('body').innerText();
  const count = bodyText.match(/共\s*(\d+)\s*篇/);
  console.log('\n页面显示:', count ? count[0] : '(未匹配到「共 N 篇」)');

  await browser.close();
})();
