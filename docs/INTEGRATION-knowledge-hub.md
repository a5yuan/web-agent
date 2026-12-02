# 联动方案：web-agent × 企业级知识库

> 状态：**链路已跑通**（2026-12-01 首次真实运行），方案待落地。
> 本文所有数字都来自实测，出处写在每段末尾。

---

## 0. 一句话

把 web-agent 变成企业级知识库的**自动化验收工具**：不替代一次点击，而是替代**每次改动后重复点击的那一遍**。

---

## 1. 为什么是这两个项目

| | 企业级知识库（knowledge-hub） | web-agent |
|:--|:--|:--|
| 是什么 | 真实的企业级 SaaS，17 个后端 controller、8 个前端视图 | 浏览器操作 Agent，带 trace 与断言评测 |
| 缺什么 | **缺自动化验收**——每次改动靠人手点一遍 | 缺**真实的复杂被测系统**——只在两个公开静态站验证过 |
| 给对方什么 | 一套可重复的回归测试 | 一个真实的企业后台场景 |

这是**互补**，不是拼凑：知识库提供"复杂且真实"的被测对象，web-agent 提供"可重复且可归因"的验证手段。

---

## 2. 已实测：13 条回归集全通过（含种子数据）

**2026-12-02 全量跑，13/13 通过，其中 6 条是 strict 断言（依赖种子数据的具体值）。**

| 指标 | 值 |
|:--|--:|
| 通过 | 13/13（100%） |
| 断言档位 | strict 6 / loose 7 |
| 平均步数 | 9.8 |
| token | in 289,752 / out 21,262 / cached 180,864 → 约 2.4 万/条 |
| 总耗时 | 11 分 16 秒 |
| judge 兜底占比 | 0（全部断言判定） |

| 类别 | 通过 | 任务内容 | 档位 |
|:--|:--:|:--|:--:|
| auth | 2/2 | 错误密码被拒、正确密码进入 dashboard | loose |
| documents | 3/3 | `[E2E]` 搜到 4 篇 / 草稿那篇的标题 / 没有已归档的 | **strict** |
| review | 1/1 | 审核待办数量 | loose |
| scope | 2/2 | zhangsan 搜 `[E2E]` 得 1 篇 / 他的列表总共 1 篇 | **strict** |
| search | 1/1 | 关键词检索首条标题 | loose |
| qa | 1/1 | AI 问答页发起提问并收到回答 | loose |
| graph | 1/1 | 知识图谱页实体/关系 | loose |
| navigation | 2/2 | 菜单切换、直接访问路由 | loose |

**复现**：

```bash
node scripts/seed-knowledge-hub.mjs                    # 先播种子（幂等）
node dist/scripts/run-eval.js --site knowledge-hub     # 13 条，约 11 分钟
```

### 2.0.1 必须先说清：上一版 12/12 有水分

第一次跑出的 12/12（2026-12-02 01:51）**不可全信**。原因见第 2.3 节第 9 条：
`answerContains` 断言只读 `all`/`any`，而任务里写的是 `text` —— 这类断言**恒为真**。
那 12 条里有 5 条属于这种情况，也就是说它们当时不可能失败。

修完之后同一套任务重跑，才是现在的 13/13。

**这条比数字本身重要**：一批"永远会过"的断言，比一堆失败更危险，因为报告上看不出来。

> 顺带审计了 20 条基线评测集：它用的是 `all` 数组，**没有空断言**，之前那个 20/20 是真实的。
> 审计脚本：`node scripts/audit-assertions.js evals/tasks.json evals/knowledge-hub/tasks.json`

### 2.0 首次单任务运行（2026-12-01）

任务：登录 → 进入文档管理 → 报出第一份文档名称。

| 指标 | 值 |
|:--|--:|
| 结果 | 正确（与真实 API 数据逐项核对一致） |
| 步数 | 9 |
| 耗时 | 73.4 秒 |
| token | in 18,955 / out 1,325 / cached 9,856（9 次模型调用） |
| runId | `task-2026-12-01T03-25-58-096Z-8l39` |

**正确性核对**：模型报「共 4 篇，第一份是紫晶项目预算审批（团队内）」。真实数据 4 篇，第一份正是该文档（2026-11-30 02:21:13，已发布，仅本人可见）。

> 出处：`traces/task-2026-12-01T03-25-58-096Z-8l39/`

