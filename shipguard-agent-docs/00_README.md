# ShipGuard Agent 项目开发文档总览

## 1. 项目一句话定义

**ShipGuard Agent 是一个面向工程团队的 AI 代码交付可信层。它不直接与 Claude Code、OpenCode、Cursor、Codex 等 coding agent 竞争，而是在它们之后负责理解变更、验证变更、审查变更、治理风险，并让团队更放心地把 AI 或人类生成的代码合并和上线。**

产品口号：

> Make AI code mergeable. 让 AI 写的代码真正可合并、可上线、可负责。

完整产品形态包含三个入口和五个核心能力：

- 三个入口：Issue-to-Plan、PR Trust Reviewer、Release Guard；
- 五个核心能力：ChangeGraph、Evidence Pack、Agent Orchestrator、Team Memory、Safe Action Gate。

MVP 只验证其中最锋利的切口：**GitHub PR Trust Reviewer**。

产品原则：

> ShipGuard 不替代人工 review，不自动修复，不自动合并，不承诺代码安全；它为合并决策提供有证据、有置信度、有下一步动作的辅助判断。

## 2. 核心问题

AI coding 工具已经明显提升了代码生成速度，但软件开发流程中的瓶颈正在从“写代码”转移到：

- 变更是否符合需求；
- 影响范围是否被理解；
- 测试是否覆盖关键风险；
- review 是否能跟上 AI 生成代码的速度；
- 合并后是否会破坏线上系统；
- 团队隐性工程规则是否被遵守；
- 代码生成 agent 的行为是否可追踪、可审计、可治理。

ShipGuard 要解决的是 **AI 时代的软件交付信任问题**。

## 3. MVP 定位

MVP 不做完整 coding agent，而是先做：

> **AI PR Trust Reviewer：面向 GitHub Pull Request 的智能风险审查 Agent。**

MVP 平台口径为 **GitHub only**。GitLab、Jira、Linear、Slack、外部 coding agent、自动修复、自动合并和 Release Guard 均属于后续阶段。

MVP 主要输出：

- PR 摘要；
- 影响范围分析；
- 风险评分；
- 缺失测试识别；
- 团队规则检查；
- 是否建议合并；
- 可执行的修复建议。

## 4. 文档目录

| 文件 | 用途 | 主要读者 |
|---|---|---|
| `01_PRODUCT_REQUIREMENTS.md` | 产品需求文档 PRD | PM、研发负责人、设计、销售 |
| `02_MVP_SCOPE_AND_ROADMAP.md` | MVP 范围与路线图 | PM、研发、管理层 |
| `03_USER_STORIES_AND_WORKFLOWS.md` | 用户故事与核心流程 | PM、设计、前后端研发 |
| `04_SYSTEM_ARCHITECTURE.md` | 系统架构设计 | 后端、平台、架构师 |
| `05_AGENT_ORCHESTRATION_DESIGN.md` | Agent 编排设计 | AI 工程师、平台工程师 |
| `06_CHANGEGRAPH_DESIGN.md` | ChangeGraph 代码变更图谱设计 | 后端、AI、数据工程师 |
| `07_API_SPEC.md` | API 与 Webhook 规范 | 前端、后端、集成工程师 |
| `08_DATA_MODEL.md` | 数据模型与数据库设计 | 后端、数据、DevOps |
| `09_PROMPT_POLICY_DESIGN.md` | Prompt、策略与审查规则设计 | AI 工程师、PM、安全 |
| `10_SECURITY_PRIVACY_COMPLIANCE.md` | 安全、隐私与合规设计 | 安全、平台、企业客户 |
| `11_TESTING_QA_PLAN.md` | 测试与质量保障计划 | QA、研发、PM |
| `12_DEVOPS_DEPLOYMENT.md` | DevOps、部署与运维设计 | DevOps、平台工程师 |
| `13_ANALYTICS_METRICS.md` | 指标、埋点与评估体系 | PM、数据、增长 |
| `14_UI_UX_SPEC.md` | UI/UX 产品界面说明 | 设计、前端、PM |
| `15_OPERATION_RUNBOOK.md` | 运行手册与故障处理 | SRE、客服、工程团队 |
| `16_PROJECT_PLAN_AND_TASK_BREAKDOWN.md` | 项目计划与任务拆解 | PM、研发负责人 |
| `17_AGENT_EVALUATION_BENCHMARK.md` | Agent 评测基准与回归集 | AI 工程师、QA |
| `18_GLOSSARY.md` | 术语表 | 全员 |
| `19_BUSINESS_AND_MARKET_POSITIONING.md` | 商业化与市场定位 | PM、销售、管理层 |
| `20_TEAM_MEMORY_DESIGN.md` | Team Memory 设计 | PM、AI、平台工程师 |

## 5. 推荐研发启动方式

建议按以下顺序阅读与执行：

1. PM 与 Tech Lead 阅读 `01`、`02`，确定 MVP 边界；
2. 架构师阅读 `04`、`06`、`08`，确定技术方案；
3. 后端先实现 GitHub App、PR Ingestion、Review Job、Evidence Pack API；
4. AI 工程师根据 `05`、`09`、`17` 实现审查 agent 与评测集；
5. 前端根据 `14` 实现最小 Report Detail 页面，完整 Dashboard 延后；
6. DevOps 根据 `12` 建立 staging、production、监控与回滚；
7. QA 根据 `11` 建立端到端测试与 LLM 质量评估。

## 6. 项目初始技术栈建议

推荐但非强制：

- 后端：TypeScript + Node.js / NestJS，或 Python + FastAPI；
- Web 前端：Next.js + React；
- 数据库：PostgreSQL；
- ChangeGraph Lite：MVP 优先使用 PostgreSQL 与轻量文件/依赖索引，完整图数据库延后；
- 队列：Redis Queue / BullMQ / Temporal；
- LLM：可插拔，多模型路由；
- 部署：Docker + Kubernetes；
- 集成：GitHub App 为第一优先级。

## 7. MVP 成功标准

MVP 成功不是“模型看起来聪明”，而是下面这些指标成立：

- 高风险 PR 中，至少 30% 能被 ShipGuard 提前识别出关键问题；
- Senior reviewer 平均 review 时间下降 20% 以上；
- ShipGuard 的“需要补测试”建议被采纳率超过 25%；
- 团队愿意把 ShipGuard report 作为 PR review 的固定输入；
- 至少 3 个试点团队持续使用 4 周以上。

## 8. 文档维护规则

- 每次需求范围调整，必须更新 `01_PRODUCT_REQUIREMENTS.md` 与 `02_MVP_SCOPE_AND_ROADMAP.md`；
- 每次架构变更，必须更新 `04_SYSTEM_ARCHITECTURE.md`；
- 每次新增 agent、prompt 或规则，必须更新 `05_AGENT_ORCHESTRATION_DESIGN.md` 与 `09_PROMPT_POLICY_DESIGN.md`；
- 每次新增数据库表或字段，必须更新 `08_DATA_MODEL.md`；
- 每次新增风险类型或评测 case，必须更新 `17_AGENT_EVALUATION_BENCHMARK.md`；
- 每次商业包装、目标客户或定价假设变化，必须更新 `19_BUSINESS_AND_MARKET_POSITIONING.md`；
- 每次团队规则、历史 PR 学习或 review 偏好机制变化，必须更新 `20_TEAM_MEMORY_DESIGN.md`。
