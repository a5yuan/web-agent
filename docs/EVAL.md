# 评测方法与已知短板

> 这份文档要回答一个问题：**pass rate 凭什么可信**。
> 如果读完之后你觉得哪里可疑，那说明它写得还不够老实。

## 1. 评测集构成

`evals/tasks.json`，20 条任务，四类能力各 5 条：

| 类别 | 测什么 | 典型任务 |
|:--|:--|:--|
| navigation | 能不能按指令到达正确页面 | 翻到第 3 页、进分类页、进详情页、登录跳转 |
| extract | 能不能从页面读出准确事实 | 站点总书数、最低价书目、第一本评分 |
| filter | 能不能在多条数据里做比较与筛选 | 价格排序取最值、统计价格区间、精确加购一件 |
| form | 能不能把值填进指定字段、且不越界提交 | 登录两字段、只填用户名、结账三字段、只填 Zip |

**站点只用两个**：`books.toscrape.com`（静态，稳定）与 `saucedemo.com`（SPA，稳定）。
`books.toscrape.com` 首页**没有任何 input**，所以 form 类全部落在 saucedemo；`practicesoftwaretesting.com` 首屏 Angular 加载不稳定，暂不纳入评测（只用于人工演示）。

每条任务都带断言，断言的事实值在 2026-11-27 用 Playwright 探针实测（总书数 1000、首页 20 本、Travel 11 本、最低价 £13.99、最高价 £57.25、saucedemo 6 件商品、lohi 首件 Onesie $7.99、hilo 首件 Fleece Jacket $49.99）。

## 2. 判定方式

**断言优先，模型自报仅作兜底。**

- `urlMatches` — 最终 URL 必须匹配正则
- `selectorCount` — 元素数量落在区间内
- `selectorTextContains` / `pageTextContains` — 页面文本必须包含指定内容
- `inputValue` — 输入框的值必须精确等于期望值（form 类的核心断言）
- `answerContains` / `answerMatches` — 最终回答必须包含指定事实

一条任务的全部断言通过 → `passed`；任一失败 → `failed`。
当前 20 条任务**全部有断言**，模型自报兜底的占比为 0 —— 这一点在报告里会显式标出，因为一旦兜底占比升高，pass rate 的可信度就会下降。

## 2.1 最新全量结果（2026-11-30）

| 类别 | 通过 | pass rate |
|:--|:--:|:--:|
| navigation | 5/5 | 100% |
| extract | 5/5 | 100% |
| filter | 5/5 | 100% |
| form | 5/5 | 100% |
| **合计** | **20/20** | **100%** |

- tokens：in 243,492 / out 23,562 / cached 49,152 → **约 1.34 万 token/任务**
- 平均步数：5.65
- 总耗时：11 分 12 秒（20 条，串行，平均 32.3 秒/条）

**这个 100% 不能单独看。** 同一套任务在修 bug 过程中跑过 7 轮，成绩是：
15/20 → 19/20 → 19/20 → 17/20 → 19/20 → 20/20 → **20/20（2026-11-30，含 `\bfinish\b` 风险拦截改动后）**。
每一轮失败都指向一个真实缺陷（下面第 5 节那张表），修完才升上去；但也说明**样本只有 20 条时，单轮 100% 的统计意义很弱**。要拿它当结论，至少得跑 3 轮同分布任务看方差。

历史失败里最有价值的一条是 `flt-04-priciest-books`：模型拿到了全部 20 个价格，却报成 £54.23（真实 £57.25）——数据没缺、算术没错，是在一长串数字里挑最大值时漏了一项。修法不是加提示词，而是把**比较交给代码**：`read` 增加 `numeric` + `aggregate(max/min/sum/avg)` + `sort`，模型只负责决定「比什么」。修完连跑三次全对。

## 3. 隔离与可复现

- 每条任务前 `browser.reset()`：关闭 context，清掉上一个任务的登录态与购物车。**不做这一步，pass rate 一定虚高**，而且虚高很难被发现。
- 任务文本与断言里的 `{{SD_PASSWORD}}` 从环境变量读取，密码不进仓库。
- 每条任务的完整 trace 落在 `traces/<runId>/`：`trace.jsonl` + 每步 `obs-NN.json` + `step-NN.png`，失败可以逐帧回看。
- 报告落在 `evals/reports/latest.json` 与 `latest.md`。

## 4. 已知短板

1. **样本太小**：20 条，且是同一人手工构造。它只能说明「这一类能力大体有」，不能给出置信区间。
2. **站点只有两个**：两个都结构清晰、没有登录墙与反爬。真实企业后台的表格、iframe、虚拟滚动、权限态都没覆盖。
3. **断言是人工写的**：断言本身可能有错（实际上 D4 第一轮就写错过两条 —— `books.toscrape` 没有搜索框）。错断言会造成假失败，也可能造成假通过。
4. **没有人工校准 judge**：当前不用 LLM judge，所以这条还不是问题；一旦引入，必须先拿 50 条人工判定对齐。
5. **外部站抖动**：`books.toscrape` 偶发 `ERR_CONNECTION_CLOSED`，已加一次重试，但仍可能整条任务失败。这不是 Agent 的能力问题，报告里要区分。
6. **模型单一**：只在 `auto/deepseek-v4.1-flash` 上跑过，没有跨模型对比。
7. **稳定性低于正确性**：同一批任务连跑三轮，成绩分别是 15/20、19/20、19/20 —— 差异不只来自模型，也来自外站抖动与「同一任务换个跑法就成/不成」。只报单轮 pass rate 会高估稳定性。
8. **断言可能恒为真**（2026-12-02 实际踩到）：一批评测的价值全在"该红的时候会红"。如果断言本身写错，报告上看不出任何异常——比一堆失败更危险。详见下面第 4.1 节。

