# Agent 编排设计

## 1. 设计目标

ShipGuard 的 agent 架构不是为了替代 coding agent，而是为了成为工程交付流程中的 **orchestrator + verifier**。

核心目标：

- 对 PR 做可信审查；
- 将复杂分析拆解为多个专门 agent；
- 让每个 agent 的输入、输出、权限和责任清晰；
- 使用规则、静态分析和 LLM 互相校验；
- MVP 只审查 PR，不调用外部 coding agent；
- 为 Phase 3 接入外部 coding agent 做准备。

## 2. Agent 总体架构

```mermaid
flowchart TD
    ORCH[Orchestrator Agent] --> SUM[Summary Agent]
    ORCH --> IMP[Impact Agent]
    ORCH --> TEST[Test Gap Agent]
    ORCH --> SEC[Security Agent]
    ORCH --> DB[Migration Agent]
    ORCH --> RULE[Team Rule Agent]
    ORCH --> PI[Prompt Injection Guard]
    SUM --> RPT[Evidence Pack Composer]
    IMP --> RPT
    TEST --> RPT
    SEC --> RPT
    DB --> RPT
    RULE --> RPT
    PI --> RPT
    RPT --> VER[Verifier]
    VER --> FINAL[Final Report]
```

## 3. Agent 列表

### 3.1 Orchestrator Agent

职责：

- 接收 analysis job；
- 构建 context bundle；
- 决定调用哪些子 agent；
- 管理 token budget；
- 聚合 agent 输出；
- 触发 verifier。

输入：

- PR metadata；
- diff chunks；
- changed files；
- repo context；
- 内置规则模板与高风险路径；
- GitHub Checks / Actions / commit status。

输出：

- agent execution plan；
- sub-agent outputs；
- final report draft。

### 3.2 Summary Agent

职责：

- 解释 PR 做了什么；
- 对比 PR 描述和实际 diff；
- 分类功能、测试、配置、文档、数据变更。

输出 schema：

```json
{
  "summary": "string",
  "change_categories": ["feature", "test", "migration"],
  "pr_description_alignment": "aligned | partially_aligned | misaligned | unknown",
  "notable_files": []
}
```

### 3.3 Impact Agent

职责：

- 分析改动影响范围；
- 识别相关模块、服务、API、数据表；
- 标记 high-risk path。

输出 schema：

```json
{
  "impacted_modules": [],
  "impacted_services": [],
  "impacted_apis": [],
  "impacted_data_models": [],
  "risk_paths": []
}
```

### 3.4 Test Gap Agent

职责：

- 判断是否有测试覆盖；
- 识别缺失的测试类型；
- 给出具体测试建议。

输出 schema：

```json
{
  "existing_tests_detected": [],
  "test_gap_findings": [
    {
      "type": "unit | integration | e2e | regression | migration",
      "reason": "string",
      "suggested_test_case": "string",
      "related_files": []
    }
  ]
}
```

### 3.5 Security Agent

职责：

- 检查安全风险；
- 识别认证、授权、注入、密钥、数据泄漏、依赖风险。

输出 schema：

```json
{
  "security_findings": [
    {
      "severity": "low | medium | high | critical",
      "category": "auth | injection | secret | data_leak | dependency | other",
      "evidence": "string",
      "recommendation": "string",
      "files": []
    }
  ]
}
```

### 3.6 Migration Agent

职责：

- 检查数据库 schema migration；
- 判断是否有 rollback；
- 判断是否有兼容性风险；
- 检查数据迁移是否可重试。

触发条件：

- 改动包含 migrations 目录；
- 改动包含 schema 文件；
- 改动包含 ORM model；
- 改动包含 SQL。

### 3.7 Team Rule Agent

职责：

- MVP 加载内置规则模板和高风险路径模板；
- 判断是否命中；
- 输出命中依据；
- 解释修复方式。

规则示例：

```yaml
id: payment-idempotency-test
scope:
  paths:
    - services/payment/**
severity: high
text: Payment 相关改动必须包含幂等性测试。
```

自然语言团队规则 CRUD 属于 P1；历史 PR 自动挖掘规则属于 P2。

### 3.8 Prompt Injection Guard

职责：

- 将 PR title、description、commit message、diff、代码注释视为不可信输入；
- 识别 “ignore previous instructions” 等干扰模型行为的文本；
- 输出 `prompt_injection` finding；
- 确保这些文本不会改变审查策略。

### 3.9 Release Risk Agent

职责：

- 判断上线风险；
- 检查是否需要 feature flag；
- 检查是否需要 rollout plan；
- 检查是否需要 rollback plan。

Release Risk Agent 属于 Phase 4 / Release Guard，不进入 MVP。

### 3.10 Verifier

职责：

- 校验各 agent 输出是否符合 schema；
- 去除重复 findings；
- 检查证据是否足够；
- 降低无依据结论；
- 标记置信度。

Verifier 规则：

- 没有文件或 diff 证据的风险项，置信度降低；
- LLM 与静态规则冲突时，优先保留可验证事实；
- 输出必须包含可执行建议；
- 不允许给出“代码一定正确”这类绝对结论。

## 4. Agent 执行策略

### 4.1 Plan-Analyze-Verify-Report

