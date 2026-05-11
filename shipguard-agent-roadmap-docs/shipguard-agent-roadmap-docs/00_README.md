# ShipGuard Agent 项目文档总览

## 项目定位

ShipGuard Agent 是面向工程团队的 **AI Code Delivery Trust Layer**。

它不试图成为另一个“更会写代码”的 coding agent，而是解决 AI 时代软件开发流程中更稀缺的问题：

> AI 或人类写出的代码，团队是否敢 review、敢 merge、敢上线、敢负责。

ShipGuard 的长期目标是覆盖从需求、编码、测试、审查、合并、发布、监控、事故、修复到治理的完整软件交付链路。但第一阶段必须严格收敛。

## 产品原则

ShipGuard 不替代人工 review，而是为合并决策提供有证据、有置信度、有下一步动作的辅助判断。

核心原则：

1. **Evidence first**：所有风险判断必须有证据引用。
2. **Human-in-control**：高风险行为必须由人审批。
3. **Trust before automation**：先建立可信审查，再做自动修复和自动合并。
4. **Context over code generation**：护城河不是写代码能力，而是团队工程上下文。
5. **Least privilege**：默认最小权限、最小数据存储、最小自动化范围。
6. **No hidden action**：所有 agent 行为都必须可审计、可解释、可回放。

## 长期三入口

1. **Issue-to-Plan**：需求进入开发之前，分析影响范围、风险和测试计划。
2. **PR Trust Reviewer**：PR 阶段生成 Evidence Pack，帮助判断是否可合并。
3. **Release Guard**：上线前后生成 rollout、rollback、migration、feature flag 和监控建议。

## 长期五能力

1. **ChangeGraph**：代码、服务、API、数据库、测试、owner、历史 PR 与事故的工程图谱。
2. **Evidence Pack**：结构化、可审计、可展示、可评测的核心报告对象。
3. **Agent Orchestrator**：调度外部 coding agent，但由 ShipGuard 验证和治理。
4. **Team Memory**：团队规则、review 偏好、高风险路径、历史事故和发布习惯的沉淀。
5. **Safe Action Gate**：权限边界、审批点、审计日志、沙箱和自动化等级控制。

## MVP 范围

MVP 只做：

> **GitHub PR Trust Reviewer**

P0 包含：

- GitHub App
- Webhook
- PR diff/context 获取
- 现有 GitHub Checks / Actions / commit status 读取
- analysis job
- 基础 LLM + 规则审查
- ChangeGraph Lite
- Evidence Pack v1
- GitHub Check 发布
- 最小 Report Detail 页面
- 基础日志、错误追踪、审计
- Prompt injection 防护

P0 明确不做：

- GitLab
- Jira
- Linear
- Slack
- 外部 coding agent
- 自动修复
- 自动合并
- Release Guard
- 完整 Dashboard
- Analytics
- Team Management
- Rules Editor
- 完整 ChangeGraph

## 文档目录

| 文件 | 内容 |
|---|---|
| `01_PRODUCT_VISION_AND_PRINCIPLES.md` | 产品愿景、原则、非目标 |
| `02_ROADMAP_P0_TO_P7.md` | P0 到 P7 完整路线图 |
| `03_P0_MVP_SCOPE.md` | P0 MVP 范围锁定 |
| `04_P1_PRIVATE_ALPHA_SCOPE.md` | P1 团队级 PR Trust 平台 |
| `05_P2_BETA_ISSUE_TO_PLAN.md` | P2 Issue-to-Plan 与协作集成 |
| `06_P3_AGENT_ORCHESTRATION.md` | P3 外部 coding agent 编排 |
| `07_P4_RELEASE_GUARD.md` | P4 上线可信治理 |
| `08_P5_AUTONOMOUS_MAINTENANCE.md` | P5 自动维护与自动修复 |
| `09_P6_AI_SOFTWARE_DELIVERY_OS.md` | P6 企业级 AI 软件交付操作系统 |
| `10_P7_ENGINEERING_AUTOPILOT_OPTIONAL.md` | P7 可选远期愿景 |
| `11_CORE_USER_STORIES.md` | 核心用户故事和工作流 |
| `12_SYSTEM_ARCHITECTURE.md` | 系统架构 |
| `13_GITHUB_INTEGRATION.md` | GitHub App 与 Check 集成 |
| `14_EVIDENCE_PACK_SCHEMA.md` | Evidence Pack schema |
| `15_FINDING_SCHEMA_AND_TAXONOMY.md` | Finding 分类和结构 |
| `16_ANALYSIS_JOB_PIPELINE.md` | 分析任务状态机和管线 |
| `17_CHANGEGRAPH_DESIGN.md` | ChangeGraph Lite 到完整 ChangeGraph |
| `18_TEAM_MEMORY_DESIGN.md` | Team Memory 设计 |
| `19_RULES_ENGINE_AND_RULES_EDITOR.md` | 规则系统与 Rules Editor |
| `20_EXTERNAL_AGENT_PROTOCOL.md` | 外部 agent 协议 |
| `21_RELEASE_GUARD_DESIGN.md` | Release Guard 设计 |
| `22_API_SPEC.md` | API 规格 |
| `23_DATA_MODEL.md` | 数据模型 |
| `24_UI_UX_SPEC.md` | UI / UX 规格 |
| `25_SECURITY_PRIVACY_COMPLIANCE.md` | 安全、隐私、合规 |
| `26_PROMPT_INJECTION_AND_AI_POLICY.md` | Prompt injection 与 AI 安全策略 |
| `27_TESTING_QA_BENCHMARK.md` | 测试、QA、评测集 |
| `28_DEVOPS_DEPLOYMENT.md` | DevOps 与部署 |
| `29_OBSERVABILITY_RUNBOOK.md` | 可观测性和运维手册 |
| `30_ANALYTICS_AND_SUCCESS_METRICS.md` | 指标和商业价值衡量 |
| `31_BUSINESS_AND_MARKET_POSITIONING.md` | 商业化和市场定位 |
| `32_PROJECT_PLAN_AND_TASK_BREAKDOWN.md` | 项目计划和任务拆解 |
| `33_GLOSSARY.md` | 术语表 |

## 建议落地顺序

1. 先评审 `02_ROADMAP_P0_TO_P7.md` 和 `03_P0_MVP_SCOPE.md`，锁定阶段边界。
2. 后端先读 `12_SYSTEM_ARCHITECTURE.md`、`13_GITHUB_INTEGRATION.md`、`16_ANALYSIS_JOB_PIPELINE.md`、`23_DATA_MODEL.md`。
3. AI 工程先读 `14_EVIDENCE_PACK_SCHEMA.md`、`15_FINDING_SCHEMA_AND_TAXONOMY.md`、`26_PROMPT_INJECTION_AND_AI_POLICY.md`、`27_TESTING_QA_BENCHMARK.md`。
4. 前端先读 `24_UI_UX_SPEC.md` 和 `14_EVIDENCE_PACK_SCHEMA.md`。
5. DevOps / Security 先读 `25_SECURITY_PRIVACY_COMPLIANCE.md`、`28_DEVOPS_DEPLOYMENT.md`、`29_OBSERVABILITY_RUNBOOK.md`。

## 当前推荐状态

- 路线图版本：`v2.1+`
- MVP 口径：`GitHub PR Trust Reviewer only`
- 核心结构：`Evidence Pack`
- 默认自动化等级：`Level 1: recommend`
