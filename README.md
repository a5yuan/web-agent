# Web Agent

让模型在真实网页上把事做完。NestJS + Playwright + TypeScript 的浏览器操作 Agent，带完整 trace 与分层评测。

> 定位：不是又一个「自然语言点按钮」的 demo，而是**每步可复盘、结果可评测**的浏览器任务执行器。

![30 秒真实执行](docs/screens/demo.gif)

<sub>真实运行，未剪辑。左栏是对话（任务与结论），右栏是实时操作：每步的页面截图 + **框出它操作的元素**，下方是动作、耗时与失败归因。</sub>

## 当前状态

🚧 开发中（一周 MVP）。
**D1**：5 个原子工具 + trace 落盘。
**D2**：接入模型（本地 magpie 网关 / `auto/deepseek-v4.1-flash`），观察-决策-执行循环跑通，含步数预算、重复动作拦截与 trace 脱敏。
**D3**：失败归因四分类、SSE 事件协议、`verdict` 与 `ok` 语义分离。
**D4**：20 条分层评测集 + 断言 verifier + 评测 runner，四类 pass rate 可复现（19/20）。
**D5**：演示页（步骤流 + 实时截图 + 人工确认点），不可逆动作会被代码拦住等审批。
范围与决策见 [`docs/PROJECT-BRIEF.md`](docs/PROJECT-BRIEF.md)。

## 快速开始

```bash
npm install
npx playwright install chromium      # 国内慢的话加 PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright
cp .env.example .env

npm run demo:d1                      # D1 验收：读列表 → 翻页 → 再读 → 存证据
npm run task -- "打开 https://books.toscrape.com/ ，找出首页价格最低的书名和价格"
```

模型走 OpenAI 兼容接口，默认指向本地 magpie 网关（`http://127.0.0.1:3425/v1`），换云端只改 `.env` 里的 `MODEL_BASE_URL` / `MODEL_API_KEY` / `MODEL_NAME`。

跑完会打印 5 项检查结果，并在 `traces/<runId>/` 下留下：

```
trace.jsonl      每步一行：动作、参数、决策理由、耗时、结果、失败归因
obs-01.json      该步模型的观察（accessibility tree 裁剪后）
step-01.png      该步的证据截图
summary.json     整次任务汇总
```

本地已装 Chrome 时可跳过 chromium 下载：`BROWSER_CHANNEL=chrome npm run demo:d1`。

## 实测（2026-11-27）

| 任务 | 判定 | 步数 | tokens in/out | 耗时 |
|:--|:--|:--:|:--|:--:|
| books.toscrape 首页找最低价书目 | passed（£13.99，HTML 独立复核） | 4 | 10,660 / 822 | 27s |
| saucedemo 登录 + 加购（不结账） | passed（停在购物车，未提交） | 9 | 13,639 / 1,309 | 47s |
| books.toscrape 首页图书总数 | passed（1000 本） | 2 | 4,321 / 244 | 20s |
| saucedemo 搜索框搜 shoes（站点无此功能） | failed / impossible（正确报告并给出替代方案） | 2 | 2,529 / 1,075 | 18s |

两条任务都是模型自己决定的动作序列，没有硬编码步骤。多步任务约 1.4 万输入 token / 次，这是后续做成本优化的基线。

## 它和别的自动化工具差在哪

Playwright 早就能点按钮，RPA 十年前就在点。这个项目的差异不在「能操作」，在**操作过程被管住**：观察裁剪、代码强制的步数预算、失败四归因、`ok`（流程收尾）与 `verdict`（任务成败）分离、不可逆动作的代码级确认点。

| | 它提供什么 | 差在哪 |
|:--|:--|:--|
| **Playwright MCP** | 25 个浏览器原语（实测默认启用），schema 21k 字符、单页快照 32k 字符 | 同一任务实测：MCP 3 步 17.0k token，本项目 4 步 13.6k —— **只省 20%，成本不是卖点**；差别在它没有预算 / 归因 / 判定 / 评测。**它给手，这个项目给控制器和记分板** |
| **RPA**（UiPath / 影刀） | 录制固定流程后原样回放 | 先编译再运行，流程一变就重录；适合高频固定流程，不适合长尾请求 |
| **browser-use / Skyvern** | 开放网页的视觉泛化 | 优化「陌生站点也能跑」，本项目优化「已知系统里跑完能审计」 |