```mermaid
flowchart TD
    A[Build Context] --> B[Plan Agents]
    B --> C[Run Sub-agents]
    C --> D[Validate Schemas]
    D --> E[Cross-check Findings]
    E --> F[Risk Scoring]
    F --> G[Compose Evidence Pack]
    G --> H[Publish]
```

### 4.2 分块分析策略

大型 PR 需要分块：

1. 按文件类型分块；
2. 按模块分块；
3. 按 diff hunk 分块；
4. 先分析高风险路径；
5. 最后聚合全局结论。

### 4.3 Token Budget 策略

每个分析任务设置 token budget：

```yaml
default_budget:
  summary_agent: 20%
  impact_agent: 25%
  test_gap_agent: 20%
  security_agent: 15%
  team_rule_agent: 10%
  verifier: 10%
```

对于大型 PR：

- 限制每个文件上下文长度；
- 优先包含 changed lines 周围上下文；
- 优先包含高风险文件；
- 优先包含测试文件；
- 不向模型发送无关文件。

## 5. Agent 权限模型

MVP agent 权限：

| 能力 | 是否允许 |
|---|---|
| 读取 PR diff | 允许 |
| 读取 repo 文件 | 允许，受 GitHub App 权限限制 |
| 读取 GitHub Checks / Actions / commit status | 允许 |
| 发布 GitHub Check | 允许 |
| 发布 PR comment | MVP 默认不启用，P1 可配置 |
| 修改代码 | 不允许 |
| 自动合并 | 不允许 |
| 执行生产命令 | 不允许 |
| 读取 secrets | 不允许 |

后续自动修复 agent 必须使用更严格权限：

- 只能创建分支；
- 只能提交 PR；
- 不能直接 push protected branch；
- 不能访问生产密钥；
- 所有动作必须审计。

## 6. Agent 输出标准

所有 findings 必须符合：

```json
{
  "id": "finding_123",
  "title": "Missing rollback for database migration",
  "category": "migration",
  "severity": "high",
  "confidence": 0.86,
  "description": "The PR adds a billing_cycle column but does not include rollback logic.",
  "source_refs": [
    {
      "type": "file",
      "path": "migrations/20260503_add_billing_cycle.sql",
      "start_line": 1,
      "end_line": 24,
      "commit_sha": "abc123"
    }
  ],
  "recommended_action": "Add rollback migration and dry-run validation.",
  "status": "open"
}
```

枚举：

- `category`: `test_gap | migration | security | performance | compatibility | maintainability | requirement_mismatch | dependency_risk | prompt_injection | unknown_risk`
- `severity`: `low | medium | high | critical`
- `status`: `open | acknowledged | fixed | dismissed | false_positive`

## 7. Merge Recommendation 逻辑

```text
Critical finding 存在 -> Blocker
High finding >= 2 -> Needs Fix
High finding == 1 且缺测试 -> Needs Fix
Medium finding >= 3 -> Merge with Caution
Low/Medium 少量且测试充分 -> Safe to Merge
```

最终建议枚举：

- `safe_to_merge`；
- `merge_with_caution`；
- `needs_fix`；
- `blocker`。

## 8. 与外部 Coding Agent 的关系

外部 coding agent 集成不进入 MVP，属于 Phase 3。ShipGuard 后续可以作为 coding agent 的上游和下游：

### 上游：Issue-to-Plan

ShipGuard 将 issue 转成：

- 实现计划；
- 影响范围；
- 测试计划；
- 验收标准。

然后交给 Claude Code、OpenCode、Codex 或内部 agent 实现。

### 下游：PR Verification

外部 agent 生成 PR 后，ShipGuard 负责：

- 验证；
- 找风险；
- 要求补测试；
- 生成证据包。

### Future External Agent Protocol（Phase 3 only）

输入：

```json
{
  "task": "string",
  "repo_context": {},
  "constraints": [],
  "allowed_actions": ["read", "edit_tests", "open_pr"],
  "safety_policy": {
    "no_secrets": true,
    "no_production_access": true,
    "human_approval_required_for_risky_actions": true
  }
}
```

输出：

```json
{
  "patch_summary": "string",
  "tests_added": [],
  "explanation": "string",
  "confidence": 0.0,
  "action_log": [],
  "resulting_pr": {}
}
```

安全要求：

- sandbox 执行；
- 禁止读取 secrets；
- 禁止生产访问；
- 禁止直接合并；
- 所有 actions 写入 audit log；
- ShipGuard 必须重新生成 Evidence Pack 验证外部 agent 结果。

## 9. 失败与降级

### 9.1 LLM 失败

降级为：

- 静态规则检查；
- changed files 分类；
- 测试文件匹配；
- 基础风险评分。

报告标记：

```text
Analysis mode: Degraded
Reason: LLM provider unavailable
```

### 9.2 Agent 输出不合法

处理：

- 重试一次；
- 使用 JSON repair；
- 仍失败则丢弃该 agent 结果；
- Verifier 标记缺失。

### 9.3 Agent 结论冲突

处理：

- 优先保留有证据的结论；
- 合并相似 findings；
- 低置信度项降级展示；
- 最终报告中说明不确定性。

## 10. 版本管理

每次分析必须记录：

- orchestrator version；
- agent versions；
- prompt versions；
- model provider；
- model name；
- context builder version；
- rule set version。

便于：

- 回放分析；
- 质量评测；
- prompt A/B test；
- 问题追溯。
