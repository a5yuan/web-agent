// 探针：量知识库前端各页面的 a11y 快照尺寸，判断 6000 字符截断是否够用
const { chromium } = require('playwright');

const BASE = process.env.UI_URL || 'http://localhost:5173';

const PAGES = [
  { name: 'dashboard', path: '/dashboard' },
  { name: 'documents', path: '/documents' },
  { name: 'search', path: '/search' },
  { name: 'ai-qa', path: '/ai-qa' },
  { name: 'knowledge-graph', path: '/knowledge-graph' },
];

function pruneAria(text) {
  const lines = text.split('\n');
  const out = [];
  let skipIndent = null;
  for (const line of lines) {
    const m = /^(\s*)-\s+(\w+)/.exec(line);
    const indent = line.match(/^\s*/)[0].length;
    if (m && skipIndent === null) {
      const role = m[2];
      if (['banner', 'navigation', 'complementary', 'contentinfo', 'menubar', 'toolbar'].includes(role)) {
        skipIndent = indent;
        continue;
      }
    }
    if (skipIndent !== null) {
      if (indent > skipIndent || line.trim() === '') continue;
      skipIndent = null;
    }
    out.push(line);
  }
  return out.join('\n');
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('  [console]', m.text().slice(0, 120));
  });

  console.log('=== 打开登录页 ===');
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);

  const inputs = await page.locator('input').count();
  console.log('input 数量:', inputs);
  for (let i = 0; i < inputs; i++) {
    const el = page.locator('input').nth(i);
    console.log(
      `  #${i}`,
      'placeholder=' + (await el.getAttribute('placeholder')),
      'type=' + (await el.getAttribute('type')),
    );
  }
  const btns = await page.locator('button').count();
  console.log('button 数量:', btns);
  for (let i = 0; i < btns; i++) {
    const t = (await page.locator('button').nth(i).innerText()).replace(/\s+/g, ' ').trim();
    console.log(`  #${i} "${t}"`);
  }

  console.log('\n=== 登录 ===');
  await page.locator('input').nth(0).fill('admin');
  await page.locator('input').nth(1).fill('123456');
  await page.locator('button').first().click();
  await page.waitForTimeout(5000);
  console.log('登录后 URL:', page.url());
  const afterLogin = await page.locator('body').ariaSnapshot();
  console.log('登录后快照长度:', afterLogin.length);
  console.log('登录后前 300 字符:', afterLogin.slice(0, 300).replace(/\n/g, ' | '));

  console.log('\n=== 各页面快照尺寸 ===');
  console.log('页面'.padEnd(18), '原始'.padEnd(9), '裁剪后'.padEnd(9), '超6000?');
  const rows = [];
  for (const p of PAGES) {
    try {
      await page.goto(`${BASE}${p.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(3500);
      const raw = await page.locator('body').ariaSnapshot();
      const pruned = pruneAria(raw);
      const over = pruned.length > 6000 ? `超出 ${pruned.length - 6000}` : '否';
      console.log(p.name.padEnd(18), String(raw.length).padEnd(9), String(pruned.length).padEnd(9), over);
      rows.push({ name: p.name, raw: raw.length, pruned: pruned.length });
      if (p.name === 'documents') {
        console.log('\n--- documents 裁剪后前 1200 字符 ---');
        console.log(pruned.slice(0, 1200));
        console.log('--- 结束 ---\n');
      }
    } catch (e) {
      console.log(p.name.padEnd(18), 'ERR', e.message.split('\n')[0]);
    }
  }

  console.log('\n=== 汇总 ===');
  console.log(JSON.stringify(rows, null, 2));

  await browser.close();
})();
