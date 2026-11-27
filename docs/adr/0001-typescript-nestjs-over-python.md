# 用 TypeScript + NestJS 构建浏览器 Agent，而不是 Python + LangGraph

浏览器操作 Agent 的常见组合是 Playwright + Python + LangGraph，但本项目选择 NestJS + TypeScript：复用已有项目的 trace（OpenTelemetry + Langfuse）、降级、SSE 与评测骨架，省掉重造基础设施的两三天；且 Playwright 在 TS 侧是一等公民，无需跨语言桥接。

代价是放弃 LangGraph 现成的状态机与 checkpointer，需要自己实现循环与中断恢复。被追问时的回答是：这个循环只有「观察-决策-执行-判定」四段，手写 200 行比引入框架更好调试；图结构真正变现要等到多 Agent 协作阶段，那时再迁移的成本是可控的。
