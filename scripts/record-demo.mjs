/**
 * 录一段演示：驱动本地演示页跑一个真实任务，按固定间隔抓帧，供 make-gif.py 合成 GIF。
 *
 * 用法：node scripts/record-demo.mjs "<任务>" [帧间隔ms]
 * 前置：npm start 已在 3100 端口跑起来
 */
import { chromium } from 'playwright';
import { mkdir, rm } from 'node:fs/promises';

const task = process.argv[2] ?? '打开 https://books.toscrape.com/ 找出首页价格最低的书';
const interval = Number(process.argv[3] ?? 900);
const outDir = 'docs/screens/frames';

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1200, height: 760 },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
await page.goto(process.env.UI_URL ?? 'http://localhost:3100/', { waitUntil: 'domcontentloaded' });
await page.fill('#task', task);
await page.click('#go');

let index = 0;
let done = false;
const started = Date.now();

const snap = async () => {
  index += 1;
  await page.screenshot({ path: `${outDir}/f${String(index).padStart(3, '0')}.png` });
};

await snap();

while (!done && Date.now() - started < 90_000) {
  await page.waitForTimeout(interval);
  await snap();
  // 新界面把结论渲染成 .msg.agent，同时按钮会解除禁用
  done = (await page.locator('.msg.agent .tag').count()) > 0;
}

// 结尾多停两帧，让最终结果留在画面上
await page.waitForTimeout(800);
await snap();
await page.waitForTimeout(800);
await snap();

console.log(JSON.stringify({ frames: index, seconds: ((Date.now() - started) / 1000).toFixed(1), done }));
await browser.close();
