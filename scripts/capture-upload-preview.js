// 补拍：批量上传对话框；并确认预览点击是否有提示
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE = 'http://localhost:5173';
const OUT = path.resolve('docs/screens/rag-flow');
fs.mkdirSync(OUT, { recursive: true });

const shot = async (page, name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
  console.log(`  📷 ${name}.png`);
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  await page.locator('input[placeholder="用户名"]').fill('admin');
  await page.locator('input[type="password"]').fill('123456');
  await page.locator('button').first().click();
  await page.waitForTimeout(4000);
  await page.goto(`${BASE}/documents`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);

  console.log('=== 预览点击的反馈 ===');
  await page.locator('.preview-btn-wrap button').first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(2500);
  const msg = await page.locator('.el-message, .el-notification').first().innerText().catch(() => '');
  console.log('  提示消息:', msg || '(无)');

  console.log('\n=== 批量上传对话框 ===');
  await page.getByRole('button', { name: /批量上传/ }).first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(3000);
  await shot(page, '13-upload-dialog');
  const dlg = await page.locator('.el-dialog:visible').first().innerText().catch(() => '');
  console.log('  对话框内容:', dlg.replace(/\n+/g, ' ').slice(0, 300));
  console.log('  file input 数:', await page.locator('input[type=file]').count());

  await browser.close();
})();