### 2.1 观察预算：够用，但贴着上限

企业知识库前端是 Element Plus 的 SPA。裁剪后的 a11y 快照实测：

| 页面 | 原始 | 裁剪后 | 超 6000？ |
|:--|--:|--:|:--|
| dashboard | 3,040 | 2,639 | 否 |
| documents | 3,516 | 2,882 | 否 |
| search | 636 | 235 | 否 |
| **ai-qa** | **6,238** | **5,576** | **否（余 424）** |
| knowledge-graph | 1,370 | 493 | 否 |

**关键发现：landmark 裁剪对 SPA 完全无效。** dashboard 在加 `menubar` 之前，裁剪前后都是 2,890 —— 因为 Element Plus 用 `div` + `role=menubar` 搭左侧菜单，没有 `banner` / `navigation` / `complementary` / `contentinfo` 这些顶层 landmark。

把 `menubar` / `toolbar` 加进 `NOISE_ROLES` 后，每页稳定省下约 400 字符；`search` 页从 636 掉到 235（砍掉 63%），`ai-qa` 从 5,977 降到 5,576。

**这个发现推翻了原方案的一个假设**：原计划担心 SPA 撑爆截断、要加"按路由/组件裁剪"，实测不需要。真正的结论是——**裁剪策略的覆盖面是站点相关的，`NOISE_ROLES` 是一个需要随站点扩展的清单，不是一次性配好的常量。**

> 出处：`scripts/probe-kb-a11y.js`；改动在 `src/agent/observation.ts` 的 `NOISE_ROLES`。

### 2.2 这次运行暴露的缺陷（已修）

| # | 现象 | 根因 | 代价 | 修法 |
|:--|:--|:--|:--|:--|
| 1 | 第 5 步在已跳转的页面上继续往"密码框"打字，失败 | 观察里 URL 已变，但**没有显式的"页面已跳转"信号**，模型凭上一步记忆行动 | 1 步 + 约 2,000 token | 观察头部加一行 `[URL 已变：login → dashboard]`；或对跳转后的第一步强制重新观察 |
| 2 | 判定是 `finish:done` 自报，无断言 | 单次任务运行（`run-task`）不跑 verifier | 无法发现"说对了但实际错" | 知识库任务必须走 `evals/` 而非 `run-task`，每条配断言 |
| 3 | 第 8 步 `screenshot` 多余（`read` 已拿到数据） | 截图工具的 description 没说明"仅在需要留证时用" | 1 步 | 改工具描述，明确"不是每步都要截图" |
| 4 | **断言通过但答案是错的**：断言时 `page.url()` 已是 `/documents`，模型回答却基于 `/dashboard` 的旧观察 | **SPA 的 `router.push` 不阻塞 `click()`**，点击返回时 URL 还没变，紧接着 `observe()` 抓到跳转前的页面 | 修复前 9 步且答错，修复后 7 步答对 | `click` 后 `waitForFunction` 比对 `location.href`，变了才等 `domcontentloaded` + 300ms |
| 5 | 点击落空但工具报成功（`box.y = -3.5`，元素一部分在视口外） | 点击坐标落在视口上方，Playwright 不报错 | 1 步白跑 | 元素中心不在视口内时直接返回失败 |
| 6 | 换成知识库任务集，runner 直接崩在 `acc[r.category].total` | 分类统计硬编码了 `navigation/extract/filter/form` 四类 | 整轮评测跑不完 | 改为按数据动态聚合，`Category` 从枚举改为 `string` |
| 7 | 密码框填了 19 个字符（真实密码 6 位） | `.env` 里的值被存成了 `{{SECRET_xxx}}` 占位符文本 | 登录必然失败，且日志只显示"filled 19 chars" | 改回真实值；新增 `scripts/check-env.js` 专门查这个 |
| 8 | 成员账号登录 401 | 任务里写的 `li` 根本不存在（登录页提示过时）。真实用户只有 `admin` / `zhangsan` / `reviewer` / `user` | 整条任务失败 | 改 `zhangsan` |
| 9 | **`answerContains` 断言恒为真** | 实现只读 `all`/`any`，任务里写的是 `text`。于是 `missingAll=[]`、`anyList=[]`、`anyOk=true` → `ok=true` | 5 条断言不可能失败，12/12 有水分 | 支持 `text` 作 `all:[text]` 简写；**没给判据的断言直接判失败**；补单测 `scripts/test-verifier.js` |
| 10 | 断言"6 篇"实际只有 4 篇 | **文档管理页不是"全部文档"**：UI 请求带 `author_id=<当前用户>&exclude_archived=true`，是「我的文档」视图 | 之前设计的权限隔离任务测的其实是作者过滤，不是权限规则 | 按实测重设断言；把 `permission` 类改名 `scope`，并写明"三规则无法从该页面验证" |