完整论证与面试口条见 [`docs/POSITIONING.md`](docs/POSITIONING.md)，取舍记录见 [ADR-0004](docs/adr/0004-optimize-for-auditability-not-generality.md)。

## 它做什么

给定一个自然语言任务（例如「在 Toolshop 里筛选出 Pliers 类目下价格低于 20 的商品，列出前三名的名字和价格」），Agent 会：

1. 读取当前页面的 accessibility tree（裁掉 banner / nav / 侧栏等 landmark 噪声）
2. 决定下一个原子动作（`goto` / `click` / `type` / `read` / `screenshot`）
3. 执行并记录 trace（动作、目标元素、a11y 快照、截图、耗时、决策理由）
4. 重复直到判定任务完成，或耗尽步数预算
5. 用断言 verifier 判定「真的完成了」，而不是「看起来点了」

遇到不可逆操作（提交、删除、支付）时**暂停并请求人工确认** —— Agent 永远不自己按下提交。

静态两张（方便逐帧看）：执行中，右侧框出正在操作的元素；结束后，左栏给出判定与结论。

| 执行中 | 结束后 |
|:--|:--|
| ![执行中](docs/screens/ui-live.png) | ![结束后](docs/screens/ui-done.png) |

## 人工确认点长什么样

`Checkout` 这类动作会停在原地等审批，不点不放行：

![遇到不可逆动作时暂停](docs/screens/03-confirm.png)

<sub>这张截图拍自早期单栏界面 —— 确认逻辑没变，只是布局改成了左右分栏，所以不再重拍。词表后来也收窄过一轮：`checkout`、`Continue` 这类纯导航不拦，只拦 `place order` / `pay` / `finish` / `delete` / `publish`。</sub>

## 界面

- **左栏对话**：点模板或直接输入任务。跑完之后可以继续追问，新指令会带上上一轮的结论与最后几步（只继承文字，不继承页面状态）。
- **右栏实时操作**：截图 + 红色高亮框标出它正在操作的元素。框量的是**动作发生前**那一帧（每步另存 `step-NN-before.png`），因为点击常常会跳页 —— 拿事后截图配事前坐标，框就会飘到别的元素上。点击截图可放大查看。
- **模板**：8 个内置任务，其中 5 个直接引用 `evals/tasks.json` 的评测条目 —— 模板不是摆设，每条都有断言能判对错。
- **历史回放**：点「历史运行」列出 `traces/` 下的所有运行，点开即回放；点任意一步可看当时的截图与高亮。
- **访问口令**：设置 `ACCESS_KEY` 后，写操作（起任务、确认）需要口令，读接口保持开放。

## 演示页（D5）

```bash
npm start            # 然后打开 http://localhost:3100
```

> ⚠️ 改完代码要先停掉服务再 `npm run build`：Windows 下运行中的 node 会占着 `dist/` 里的文件，tsc 会一直等着不报错。

左边是步骤流（动作、结果、耗时、失败归因），右边是每步的证据截图，底部在遇到不可逆动作时会弹出确认条。

人工确认点在代码里，不在提示词里：`src/agent/risk.ts` 命中「下单 / 支付 / 删除 / 发布 / 发送」等意图词，循环就停在 `confirm.request` 上，等 `POST /tasks/:id/confirm` 决议；超时按拒绝处理，判 `inconclusive`。模型没有绕过它的路径。

## 评测（D4）

```bash
npm run eval                       # 20 条全量，约 10-18 分钟
npm run eval -- --category form    # 只跑一类
```

评测集在 `evals/tasks.json`：navigation / extract / filter / form 各 5 条，每条带可在页面或回答上直接验证的断言。判定以断言为准，模型自报只在写不出断言时兜底。

方法与已知短板见 [`docs/EVAL.md`](docs/EVAL.md)，最近一次报告在 `evals/reports/latest.md`。

最近一次全量（2026-11-30）：**20/20，四类各 100%**。

| 类别 | pass rate |
|:--|:--:|
| navigation | 5/5（100%） |
| extract | 5/5（100%） |
| filter | 5/5（100%） |
| form | 5/5（100%） |

平均 5.65 步、约 1.34 万 token/任务、串行 11 分钟（平均 32 秒/条）。

