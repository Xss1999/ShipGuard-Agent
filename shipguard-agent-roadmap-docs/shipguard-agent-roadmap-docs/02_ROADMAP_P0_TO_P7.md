# P0 到 P7 完整产品路线图

## 路线图原则

ShipGuard 的路线不能反过来。

错误路线：

```text
先做 coding agent → 自动修复 → 自动合并 → 最后补安全和审查
```

正确路线：

```text
可信审查 → 团队规则 → 协作入口 → agent 编排 → 自动修复 → 上线治理 → 受控自治
```

## 总览

| 阶段 | 名称 | 核心目标 | 产品形态 |
|---|---|---|---|
| P0 | MVP | 验证 PR Trust Reviewer 是否有价值 | GitHub PR 审查助手 |
| P1 | Private Alpha | 团队级使用和配置 | PR Trust Platform |
| P2 | Beta | 从需求前置规划到协作集成 | Issue-to-Plan 平台 |
| P3 | Agent Orchestration | 调度外部 coding agent 并验证 | Agent 编排与验证平台 |
| P4 | Release Guard | 上线前后风险治理 | Release Trust 平台 |
| P5 | Autonomous Maintenance | 低风险自动修复和持续维护 | 自动维护平台 |
| P6 | AI Software Delivery OS | 企业级软件交付操作系统 | AI 软件交付中枢 |
| P7 | Engineering Autopilot | 远期工程组织自治 | 工程组织 Autopilot |

## P0 — MVP：GitHub PR Trust Reviewer

### 目标

验证 ShipGuard 能否帮助 senior engineer 更快、更放心地判断 PR 是否值得合并。

### 功能

- GitHub App
- PR webhook
- PR diff/context 获取
- GitHub Checks / Actions / commit status 读取
- analysis job
- 基础 LLM + 规则审查
- ChangeGraph Lite
- Evidence Pack v1
- GitHub Check 发布
- 最小 Report Detail
- prompt injection 防护
- 基础日志 / 错误追踪 / 审计

### 不做

- GitLab / Jira / Linear / Slack
- 外部 coding agent
- 自动修复 / 自动合并
- Release Guard
- 完整 Dashboard
- Team Management
- Rules Editor
- 完整 ChangeGraph

### 成功指标

- Evidence Pack 被打开率 > 40%
- reviewer 认为报告有帮助比例 > 60%
- 高价值 finding 采纳率 > 25%
- PR review 时间主观下降 > 20%

## P1 — Private Alpha：团队级 PR Trust Platform

### 目标

让 3-5 个真实团队连续使用 4 周以上，并验证团队级配置和反馈循环。

### 功能

- 完整 Dashboard v1
- Team Management
- Rules Editor v1
- Team Memory v1
- Feedback Loop
- Analytics v1
- 报告搜索和历史 PR 报告
- team-level audit log

### 成功指标

- 每个团队配置至少 3 条规则
- 报告反馈率 > 20%
- high-value finding 采纳率 > 35%
- 至少 3 个团队持续使用 4 周以上

## P2 — Beta：Issue-to-Plan + 协作集成

### 目标

把 ShipGuard 从 PR 之后前移到开发之前。

### 功能

- Issue-to-Plan
- Jira 集成
- Linear 集成
- Slack 通知
- Team Memory v2
- Benchmark v2
- 客户价值报表 v1

### 成功指标

- Issue-to-Plan 计划被采纳率 > 30%
- Jira / Linear issue 与 PR 关联率 > 50%
- Slack 通知点击率 > 25%
- Beta 团队愿意进入付费试点

## P3 — Agent Orchestration：外部 Coding Agent 编排

### 目标

ShipGuard 从 reviewer 升级为 orchestrator，但核心职责仍然是验证、审计和把关。

### 功能

- External Agent Protocol
- 外部 coding agent 接入
- Agent Sandbox
- Multi-Agent Verification
- Human Approval Gate
- Auto Patch Suggestion
- Draft PR generation

### 成功指标

- agent-generated patch 被采纳率 > 25%
- agent patch 测试通过率 > 60%
- ShipGuard 能拦截有风险 agent 输出
- 没有因 agent 自动操作造成严重事故

## P4 — Release Guard：上线前后可信治理

### 目标

从“能否 merge”扩展到“能否安全上线”。

### 功能

- Release Risk Report
- Rollout Plan
- Rollback Plan
- Migration Risk
- Feature Flag Integration
- Observability Integration
- Release Check

### 成功指标

- release risk report 被 release manager 使用
- 高风险 release 被提前识别
- rollback plan 覆盖率提升
- 上线事故率下降
- MTTR 下降

## P5 — Autonomous Maintenance：自动维护与自动修复

### 目标

让 ShipGuard 自动发现低风险维护任务，生成修复 PR，并通过 Evidence Pack 验证。

### 功能

- Auto Fix v1
- Auto Test Generation
- Bug-to-Fix Agent
- Dependency Maintenance
- Refactor Planner
- Technical Debt Radar

### 成功指标

- 自动生成 PR 被合并率 > 30%
- 低风险 auto-fix 成功率 > 60%
- auto-generated test 被保留率 > 50%
- 线上 bug 到修复 PR 时间下降

## P6 — AI Software Delivery OS：企业级交付平台

### 目标

成为企业级 AI 软件交付操作系统。

### 功能

- Unified Delivery Graph
- Autonomous Delivery Workflow
- Policy-as-Code
- Enterprise Governance
- Organization-wide Engineering Intelligence
- Controlled Autonomy

### 成功指标

- 多团队、多 repo 企业采用
- AI 生成代码风险可量化
- release failure rate 下降
- review 时间下降
- 企业治理策略自动执行

## P7 — Engineering Autopilot：远期愿景

### 目标

从执行和治理升级为主动工程组织优化。

### 功能

- 主动发现工程风险和机会
- 自动生成季度工程计划
- 跨团队工程协调
- AI 工程治理中枢
- 组织级风险地图

## 功能阶段矩阵

| 功能 | 阶段 |
|---|---|
| GitHub PR Trust Reviewer | P0 |
| Evidence Pack v1 | P0 |
| GitHub Check | P0 |
| ChangeGraph Lite | P0 |
| Prompt injection 防护 | P0 |
| 最小 Report Detail | P0 |
| 完整 Dashboard | P1 |
| Team Management | P1 |
| Rules Editor | P1 |
| Team Memory v1 | P1 |
| Analytics | P1 / P1.5 |
| Jira | P2 |
| Linear | P2 |
| Slack | P2 |
| Issue-to-Plan | P2 |
| 完整 ChangeGraph | P2.5 / P3 |
| External Agent Protocol | P3 |
| 外部 coding agent | P3 |
| 多 agent 仲裁 | P3 |
| 自动生成 patch | P3 |
| Release Guard | P4 |
| Rollout / Rollback Plan | P4 |
| Feature Flag 集成 | P4 |
| Observability 集成 | P4 |
| Auto Fix | P5 |
| Auto Test Generation | P5 |
| Bug-to-Fix Agent | P5 |
| Dependency Maintenance | P5 |
| Policy-as-Code | P6 |
| Controlled Auto-Merge | P6 |
| Engineering Autopilot | P7 |

## 推荐时间节奏

| 阶段 | 早期团队时间建议 |
|---|---|
| P0 | 8-10 周 |
| P1 | 8-12 周 |
| P2 | 12-16 周 |
| P3 | 16-24 周 |
| P4 | 16-24 周 |
| P5 | 24+ 周 |
| P6 | 12-24 个月 |
| P7 | 24+ 个月 |