**这些缺陷不是"项目不行"，恰恰是联动价值所在**：在静态站上跑 20/20 没暴露的问题，一换到真实 SPA 就全出来了。**十个缺陷里，有六个只有在这个真实系统上才会出现。**

> 第 7 条特别值得记：环境变量看着有值、`len=19`，肉眼几乎不可能发现。所以留了 `check-env.js`——它只打印长度和"是否为占位符"，不打印值。

---

## 3. 谁测谁（范围决策）

**决策：web-agent 当测试员，去操作知识库前端，验证业务流程。**

不做：让 web-agent 判断知识库 RAG Agent 的**回答质量**。理由：那需要一套"回答对不对"的评测标准（相关性、引用准确性、无幻觉），是另一个课题。**先做页面级流程验收，回答质量评估只留扩展点。**

### 3.1 测什么：三个层次，只做第三个

| 层次 | 内容 | 现状 |
|:--|:--|:--|
| 冒烟 | 主流程能不能走通 | 已有 `scripts/probe-agent.mjs`，但是脚本 |
| 冒烟 + 断言 | 走完还要断言页面出现预期内容 | 部分手工做过 |
| **回归集** | 关键流程固化成任务集，每次改动跑一遍出报告 | **本方案要做** |

**"减少人工测试"的真正含义不是替代一次点击，是替代每次改动后的重复点击。**

### 3.2 回归集：12 条，已全部落地并通过

| id | 类别 | 任务 | 当前断言档 |
|:--|:--|:--|:--:|
| `kb-auth-01-bad-password` | auth | 错误密码登录应被拒绝 | loose |
| `kb-auth-02-login-ok` | auth | 正确密码进入 dashboard | loose |
| `kb-doc-01-list-count` | documents | 列表显示总数 | loose |
| `kb-doc-02-first-name` | documents | 报出第一份文档名称 | loose |
| `kb-doc-03-search-filter` | documents | 搜索「钢铁」过滤结果 | loose |
| `kb-review-01-pending` | review | 审核待办数量 | loose |
| `kb-perm-01-member-isolation` | permission | 成员账号（`zhangsan`）文档可见性 | loose |
| `kb-search-01-keyword` | search | 检索「预算」首条标题 | loose |
| `kb-qa-01-ask` | qa | AI 问答页发起提问 | loose |
| `kb-graph-01-nodes` | graph | 知识图谱实体/关系 | loose |
| `kb-nav-01-menu-switch` | navigation | 左侧菜单切换 | loose |
| `kb-nav-02-direct-route` | navigation | 直接访问路由 | loose |

**全部 loose 档**：只验结构存在（URL 匹配、答案含数字），不依赖具体数据值。收紧到 strict 需要种子数据（第 4 节）。

**未纳入的候选**（需要种子数据支撑，暂不做）：
- 「通过一条待审文档后状态变更」—— 涉及不可逆写操作，且需要确定的待审数据
- 「打开详情显示元信息」—— 详情页路由未确认，未实测
| 导航 | 左侧菜单可切换到各模块 | 每次点击后 URL 与页面标题匹配 |

**每条必须有断言，不允许只靠 `finish` 自报。**

---

## 4. 测试数据从哪来

**决策：造一份固定种子数据，断言依赖具体内容。**

### 4.1 为什么不用现有数据 / 不用 Mock

| 方案 | 问题 |
|:--|:--|
| 复用现有真实数据 | 断言只能写"有列表"，证明不了检索对不对 |
| 切回 MSW Mock | **测 Mock 没有意义**——真实后端的检索、权限、异步管道全被绕过 |

当前状态：前端 `.env.local` 已设 `VITE_ENABLE_MOCK=false`，全量走真实后端 `:3000`。**这个设置必须保持**，否则整个联动失去意义。

### 4.2 种子数据：已实现，6 份文档