> 别只看这个 100%：同一套任务在修 bug 过程中跑过 7 轮，成绩从 15/20 一路修到 20/20，每一轮失败都对应一个真实缺陷（长列表漏项、缺下拉框能力、确认点拦太宽…）。20 条样本的单轮 100% 统计意义有限，方差见 [`docs/EVAL.md`](docs/EVAL.md)。在这个规模下，「知道自己为什么不会错」比「跑出 100%」更值钱。

## 真实系统联动：13 条回归跑在自家企业知识库上

两个公开静态站能证明「能操作」，证明不了「能在真实系统上不出事」。所以拿自己另一个项目——**企业级知识库**（Vue3 + Element Plus SPA，17 个后端 controller、8 个视图、真实权限体系）——当被测系统，做回归测试。

```bash
node scripts/seed-knowledge-hub.mjs                   # 先播 6 份种子（幂等，只动 [E2E] 前缀）
node dist/scripts/run-eval.js --site knowledge-hub    # 13 条，约 11 分钟
```

**结果：13/13 通过（6 条 strict 断言依赖种子数据），平均 9.8 步、2.4 万 token，judge 兜底占比 0。**

**连跑 3 轮的稳定性**（同一套种子）：

| 轮次 | 通过 | 平均步数 |
|:--|:--:|--:|
| 1 | 13/13 | 9.5 |
| 2 | 13/13 | 9.2 |
| 3 | **11/13** | 10.1 |

均值 94.9%、标准差 **7.3 个百分点**、极差 85%–100%。11 条 3/3 稳定，2 条 2/3 ——
**单轮 100% 会高估稳定性**。两次失败同一个根因：模型猜 CSS 类名（`.ant-*`，而站点是 Element Plus），
连读空 3 次触发中止保护、回答为空。修法是把"别猜类名"写进工具失败信息和提示词，
修完那两条连跑 3 次全过。详见 [`docs/STABILITY.md`](docs/STABILITY.md)。

| 类别 | 通过 | 测什么 |
|:--|:--:|:--|
| auth | 2/2 | 错误密码被拒 / 正确密码进入 |
| documents | 3/3 | `[E2E]` 搜到 4 篇 / 草稿那篇标题 / 没有已归档的 |
| review | 1/1 | 审核待办数量 |
| scope | 2/2 | 成员账号只看到自己的文档 |
| search / qa / graph | 3/3 | 检索、AI 问答、知识图谱 |
| navigation | 2/2 | 菜单切换、直接访问路由 |

### 这一步暴露了 10 个缺陷，6 个只有真实 SPA 才会有

| 缺陷 | 根因 |
|:--|:--|
| **断言全过但答案是错的** | SPA 的 `router.push` 不阻塞 `click()`，点击返回时 URL 还没变，紧接着的 `observe()` 抓到跳转前的页面 |
| 点击落空但工具报成功 | 元素一部分在视口外（`box.y = -3.5`），Playwright 不报错 |
| 观察里没有「页面已变」信号 | 模型按上一步记忆操作旧元素 |
| landmark 裁剪对 SPA 完全无效 | Element Plus 用 `div` + `role=menubar`，没有 `banner`/`navigation` 等顶层 landmark |
| 分类统计硬编码四个名字 | 换成 `auth`/`documents`/… 直接崩在 `acc[r.category].total` |
| **`answerContains` 断言恒为真** | 实现只读 `all`/`any`，任务里写的是 `text` → 5 条断言不可能失败。**上一版 12/12 因此有水分** |
| 断言"6 篇"实际只有 4 篇 | 文档管理页是「我的文档」视图：请求带 `author_id=<当前用户>&exclude_archived=true` |

另外两个（无断言判定、多余截图）是通用的，在哪都会犯。

**为什么这件事值得写**：在两个静态站上 20/20 之后，一换到真实系统就暴露 10 个问题——**说明那 20/20 不是运气，而且换场景能立刻暴露新问题、每个都能定位到根因。**

其中"断言恒为真"那条最值得说：**一批永远会过的断言，比一堆失败更危险**，因为报告上看不出来。修完之后我把两条评测集都审计了一遍——好在 20 条基线用的是 `all` 数组，没有空断言，那个 20/20 是真实的。

联动方案、缺陷全表与复现方式见 [`docs/INTEGRATION-knowledge-hub.md`](docs/INTEGRATION-knowledge-hub.md)，站点配置在 [`sites/knowledge-hub.json`](sites/knowledge-hub.json)，任务集在 [`evals/knowledge-hub/tasks.json`](evals/knowledge-hub/tasks.json)。

