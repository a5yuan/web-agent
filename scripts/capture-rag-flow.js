// 走一遍知识库的完整 RAG 链路，每个关键节点截图
// 用法: node scripts/capture-rag-flow.js
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE = 'http://localhost:5173';
const OUT = path.resolve('docs/screens/rag-flow');
const QUESTION = process.env.RAG_QUESTION || '项目立项的预算审批流程是什么？超过 50 万需要谁审批？';

fs.mkdirSync(OUT, { recursive: true });

const shot = async (page, name) => {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`  📷 ${name}.png`);
  return file;
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  // 记录所有 RAG 相关请求，用于事后核对"真的检索了吗"
  const apiCalls = [];
  page.on('request', (r) => {
    const u = r.url();
    if (/\/real\/(search|ai|rag|document|kg)/.test(u)) {
      apiCalls.push({ method: r.method(), url: u.replace(BASE, ''), t: Date.now() });
    }
  });

  console.log('=== 1. 登录页 ===');
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await shot(page, '01-login');

  console.log('=== 2. 登录 → 首页大盘 ===');
  await page.locator('input[placeholder="用户名"]').fill('admin');
  await page.locator('input[type="password"]').fill('123456');
  await page.locator('button').first().click();
  await page.waitForTimeout(5000);
  console.log('  url:', page.url());
  await shot(page, '02-dashboard');

  console.log('=== 3. 文档管理（RAG 的原料）===');
  await page.goto(`${BASE}/documents`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  await shot(page, '03-documents-list');

  console.log('=== 4. 打开一篇文档详情 ===');
  // 点第一行标题进入详情
  const firstTitle = page.locator('tbody tr').first().locator('td').nth(1);
  await firstTitle.click().catch(() => {});
  await page.waitForTimeout(4000);
  console.log('  url:', page.url());
  await shot(page, '04-document-detail');

  console.log('=== 5. 智能搜索（关键词检索）===');
  await page.goto(`${BASE}/search`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const searchBox = page.locator('input[placeholder*="搜索"], textarea').first();
  await searchBox.fill('预算审批');
  await searchBox.press('Enter').catch(() => {});
  await page.waitForTimeout(5000);
  await shot(page, '05-search-results');

  console.log('=== 6. AI 问答：发起提问 ===');
  await page.goto(`${BASE}/ai-qa`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  await shot(page, '06-qa-empty');

  const chatInput = page.locator('textarea, input[placeholder*="问"], input[placeholder*="输入"]').first();
  await chatInput.fill(QUESTION);
  await page.waitForTimeout(500);
  await shot(page, '07-qa-question-typed');

  console.log('=== 7. 发送并等待流式回答 ===');
  await chatInput.press('Enter').catch(() => {});
  await page.waitForTimeout(3000);
  await shot(page, '08-qa-streaming');

  // 等流式结束：连续 6 次截图内容不变即认为稳定
  let lastLen = -1;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(1500);
    const len = (await page.locator('body').innerText()).length;
    if (len === lastLen) break;
    lastLen = len;
  }
  await page.waitForTimeout(2000);
  await shot(page, '09-qa-answer');

  // 滚动到回答底部再截一张，确保引用来源可见
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(1500);
  await shot(page, '10-qa-answer-bottom');

  const answerText = await page.locator('body').innerText();

  console.log('=== 8. 知识图谱 ===');
  await page.goto(`${BASE}/knowledge-graph`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  await shot(page, '11-knowledge-graph');

  console.log('\n=== RAG 相关请求 ===');
  for (const c of apiCalls) console.log(`  ${c.method} ${c.url}`);

  console.log('\n=== 回答正文（前 800 字）===');
  console.log(answerText.replace(/\n{2,}/g, '\n').slice(0, 800));

  fs.writeFileSync(path.join(OUT, 'answer.txt'), answerText, 'utf8');
  await browser.close();
  console.log(`\n截图目录: ${OUT}`);
})();
