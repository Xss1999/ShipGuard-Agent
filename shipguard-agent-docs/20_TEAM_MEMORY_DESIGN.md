# Team Memory 设计

## 1. 目标

Team Memory 是 ShipGuard 的长期护城河：让 ShipGuard 越用越懂一个团队，而不是每次 PR 都从零开始。

MVP 只做内置规则模板和高风险路径模板；Team Memory 的完整能力从 P1/P2 开始逐步建设。

## 2. Team Memory 包含什么

| 记忆类型 | 示例 | 用途 | 阶段 |
|---|---|---|---|
| 模板规则 | migration 必须有 rollback | MVP 风险检查 | P0 |
| 高风险路径 | billing、payment、auth | 影响范围与风险评分 | P0 |
| 团队规则 | controller 不写业务逻辑 | 团队约定检查 | P1 |
| Review 偏好 | 支付改动必须补幂等测试 | 减少重复人工提醒 | P1 |
| 历史 PR | 某模块过去多次回滚 | 风险提示和上下文 | P2 |
| 历史事故 | invoice duplicate incident | 高风险路径增强 | P2 |
| Owner 信息 | billing owner 是平台组 | reviewer routing / onboarding | P2 |
| 测试习惯 | refund 场景必须有 regression | missing test 建议 | P1/P2 |
| 发布习惯 | migration 需要灰度和 rollback plan | Release Guard | Phase 4 |

## 3. 设计原则

- **证据优先**：任何记忆都必须能追溯来源；
- **可版本化**：规则和记忆需要记录版本、来源和生效时间；
- **可解释**：报告中必须说明为什么命中某条记忆；
- **可纠正**：用户可以 dismiss、标记误报或更新规则；
- **租户隔离**：Team Memory 永远只属于对应 organization；
- **默认保守**：弱证据记忆只能作为低置信度提示。

## 4. MVP 边界

P0 只实现：

- 内置规则模板；
- 高风险路径模板；
- 模板级 enable / disable；
- Evidence Pack 中展示命中来源；
- source_refs 指向 rule 或 file。

P0 不实现：

- 自然语言规则 CRUD；
- 从历史 PR 评论自动挖掘规则；
- 自动学习 review 偏好；
- owner routing；
- 事故系统接入。

## 5. P1：规则与反馈记忆

P1 建议实现：

- repo 级自然语言规则 CRUD；
- 规则版本号；
- 规则 scope；
- 规则命中反馈；
- finding 状态：open、acknowledged、fixed、dismissed、false_positive；
- 从用户反馈中统计 false positive 和 helpful rate。

规则记录建议：

```json
{
  "id": "rule_123",
  "organization_id": "org_123",
  "repository_id": "repo_123",
  "name": "Payment idempotency required",
  "text": "支付和账单相关改动必须包含幂等性测试。",
  "severity": "high",
  "scope": {
    "paths": ["**/payment/**", "**/billing/**"]
  },
  "version": 3,
  "source": "manual",
  "enabled": true
}
```

## 6. P2：历史 PR 与 Review 偏好

P2 建议实现：

- 从历史 PR 标题、diff、comments、review requested changes 中提取候选规则；
- 只生成候选，不自动启用；
- 需要 Admin 确认后成为团队规则；
- 用 historical_pr source_ref 说明来源；
- 统计模块级风险和历史问题频次。

候选规则示例：

```json
{
  "candidate_rule_id": "candidate_123",
  "text": "Refund 相关改动需要 regression test。",
  "evidence": [
    {
      "type": "historical_pr",
      "pull_number": 88,
      "comment_url": "https://github.com/acme/billing/pull/88#discussion..."
    }
  ],
  "confidence": 0.72,
  "status": "pending_admin_review"
}
```

## 7. 检索与应用

分析 PR 时，Team Memory 按顺序提供上下文：

1. repo 启用的模板规则；
2. repo/team 自定义规则；
3. path 匹配的高风险路径；
4. 与 changed files 相关的历史 PR；
5. 与模块相关的历史事故；
6. owner 和测试习惯。

Verifier 必须降低弱证据记忆的置信度，并将不确定内容放入 `uncertainty_notes`。

## 8. 数据治理

- 用户可以导出规则和反馈；
- 删除 repo 时清理对应 memory；
- 历史 PR 内容需要遵循数据保留策略；
- 不用客户私有代码训练通用模型，除非客户明确授权；
- 企业客户可关闭匿名产品分析。

## 9. 与 ChangeGraph 的关系

ChangeGraph 解决“这次改动影响哪里”；Team Memory 解决“这个团队过去如何看待这类改动”。

两者结合后，ShipGuard 可以输出更有团队语境的 Evidence Pack，例如：

> 该 PR 修改 refund 相关路径。过去 6 个 refund PR 中，团队 4 次要求补充 regression test；当前 PR 没有新增相关测试，因此建议补测后再合并。