```bash
node scripts/seed-knowledge-hub.mjs --dry-run   # 只打印计划，不写
node scripts/seed-knowledge-hub.mjs             # 幂等：先清 [E2E]，再插入
node scripts/seed-knowledge-hub.mjs --clean     # 只清理
```

| 标题 | 状态 | 权限 | 归属 | 用途 |
|:--|:--|:--|:--|:--|
| `[E2E] 预算审批流程-v1` | 已发布 | 私有 | admin | admin 列表里能看见 |
| `[E2E] 全员公告-v1` | 已发布 | 公开 | admin | 权限对照 |
| `[E2E] 草稿待完善-v1` | 草稿 | 私有 | admin | 状态断言的目标 |
| `[E2E] 待审核文档-v1` | 待审核 | 私有 | admin | 审核队列有货 |
| `[E2E] 已归档制度-v1` | 已归档 | 私有 | admin | 验证列表默认排除归档 |
| `[E2E] 张三私有笔记-v1` | 已发布 | 私有 | zhangsan | 作者隔离的对照 |

**状态流转**（`REVIEW_ENABLED=true` 时不能直接建已发布）：

```
草稿(0) --/publish--> 待审核(2) --/approve--> 已发布(1) --/archive--> 已归档(3)
```

**实测校验**（`scripts/verify-seed-visibility.js`）：

| 账号 | API 可见总数 | 可见 `[E2E]` | 为什么 |
|:--|:--:|:--:|:--|
| admin | 15 | 6 | 管理员看全部 |
| zhangsan | 3 | 2 | 公开的 + 自己的 |
| reviewer | 3 | 2 | 公开的 + 待审核的（审核人额外可见待审） |

### 4.3 三条必须知道的事实

**① 幂等已验证**：连跑两次，第二次"删除 6 篇 → 插入 6 篇"，总数仍是 15。

**② 只动 `[E2E]`，绝不碰真实数据**：脚本先拉全量列表再按前缀过滤。现有 9 篇真实文档两次运行后原样保留。

**③ 文档管理页是「我的文档」**：UI 请求带 `author_id=<当前用户>&exclude_archived=true`。
所以
- admin 搜 `[E2E]` → 4 篇（他自己名下、非归档的）
- zhangsan 搜 `[E2E]` → 1 篇（只有他自己的）
- 已归档的那份**永远不会出现在列表里**（`exclude_archived`）

这也意味着：**权限三规则（本人 / 已发布+公开 / 已发布+本团队）无法从这个页面验证**，
能验证的是"列表按作者隔离"。任务集里那一类因此命名为 `scope` 而不是 `permission`。

### 4.4 知识库侧发现的一个问题（非本项目缺陷）

种子连跑两次后，审核工作台出现 **2 条同名待审**。原因是 `DELETE /document/:id` 是**软删除**，
而审核队列的查询没有过滤 `deleted` —— 被软删的待审文档仍留在队列里。

这是知识库侧的行为，不符合"删了就不该再出现"的直觉。记在这里，不作修改（被测系统不该为了测试而改）。

---

## 5. 工程上怎么连（两个独立仓）

**决策：两个独立仓，靠一份站点配置文件连。**

```
web-agent/
├── sites/
│   └── knowledge-hub.json      ← 联动的全部内容
└── evals/
    └── knowledge-hub/
        └── tasks.json           ← 知识库专属任务集
```

### 5.1 为什么不同仓、不做 npm 包

| 方案 | 否决理由 |
|:--|:--|
| 同仓（搬进知识库仓库） | 破坏 web-agent 作为**独立项目**的展示价值 |
| 独立仓 + npm 包 | 太重，一周做不完；且知识库 CI 还没建立 |

**配置文件是"联动"的全部内容**，也是面试时最好讲的东西：一份 JSON 声明"这个站点怎么登录、有哪些流程要测、断言是什么"。

### 5.2 站点配置格式（草案）

```jsonc
{
  "name": "knowledge-hub",
  "baseUrl": "http://localhost:5173",
  "healthCheck": "http://localhost:3000/health",
  "auth": {
    "loginPath": "/login",
    "fields": {
      "username": { "role": "textbox", "name": "用户名" },
      "password": { "role": "textbox", "name": "密码" }
    },
    "submit": { "role": "button", "name": "登 录" },
    "successUrlContains": "/dashboard",
    "accounts": {
      "admin": { "username": "admin", "passwordEnv": "KB_ADMIN_PASSWORD" },
      "member": { "username": "li", "passwordEnv": "KB_MEMBER_PASSWORD" }
    }
  },
  "routes": {
    "dashboard": "/dashboard",
    "documents": "/documents",
    "review": "/review",
    "search": "/search",
    "aiQa": "/ai-qa",
    "graph": "/knowledge-graph"
  },
  "observation": { "maxChars": 6000 },
  "tasksFile": "evals/knowledge-hub/tasks.json"
}
```

