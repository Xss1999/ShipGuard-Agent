# ChangeGraph 设计

## 1. 定义

ChangeGraph 是 ShipGuard 对工程系统的上下文理解层。

P0 只做 ChangeGraph Lite。完整 ChangeGraph 放在 P2.5 / P3 以后。

## 2. ChangeGraph Lite — P0

目标：支持 PR 风险判断，而不是构建完整工程图谱。

### 输入

- changed files；
- diff；
- file path；
- import / dependency；
- test files；
- CODEOWNERS；
- built-in high-risk path templates；
- optional historical risk tags。

### 输出

```json
{
  "changed_modules": ["billing-service"],
  "affected_paths": ["billing/core"],
  "risk_paths": ["payment", "refund"],
  "test_files_changed": ["tests/billing.test.ts"],
  "owners": ["team-billing"],
  "dependency_hints": []
}
```

### P0 不做

- 不上完整图数据库；
- 不做跨服务运行时调用图；
- 不做深度静态分析；
- 不做历史事故关联；
- 不做组织级 delivery graph。

## 3. 完整 ChangeGraph — P2.5/P3

完整 ChangeGraph 包含：

- service graph；
- module graph；
- API graph；
- database schema graph；
- test coverage graph；
- owner graph；
- historical PR graph；
- incident graph；
- release graph；
- feature flag graph。

## 4. Delivery Graph — P6

P6 中 ChangeGraph 升级为 Delivery Graph，连接：

```text
Issue
Design Doc
PR
Code
Test
CI
Release
Feature Flag
Metric
Incident
Owner
Policy
Agent Action
```

## 5. 风险路径识别

P0 内置高风险路径模板：

```text
auth
authorization
payment
billing
refund
migration
security
secrets
permissions
public_api
serialization
background_jobs
retry_logic
```

团队可在 P1 通过 Rules Editor 添加。

## 6. 测试文件关联

P0 简单策略：

- 同目录测试；
- 命名约定；
- framework convention；
- import relation；
- changed production file 与 changed test file 比对。

## 7. Owner 识别

P0：

- CODEOWNERS；
- repo 配置；
- 可选 manual mapping。

P2+：

- review history；
- commit history；
- Team Memory。

## 8. 技术选择

P0 不需要图数据库。

P0 可用：

- PostgreSQL JSONB；
- 简单 adjacency table；
- in-memory graph extraction。

P3/P6 可考虑：

- Neo4j；
- PostgreSQL recursive queries；
- graph embedding；
- specialized code graph index。

## 9. 验收标准

P0 ChangeGraph Lite 应能识别：

- changed files；
- 是否修改测试；
- 是否涉及 migration；
- 是否命中高风险路径；
- 是否有 owner；
- 是否可能影响相关模块。
