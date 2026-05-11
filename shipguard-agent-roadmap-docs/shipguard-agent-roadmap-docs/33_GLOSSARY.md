# 术语表

## AI Code Delivery Trust Layer

AI coding 时代的软件交付可信层。它不负责单纯生成代码，而是负责验证、审计、治理和辅助合并 / 上线决策。

## Evidence Pack

ShipGuard 的核心结构化报告，包含风险、证据、finding、已验证项、未验证项、推荐动作和分析元数据。

## PR Trust Reviewer

P0 产品形态。监听 GitHub PR，生成 Evidence Pack，并通过 GitHub Check 呈现。

## ChangeGraph

工程上下文图谱。P0 为 ChangeGraph Lite，长期升级为 Delivery Graph。

## ChangeGraph Lite

P0 轻量影响分析，只包含 changed files、简单 dependency、测试关联、高风险路径和 owner hint。

## Team Memory

团队工程记忆，包括规则、历史 PR、review 偏好、高风险路径、owner、事故和发布习惯。

## Safe Action Gate

安全动作门禁。定义哪些动作可以自动执行，哪些必须人工审批。

## Agent Orchestrator

P3 能力。ShipGuard 调度外部 coding agent，并负责验证和审计。

## External Agent Protocol

外部 agent 的标准输入输出协议，用于安全调用 Claude Code、OpenCode、Codex、内部 agent 等。

## Issue-to-Plan

P2 能力。从 Jira、Linear、GitHub Issue 或需求描述生成工程实现计划、风险分析和测试计划。

## Release Guard

P4 能力。为 release 生成风险报告、rollout plan、rollback plan、migration risk 和监控建议。

## Finding

Evidence Pack 中的最小风险单元，包含 category、severity、confidence、source_refs 和 recommended_action。

## verified_checks

已经由外部系统验证的检查结果，例如 GitHub Actions、unit tests、lint。

## unverified_areas

未能验证或缺少验证的部分，例如缺少 refund regression test。

## source_refs

证据引用，指向文件、diff、测试结果、check run、规则或历史 PR。

## merge_recommendation

合并建议，枚举：

- safe_to_merge
- merge_with_caution
- needs_fix
- blocker

## risk_level

风险等级，枚举：

- low
- medium
- high
- critical

## risk_score

0-100 的风险分值，用于 UI、Analytics 和 Benchmark，不代表绝对安全概率。

## Prompt Injection

PR 内容、代码注释、commit message 等不可信输入试图影响模型行为的攻击方式。

## Controlled Autonomy

受控自治。系统可以自动执行低风险动作，但必须满足策略、审计和人工审批要求。

## Policy-as-Code

企业将工程治理策略写成可执行规则，例如 high-risk PR 必须 security approval。

## Delivery Graph

P6 的完整组织级工程图谱，连接 issue、代码、测试、CI、release、incident、owner、policy 和 agent action。
