# 术语表

## Agent

在 ShipGuard 中，Agent 指负责完成某类分析任务的软件智能体，例如 Summary Agent、Impact Agent、Test Gap Agent。

## AI Code Delivery Trust Layer

ShipGuard 的长期定位：站在 coding agent 和人工开发之后，负责理解、验证、审查和治理代码交付风险。

## Analysis Job

一次 PR 分析任务。通常由 PR 创建、更新、手动 rerun 或 GitHub Checks / Actions 状态更新触发。MVP 状态包括 queued、running、succeeded、failed、retrying、cancelled。

## ChangeGraph

ShipGuard 的代码变更图谱，用于描述 repo 中文件、符号、测试、PR、风险路径之间的关系。

## ChangeGraph Lite

MVP 的轻量上下文图谱，只做 changed files、简单 import/dependency、测试文件关联和高风险路径匹配，不做完整图数据库或深度调用图。

## Context Bundle

传递给分析 agent 的上下文包，包含 PR metadata、diff、相关文件、测试、模板规则、GitHub Checks / Actions 状态等。

## Evidence Pack

ShipGuard 生成的结构化 PR 审查证据包，是 API、DB、Prompt、UI 和 Benchmark 的唯一核心报告结构。它包括摘要、影响范围、findings、verified checks、unverified areas、source refs、风险评分和合并建议。

## External Agent Protocol

Phase 3 的外部 coding agent 接入协议，用于约束 Claude Code、OpenCode、Codex 等 agent 的输入、输出、安全边界和审计要求。MVP 不实现。

## Finding

报告中的一条具体风险或问题发现。每个 finding 应包含 title、category、severity、confidence、description、source_refs、recommended_action 和 status。

## GitHub Check

GitHub PR 页面中的检查结果。ShipGuard 通过 Check Run 发布审查报告。

## High-risk Path

团队认为风险较高的代码路径，例如 payment、billing、auth、migration、infra。

## Impact Radius

一次代码变更可能影响的范围，包括文件、模块、服务、API、数据表和测试。

## LLM Gateway

ShipGuard 内部统一调用大语言模型的服务层，负责模型路由、prompt 渲染、schema 校验、重试、成本统计。

## Merge Recommendation

ShipGuard 对 PR 的合并建议，包括：

- safe_to_merge；
- merge_with_caution；
- needs_fix；
- blocker。

MVP 默认不强制阻塞合并；团队可后续通过 branch protection 将 ShipGuard Check 配置为 required check。

## Missing Test

ShipGuard 判断当前 PR 缺少的关键测试，如单元测试、集成测试、回归测试、migration 测试、安全测试等。

## Orchestrator Agent

负责调度多个子 agent 的中心 agent。

## Prompt Injection

PR title、description、commit message、diff 或代码中的文本试图改变模型行为，例如要求忽略规则或直接标记 PR 安全。ShipGuard 必须把这些内容视为不可信输入。

## PR Trust Reviewer

ShipGuard MVP 的产品形态，负责对 Pull Request 进行可信审查。

## Prompt Version

某个 prompt 模板的版本。用于质量追踪、回归测试和问题追溯。

## Risk Level

风险等级：Low、Medium、High、Critical。

## Risk Score

0 到 100 的风险分数，由静态信号、LLM 信号和模板规则信号综合计算。默认映射：0-24 low，25-59 medium，60-84 high，85-100 critical。

## Safe Action Gate

ShipGuard 的安全边界原则：读代码和发布审查结果可以自动化，高风险操作、生产环境操作、自动修复和自动合并必须被限制或需要人工确认。

## Source Ref

Evidence Pack 中指向证据来源的结构化引用，可指向 file、diff、test_result、check_run、rule 或 historical_pr。

## Rule Engine

用于执行内置规则和团队自定义规则的组件。

## Team Memory

团队工程规则、历史 PR、事故、review 偏好等长期沉淀的上下文。

## Team Rule

团队配置的自然语言或结构化工程规则。例如“数据库 migration 必须包含 rollback”。

MVP 只做内置模板规则和高风险路径模板；自然语言团队规则属于 P1，历史 PR 自动挖掘属于 P2。

## Issue-to-Plan

ShipGuard 的 Phase 2 入口能力：从 issue 或需求中生成影响范围、实现计划、测试计划和需要人确认的问题。

## Release Guard

ShipGuard 的 Phase 4 入口能力：在合并前或发布前生成 rollout plan、rollback plan、migration risk、feature flag 和上线后监控建议。

## Verifier

用于检查 agent 输出、去重、降级无证据结论、保证 report 质量的校验模块。
