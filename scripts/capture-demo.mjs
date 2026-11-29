import { chromium } from 'playwright';

const task = process.env.DEMO_TASK;
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
const p = await ctx.newPage();

await p.goto('http://localhost:3100/', { waitUntil: 'domcontentloaded' });
await p.fill('#task', task);
await p.screenshot({ path: 'docs/screens/01-input.png' });
await p.click('#go');

await p.waitForTimeout(9000);
await p.screenshot({ path: 'docs/screens/02-running.png' });

// 等确认条出现（不可逆动作）
try {
  await p.waitForSelector('#confirmBar.on', { timeout: 200000 });
  await p.waitForTimeout(600);
  await p.screenshot({ path: 'docs/screens/03-confirm.png' });
  await p.click('button:has-text("同意执行")');
  console.log('confirm approved');
} catch (e) {
  console.log('no confirm bar:', e.message.slice(0, 80));
}

await p.waitForSelector('.answer', { timeout: 200000 });
await p.waitForTimeout(1200);
await p.screenshot({ path: 'docs/screens/04-done.png' });
console.log('done');
await b.close();