**注意 `passwordEnv`**：密码不进仓库，从环境变量读——沿用现有 `{{VAR}}` 插值机制。

---

## 6. 模板怎么过渡到用户

**决策：模板分三层。**

| 层 | 内容 | 存放 | 谁维护 |
|:--|:--|:--|:--|
| 内置模板 | 通用网页操作（查价格、比大小、填表） | 仓库 `evals/templates.json` | 项目 |
| **项目模板** | 知识库专属（查审核积压、验权限隔离…） | 仓库 `sites/knowledge-hub.json` + tasks | **本次联动的产出** |
| 我的模板 | 用户自建 | 本地 `~/.config/...` 或 localStorage | 用户 |

**为什么不把模板等同于评测任务**：两者断言严格程度不同——评测任务要求断言可复现，用户模板允许"看一眼结果就行"。混成一锅以后两边都不好用。

---

## 7. 落地顺序（1–3 已完成）

| # | 事项 | 依赖 | 状态 |
|:--|:--|:--|:--|
| 1 | 修已暴露缺陷（跳转信号 / 强制断言 / 截图描述 / 迟到跳转 / 点空） | 无 | ✅ 完成（5 个缺陷，`6c871da`） |
| 2 | `sites/knowledge-hub.json` + 加载逻辑 | 1 | ✅ 完成（`5ee009c`） |
| 3 | 12 条任务集 + 断言（loose 档） | 2 | ✅ 完成，**12/12 通过**（`5e59baf`） |
| 4 | 种子数据脚本 | 3 | ✅ 完成（6 份，幂等已验证） |
| 5 | 把断言收紧到依赖种子具体值 | 4 | ✅ 完成（6 条 strict，13/13 通过） |
| 6 | 修 `answerContains` 空断言 | 5 | ✅ 完成（`scripts/test-verifier.js` 5 条单测） |

**现在一条命令出报告**：

```bash
node scripts/seed-knowledge-hub.mjs && node dist/scripts/run-eval.js --site knowledge-hub
```

---

## 8. 边界（明确不做）

- **不做回答质量评测**：RAG 答案相关性/引用准确性是另一套标准，只留扩展点
- **不做性能测试**：不测并发、不测响应时间分布
- **不做 CI 集成**：知识库还没有 CI，先手动跑
- **不覆盖 canvas / 图表交互**：a11y 无文本可读，知识图谱的可视化部分只能验"有节点文本"
- **不替代人工验收**：回归集负责"没坏"，新功能的正确性仍需人判断

---

## 9. 这份方案能证明什么

对求职而言，这个联动补上了 web-agent 最大的短板——**只在两个公开静态站验证过**。现在它有：

1. 一个**真实的复杂被测系统**（17 个 controller、8 个视图、真实权限体系）
2. 一套**可重复的回归集**（13 条，13/13 通过，6 条 strict 依赖种子数据，平均 9.8 步 / 2.4 万 token）
3. **十个真实暴露并修掉的缺陷**，其中六个只在这个真实系统上才会出现
4. 三个**可复述的认知升级**：
   - landmark 裁剪对 SPA 无效 → 裁剪清单是站点相关的
   - SPA 的 `router.push` 不阻塞 `click()` → "断言通过但答案错"可以是真的
   - **断言没给判据会恒真** → 一批永远会过的断言比一堆失败更危险，因为报告上看不出来

比"通过率"更能说明问题的是：**换一个场景，它立刻暴露出十个新问题，而且每个都能定位到根因、每个都有可验证的修法。**

面试可以说的一句话：

> 我在两个公开静态站上跑出 20/20 之后，拿自己另一个项目（企业知识库）当被测系统做回归测试，一上手就暴露了八个问题——包括"断言全过但答案是错的"这种，根因是 SPA 的路由跳转不阻塞点击返回。修完之后 12 条回归全过。**这说明那 20/20 不是运气，是真的知道怎么让它不错。**