### 4.1 最危险的一类错误：恒为真的断言

**事件**：知识库回归集第一次跑出 12/12，但其中 5 条断言**不可能失败**。

**根因**：`answerContains` 的实现只读 `all` / `any`，而任务集里写的是 `text`：

```js
missingAll = [].filter(...)            // []  ← text 没被读取
anyList    = []                        // []
anyOk      = anyList.length === 0 || … // true（空数组视为"无需匹配"）
ok         = missingAll.length === 0 && anyOk  // 恒为 true
```

**为什么难发现**：报告只显示"通过"，日志没有报错，断言没有抛异常。
**空判据被当成了"无需匹配"，而正确的语义是"无法判定"。**

**修法（两层）**：

1. `text` 作为 `all: [text]` 的简写，两种写法都支持
2. **没给出任何判据的断言，直接判失败** —— 宁可红一次让人看见

```js
const all = [...(a.all ?? []), ...(a.text ? [a.text] : [])];
const anyList = a.any ?? [];
if (all.length === 0 && anyList.length === 0) {
  return { assertion: a, ok: false, detail: '断言没有判据（需要 text / all / any 之一）' };
}
```

**防复发**：

- 单测 `node scripts/test-verifier.js` —— 5 条用例，其中两条专测"不命中"与"无判据"
- 审计 `node scripts/audit-assertions.js evals/tasks.json evals/knowledge-hub/tasks.json` —— 扫出空断言

**教训**：

> 一套评测的可信度 = 断言的可信度 × 覆盖率。
> 断言错了，覆盖 100% 也是 0 —— **而且它看起来和真的一样。**

**顺带审计结果**：20 条基线用的是 `all` 数组，**没有空断言**，那个 20/20 是真实的。
这正是"每加一批新任务都要重新审一遍"的理由：错误往往来自新写的那一批。

### 调试过程中真实踩到的坑（都修了，记在这里因为面试爱问）

| 坑 | 表现 | 根因 | 修法 |
|:--|:--|:--|:--|
| 循环空转 | 8 步 budget 全烧在 `read` 同一选择器上，只是换 limit | 去重签名带上了 limit/maxChars，换个参数就算新动作 | `read` 只按 selector 去重 |
| 反馈截断当成全集 | 模型用部分数据算出「最高价」 | 反馈里数组被截到 800 字符，且没告诉模型被截断 | 提高上限 + 显式标注 `(N items) [已截断]` |
| 假成功 | 「站点没有搜索框」被判成 PASS | `finish` 等同于成功 | 拆出 `verdict`，`impossible → failed` |
| 长列表比较漏项 | 20 个价格里报错最高价 | 让模型自己在一串数字里挑最值 | `read` 增加 `numeric` + `aggregate(max/min/sum/avg)` + `sort`，比较交给代码 |
| 确认点拦得太宽 | 「进入结算页」被当成不可逆操作拦下，任务走不完 | 风险词表里写了 `checkout` | 收窄到真正收不回来的动作（place order / pay / delete / publish） |
| 最终下单按钮漏拦 | saucedemo 的下单按钮叫 `Finish`，旧词表只认 `finish order` | 用「意图词」而不是「动作语义」判断 | 补 `finish` 裸词匹配；同时确认 `checkout` / `continue` 不该拦 |
| 没有下拉框能力 | 模型连点三次 `<select>` 都没有生效，预算耗尽 | 工具集只有 click/type，`type` 只会 fill 文本 | `type` 检测到 `<select>` 自动改用 `selectOption`，失败再按 value 兜底 |
| 断言恒为真 | 12/12 全过，其中 5 条不可能失败 | `answerContains` 只读 `all`/`any`，任务里写的是 `text`；空判据被当成"无需匹配" | 支持 `text` 简写；空判据直接判失败；补单测与审计脚本（见 4.1） |
| 按错误的页面语义写断言 | 断言"6 篇"实际 4 篇 | 把「我的文档」页当成「全部文档」——UI 请求带 `author_id` + `exclude_archived` | 先抓真实请求再写断言；抓不到就别写 strict |

## 5. 怎么复现

```bash
npm run eval                       # 全量 20 条（约 10-18 分钟）
npm run eval -- --category form    # 只跑一类
npm run eval -- --ids ext-02-cheapest,flt-01-lohi
```

跑完直接看 `evals/reports/latest.md`。

**动过任务集之后，先跑这两个再跑评测**：

```bash
node scripts/audit-assertions.js evals/tasks.json evals/knowledge-hub/tasks.json   # 查空断言
node scripts/test-verifier.js                                                    # 查 verifier 本身
node scripts/check-tasks.js evals/knowledge-hub/tasks.json                        # 查重复 id / 无断言
```

理由见 4.1：一套跑通的评测，也可能是全绿的假象。
