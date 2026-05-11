# Rules Engine 与 Rules Editor

## 1. 目标

Rules Engine 为 ShipGuard 提供可解释、可审计、团队可配置的非 LLM 风险判断能力。

Rules Editor 是 P1 功能，用于管理团队规则。

## 2. 阶段规划

### P0

只做：

- 内置规则模板；
- 高风险路径模板；
- 简单开关。

不做自然语言规则 CRUD。

### P1

支持 Rules Editor v1：

- 创建规则；
- 编辑规则；
- 启用 / 禁用；
- 版本；
- scope；
- 测试；
- 命中解释。

### P2

支持规则候选自动发现。

## 3. Rule Schema

```json
{
  "rule_id": "rule_123",
  "name": "Migration must include rollback",
  "description": "Database migrations must include rollback logic.",
  "scope": {
    "repo_ids": ["repo_123"],
    "path_patterns": ["migrations/**"]
  },
  "severity": "high",
  "enabled": true,
  "version": 3,
  "created_by": "user_123"
}
```

## 4. Rule Types

```text
path_based
file_pattern
migration
test_requirement
owner_requirement
security_sensitive
compatibility
custom_natural_language
```

P0 支持前几类模板。
P1 支持 custom_natural_language。

## 5. Rule Evaluation Output

```json
{
  "rule_id": "rule_123",
  "matched": true,
  "finding": {
    "category": "migration",
    "severity": "high",
    "title": "Migration missing rollback"
  },
  "source_refs": []
}
```

## 6. 内置规则示例

### Migration rollback

条件：

- changed file path matches `migrations/**`；
- 未检测到 down migration / rollback block。

输出：

- category: migration；
- severity: high。

### High-risk path

条件：

- changed file path contains `payment`, `auth`, `billing`, `permissions`。

输出：

- severity 至少 medium；
- 需要更多测试或 reviewer 注意。

### Test gap

条件：

- production files changed；
- no related test files changed；
- no passing CI test signal。

输出：

- category: test_gap。

## 7. Rules Editor UX

页面：

- rules list；
- rule detail；
- rule test；
- version history；
- match history；
- false positive feedback。

## 8. 安全限制

自然语言规则不能直接作为系统指令执行。

规则内容必须：

- 作为 policy context；
- 经过 prompt isolation；
- 有 scope；
- 有版本；
- 可禁用；
- 可审计。

## 9. 成功指标

- 团队至少创建 3 条规则；
- 规则 finding 被采纳率高于普通 finding；
- false positive rate 可控；
- 规则命中解释可被用户理解。
