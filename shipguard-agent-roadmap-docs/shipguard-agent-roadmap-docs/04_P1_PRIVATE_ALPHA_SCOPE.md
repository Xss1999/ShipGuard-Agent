# P1 Private Alpha：团队级 PR Trust Platform

## 1. 阶段目标

P1 的目标是把 P0 的单点 PR 审查能力产品化成团队可持续使用的平台。

重点不是扩大入口，而是：

- 团队能管理多个 repo；
- 团队能配置规则；
- 团队能查看历史报告；
- 团队能反馈报告质量；
- ShipGuard 能开始沉淀 Team Memory。

## 2. 核心能力

### 2.1 Dashboard v1

P0 的 Report Detail 升级为 Dashboard。

页面包括：

- organization overview；
- repo 列表；
- PR 报告列表；
- risk distribution；
- high-risk PR；
- blocker PR；
- finding 类型过滤；
- 报告搜索；
- reviewer feedback 入口。

P1 Dashboard 仍然不做复杂自定义报表。

### 2.2 Team Management

支持基础组织管理：

- organization；
- team；
- member；
- role；
- repo installation；
- repo access；
- audit log。

角色建议：

| 角色 | 权限 |
|---|---|
| Owner | 管理组织、账单、所有配置 |
| Admin | 管理 repo、成员、规则 |
| Maintainer | 查看报告、管理 repo 规则 |
| Reviewer | 查看报告、提交反馈 |
| Viewer | 只读报告 |

### 2.3 Rules Editor v1

P1 支持自然语言团队规则 CRUD。

功能：

- 创建规则；
- 编辑规则；
- 启用 / 禁用规则；
- 规则作用范围；
- 规则版本；
- 规则测试；
- 命中解释；
- false positive 标记。

规则字段：

```text
rule_id
name
description
scope
severity
enabled
version
created_by
updated_by
created_at
updated_at
```

规则示例：

```text
支付相关改动必须包含幂等测试。
数据库 migration 必须包含 rollback。
公开 API 变更必须检查 backward compatibility。
auth 相关改动默认 high risk。
```

### 2.4 Team Memory v1

P1 先做显式输入和结构化配置。

包括：

- high-risk paths；
- owner mapping；
- module notes；
- critical test suites；
- release preferences；
- review preferences；
- manually configured rules。

### 2.5 Feedback Loop

在 Evidence Pack 和 finding 层面收集反馈。

反馈类型：

```text
useful
not_useful
false_positive
missed_issue
accepted_recommendation
dismissed_recommendation
needs_more_context
```

反馈用途：

- 调整 prompt；
- 优化规则；
- 生成客户价值指标；
- 训练内部评测集；
- 支持 Team Memory。

### 2.6 Analytics v1

基础指标：

- PR 风险分布；
- finding 类型分布；
- high-risk path 命中；
- blocker PR 趋势；
- report open rate；
- finding feedback rate；
- accepted recommendation rate。

## 3. P1 不做

- 不做 Jira / Linear 深集成。
- 不做 Issue-to-Plan 完整工作流。
- 不做外部 coding agent 调度。
- 不做自动修复。
- 不做 Release Guard。
- 不做自动合并。

## 4. P1 验收标准

- 一个 organization 可安装多个 repo。
- 用户可查看所有 repo 的历史报告。
- 用户可创建并启用团队规则。
- Evidence Pack 能展示规则命中来源。
- reviewer 能对 finding 反馈。
- Dashboard 能展示基础风险和反馈指标。

## 5. P1 成功指标

| 指标 | 目标 |
|---|---|
| Alpha 团队连续使用 | 3-5 个团队，4 周以上 |
| 团队规则配置 | 每团队 >= 3 条 |
| 报告反馈率 | > 20% |
| high-value finding 采纳率 | > 35% |
| Dashboard weekly active teams | > 60% alpha 团队 |