### 被测系统本身：RAG 全链路实跑

回归测试只能证明"页面没坏"，证明不了"RAG 真的在检索"。所以另跑了一遍完整链路，十个节点逐张截图留证：

**文档管理 → 上传（自动解析）→ 搜索 → AI 问答 → 知识图谱**

最能说明问题的是问答页：**检索过程是可见的**——

```
知识库   已检索知识库文档      2
图谱     已检索知识图谱        7
记忆     已回忆 3 条记忆        3
知识库   命中 2 篇文档
结论：≤50 万元由部门负责人审批，>50 万元需 CTO 审批
引用来源 (2)
```

后端返回的 `sources` 里两条引用来自**两条不同的检索路径**：

| 引用 | kind | 来源 |
|:--|:--|:--|
| `[1]` | `knowledge` | 混合检索命中《项目立项与审批流程》 |
| `[4]` | `graph` | 知识图谱多跳 `CTO —审批→ 立项申请单` |

回答里 `CTO [1][4]` 同时挂了两个来源——**结论既有文档依据也有图谱依据**，不是单通道猜的。

完整证据链（含截图、API 原文、未跑通项）见 [`docs/RAG-FLOW-EVIDENCE.md`](docs/RAG-FLOW-EVIDENCE.md)。

## 服务接口（D3）

```bash
npm start                                        # http://localhost:3100

curl -X POST localhost:3100/tasks   -H "content-type: application/json"   -d '{"task":"打开 https://books.toscrape.com/ 告诉我首页图书总数","maxSteps":6}'
# → {"runId":"task-...","events":"/tasks/<runId>/events"}

curl -N localhost:3100/tasks/<runId>/events       # SSE 事件流
```

事件类型：`run.start` / `observation` / `decision` / `step.end` / `run.end` / `error`。
晚连上也能拿到完整历史（总线保留事件缓冲），D5 的前端直接订阅这一条流。

## 结构

```
src/
├── browser/      单实例 Chromium，串行执行
├── tools/        5 个原子工具 + 白名单注册表
├── agent/        观察裁剪 + 失败归因 + 步骤执行器 + 模型循环 + 事件总线
├── eval/         评测执行器 + 断言 verifier
├── sites/        站点配置加载（一份 JSON 声明一个被测系统）
└── trace/        每步落盘：trace.jsonl / obs-NN.json / step-NN.png
sites/
└── knowledge-hub.json   企业知识库的登录方式、路由、观察预算
evals/
├── tasks.json           20 条基线评测集（静态站）
└── knowledge-hub/       12 条回归集（真实 SPA）
scripts/
├── run-task.ts          单次任务，可选断言文件与 --site
├── run-eval.ts          评测执行器，支持 --site / --category / --ids
└── d1-books.ts          D1 验收脚本（固定步骤，不接模型）
```

## 已知边界

- 只喂 accessibility tree，纯视觉元素（canvas、图片按钮）无法操作
- 观察按字符预算截断（默认 6000），超长列表页只能看到前一部分
- 只做只读查找与表单填写，不做提交类操作
- trace 里 `type` 的 value 一律打码（连用户名也遮），宁可少看一点，也不让密码进版本库
- 目标是 sandbox 站点，不是通用网页爬虫

## 文档

| 文件 | 内容 |
|:--|:--|
| [PROJECT-BRIEF.md](docs/PROJECT-BRIEF.md) | 立项：目标、范围、决策、一周排期、DoD |
| [GLOSSARY.md](GLOSSARY.md) | 术语表：任务、观察、原子动作、判定、pass rate |
| [POSITIONING.md](docs/POSITIONING.md) | 与 RPA / Playwright MCP / 通用 Agent 的差异，以及不做什么 |
| [INTEGRATION-knowledge-hub.md](docs/INTEGRATION-knowledge-hub.md) | 真实系统联动：13 条回归集、十个缺陷、站点配置格式 |
| [RAG-FLOW-EVIDENCE.md](docs/RAG-FLOW-EVIDENCE.md) | 被测系统的 RAG 全链路实跑：十个节点截图与 API 原文 |
| [STABILITY.md](docs/STABILITY.md) | 13 条 × 3 轮的稳定性、方差、不稳定任务的根因与修法 |
| [docs/adr/](docs/adr/) | 架构决策记录 |

## License

MIT
