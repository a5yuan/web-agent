# 多轮稳定性：13 条知识库回归集 × 3 轮

> 单轮 13/13 说明不了稳定。这里连跑 3 轮，看方差和逐条稳定性。
> 全部为实测。逐条明细在 [`STABILITY-DATA.json`](STABILITY-DATA.json)（从 `evals/reports/stability-summary.json` 复制而来，
> 因为 `evals/reports/` 被 gitignore，不进仓库）。

---

## 1. 结果

**2026-12-03，同一套种子数据，串行连跑 3 轮。**

| 轮次 | 通过 | 平均步数 | token/条 | 用时 |
|:--|:--:|--:|--:|--:|
| 第 1 轮 | **13/13** | 9.5 | 22,715 | 825s |
| 第 2 轮 | **13/13** | 9.2 | 21,775 | 717s |
| 第 3 轮 | **11/13** | 10.1 | 23,192 | — |

- **通过率均值 94.9%，标准差 7.3 个百分点，极差 85% ~ 100%**
- 判定来源：全部断言，judge 兜底 0

### 逐条稳定性

| 任务 | 3 轮结果 | 结论 |
|:--|:--:|:--|
| kb-auth-01-bad-password | ✓ ✓ ✓ | 稳定 |
| kb-auth-02-login-ok | ✓ ✓ ✓ | 稳定 |
| kb-doc-01-seed-count | ✓ ✓ ✓ | 稳定 |
| kb-doc-02-seed-draft | ✓ ✓ ✓ | 稳定 |
| **kb-doc-03-archived-hidden** | ✓ ✓ ✗ | **不稳定（2/3）** |
| kb-review-01-pending | ✓ ✓ ✓ | 稳定 |
| kb-scope-01-own-docs-only | ✓ ✓ ✓ | 稳定 |
| kb-scope-02-member-total | ✓ ✓ ✓ | 稳定 |
| **kb-search-01-keyword** | ✓ ✓ ✗ | **不稳定（2/3）** |
| kb-qa-01-ask | ✓ ✓ ✓ | 稳定 |
| kb-graph-01-nodes | ✓ ✓ ✓ | 稳定 |
| kb-nav-01-menu-switch | ✓ ✓ ✓ | 稳定 |
| kb-nav-02-direct-route | ✓ ✓ ✓ | 稳定 |

**11 条 3/3，2 条 2/3，0 条 0/3。**

---

## 2. 两次失败是同一个根因

第 3 轮那两条都以**空回答**结束，`summary.json` 里写着：

```json
"verdict": "inconclusive",
"reason": "failed 3 steps in a row"
```

看 trace 就清楚了 —— 模型在猜 CSS 类名：

**kb-doc-03（文档管理页）**
```
6   screenshot dashboard                                    screenshot dashboard
7 X read  .ant-layout-sider, nav, aside                     no text matched
8 X read  .ant-layout-sider li, aside li, .ant-menu li      no text matched
9 X read  a                                                 no text matched
```

**kb-search-01（智能搜索页）**
```
10 X read .search-result-item .title, .result-item h3, a    no text matched
11 X read .search-result-list h3, .result-title, .ant-li…   no text matched
12 X read main a, main h3, main h4                          no text matched
```

三个特征：

1. **`.ant-*` 是 Ant Design 的类名，这个站是 Element Plus**（`.el-*`）——模型把框架先验套错了
2. **它没有回头读 a11y 树**，而是一直在猜第三个、第四个变体
3. **连续三次失败触发中止保护**，于是没调 `finish`，回答为空

**这不是"模型能力不行"，是"失败反馈没纠正它"。** 原来的报错只是 `no text matched`，没有告诉它"你猜的类名在观察里根本不存在"。

---

## 3. 修法

### 3.1 让失败信息能纠正行为

`src/tools/read.tool.ts`：读空时，如果 selector 里有点号/井号（即用了类名或 id），直接点破：

```
选择器 .search-result-item .title 没有匹配到任何文本。
不要凭框架经验猜 CSS 类名（本站是 Element Plus，不是 Ant Design）——
改用观察里真实出现过的 role+name 或文本定位，或者先 read body 看清楚有什么。
```

### 3.2 加两条提示词硬规则

```
2c. 禁止凭框架经验猜 CSS 类名（例如 .ant-layout-sider 是 Ant Design，本站多为
    Element Plus 的 .el-*；即便同框架，类名也不等于观察里出现的结构）。
    selector 里的关键类名必须能在当前观察中找到出处，否则改用 role+name 或文本定位。
2d. read 连续两次读空，说明定位方式错了，不要再试第三个猜出来的选择器——
    先 read body 把页面看清楚。
```

### 3.3 验证（修复后 3 次）

同一对任务（`kb-doc-03-archived-hidden` + `kb-search-01-keyword`）在修复后连跑 3 次：

| 次数 | 结果 |
|:--|:--:|
| 第 1 次 | 2/2 |
| 第 2 次 | 2/2 |
| 第 3 次 | 2/2 |

`总数：2，通过：2` 三次全中。修复前这两个任务 3 轮里各挂 1 次。

> **说明**：这是针对性验证（只跑这 2 条），不是完整 3 轮复跑。要更新第 1 节的基线数字，还得整套再跑 3 轮，本轮没做。

---

## 4. 跑这套东西时踩到的两个工具坑

这两条和 Agent 能力无关，但不知道就会得出错误结论。

### 坑 1：失败的轮次会产出一份"看起来很正常"的报告

第一版脚本只看 `evals/reports/latest.json` 是否存在，就当成"这一轮跑完了"。
实测时后端在第 1 轮结束后挂掉，第 2、3 轮 `run-eval` **4 秒就退出**（exit=2），
`latest.json` 还是上一轮的旧文件 —— 脚本把它复制成了 r2/r3。

结果：三轮成绩完全相同、**标准差 0.0**，看起来像"极其稳定"，实际只跑了一轮。

**修法**：报告里的 `startedAt` 必须晚于本轮开始时间，否则判该轮无效；开跑前做健康检查；汇总里标明"有效轮次 N"。

### 坑 2：被 kill 的轮次会留下孤儿循环，把后续拖慢 3 倍

中途 kill 掉一轮之后，未结束的 Agent 循环仍在等模型返回。它们和新一轮抢同一个本地模型网关，
于是每条任务从 **45 秒变成 144 秒**（实测：5 条任务跑了 12 分钟）。

清掉残留的 `run-eval` / `stability-run` 进程后，速度立刻回到 45 秒/条。

**教训**：跑评测前先确认没有上一轮的残留进程；否则测出来的"慢"是假的。

---

## 5. 这份结果能说明什么

- **不能**说"13/13 所以很稳"。3 轮里有一轮掉到 11/13，**单轮 100% 会高估稳定性**。
- **能**说：11 条任务 3/3 稳定，2 条 2/3，且两次失败有同一个可定位、可修的根因。
- 标准差 7.3 个百分点，主要来源就是那 2 条任务在"猜类名 → 连续失败 → 中止"这条路径上的偶发触发。

**下一步（未做）**：修完再整套跑 3 轮，看标准差是否收敛。第 1 节的数字是**修复前**的基线，
针对性验证（3.3）显示那两条已连续 3 次通过，但没有重跑全量。
