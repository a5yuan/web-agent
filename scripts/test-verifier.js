// 单测：验证 answerContains 修复后不再恒真
// 直接用编译产物，传一个假 page（answerContains 不用 page）
const { Verifier } = require('../dist/src/eval/verifier');

const fakePage = {
  url: () => 'http://example.test/documents',
  locator: () => ({ count: async () => 0, first: () => ({ inputValue: async () => '' }) }),
  textContent: async () => '',
};

const cases = [
  {
    name: 'text 命中 → 通过',
    answer: '一共 4 篇文档',
    assertion: { kind: 'answerContains', text: '4 篇' },
    expect: true,
  },
  {
    name: 'text 不命中 → 失败（修复前会假通过）',
    answer: '一共 4 篇文档',
    assertion: { kind: 'answerContains', text: '已归档制度' },
    expect: false,
  },
  {
    name: '没有判据 → 失败（修复前会假通过）',
    answer: '随便什么答案',
    assertion: { kind: 'answerContains' },
    expect: false,
  },
  {
    name: 'all 数组仍然可用',
    answer: '状态：草稿，标题：草稿待完善-v1',
    assertion: { kind: 'answerContains', all: ['草稿', '草稿待完善'] },
    expect: true,
  },
  {
    name: 'any 任一命中',
    answer: '没有找到',
    assertion: { kind: 'answerContains', any: ['未找到', '没有'] },
    expect: true,
  },
];

(async () => {
  const v = new Verifier();
  let bad = 0;
  for (const c of cases) {
    const checks = await v.check(fakePage, c.answer, [c.assertion]);
    const ok = checks[0].ok;
    const pass = ok === c.expect;
    if (!pass) bad += 1;
    console.log(`${pass ? '✓' : '✗'} ${c.name}  → ok=${ok} 期望=${c.expect}  detail=${checks[0].detail}`);
  }
  console.log(bad === 0 ? '\n全部符合预期' : `\n${bad} 条不符合预期`);
  process.exitCode = bad === 0 ? 0 : 1;
})();
