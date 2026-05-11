# P2 Beta：Issue-to-Plan 与协作集成

## 1. 阶段目标

P2 将 ShipGuard 从 PR 发生之后前移到开发之前。

核心问题：

> 在写代码之前，这个需求会影响哪些模块、有哪些风险、需要什么测试、是否适合交给 coding agent？

## 2. Issue-to-Plan

### 2.1 输入

- GitHub Issue；
- Jira issue；
- Linear issue；
- 用户手动输入需求；
- PRD 链接或需求描述；
- 相关设计文档摘要。

### 2.2 输出

Issue-to-Plan 生成 Engineering Plan。

字段：

```text
plan_id
source_type
source_id
requirement_summary
clarifying_questions
likely_affected_modules
risk_paths
relevant_history
recommended_steps
test_plan
owner_suggestions
agent_suitability
uncertainty_notes
source_refs
```

### 2.3 典型输出

```text
需求：为企业客户增加月度开票。

可能影响：
- billing-service
- invoice-worker
- admin-dashboard
- refund-service 间接受影响

风险：
- refund 逻辑可能受开票周期影响
- migration 需要 rollback
- invoice-worker 需要幂等检查

建议测试：
- 企业客户月度开票单元测试
- refund regression test
- migration dry run
- retry idempotency test
```

## 3. Jira 集成

### 功能

- 读取 Jira issue；
- 生成 Engineering Plan；
- 回写 Jira comment；
- 关联 PR；
- 在 Jira 中显示风险状态；
- 将 blocker finding 回写为子任务。

### 边界

P2 不做完整项目管理，不替代 Jira。

## 4. Linear 集成

功能：

- 读取 Linear issue；
- 生成 Engineering Plan；
- 关联 PR；
- 回写摘要；
- 状态同步。

## 5. Slack 集成 v1

P2 Slack 先做通知，不做复杂 conversational agent。

通知场景：

- high-risk PR；
- blocker PR；
- report ready；
- review requested；
- rule violation；
- Issue-to-Plan ready。

示例：

```text
ShipGuard detected a high-risk PR in billing-service.
Finding: migration without rollback.
Recommendation: needs_fix.
```

## 6. Team Memory v2

P2 开始半自动沉淀团队知识：

- 从 accepted finding 生成规则候选；
- 从历史 PR 中识别高风险路径；
- 从 reviewer feedback 学习偏好；
- 从 CODEOWNERS 和 review history 推断 owner；
- 从重复缺陷中识别团队规则缺口。

所有自动沉淀的规则必须经过人确认。

## 7. Benchmark v2

新增评测类型：

- 低风险文档 PR；
- 大型 PR；
- migration 无 rollback；
- 缺测试 PR；
- security-sensitive PR；
- prompt injection；
- 误报控制；
- requirement mismatch；
- 团队规则误命中。

## 8. P2 不做

- 不做外部 coding agent 编排；
- 不自动生成 patch；
- 不自动修复；
- 不自动合并；
- 不做完整 Release Guard。

## 9. P2 成功指标

| 指标 | 目标 |
|---|---|
| Issue-to-Plan 计划被采纳率 | > 30% |
| Jira / Linear issue 与 PR 关联率 | > 50% |
| Slack 通知点击率 | > 25% |
| Team Memory 命中被认可比例 | > 50% |
| Beta 团队转付费意向 | 明确存在 |
