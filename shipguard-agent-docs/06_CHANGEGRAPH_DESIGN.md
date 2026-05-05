# ChangeGraph 代码变更图谱设计

## 1. 目标

ChangeGraph 是 ShipGuard 的核心上下文能力。MVP 阶段实现 **ChangeGraph Lite**：它不是完整代码知识图谱，而是面向 PR 风险分析的轻量级工程变更图谱。

核心目标：

- 理解代码变更影响范围；
- 找到相关文件、测试、服务和历史 PR；
- 标记高风险路径；
- 为 LLM 提供精准上下文；
- 为风险评分提供结构化信号。

## 2. 设计原则

1. **从轻量级开始**：MVP 不追求完美调用图，先做 changed files、简单 import/dependency、测试映射和高风险路径匹配。
2. **增量更新**：PR 更新时只更新相关文件。
3. **语言无关优先**：先用通用 heuristics，再逐步增加语言 AST。
4. **面向风险分析**：只存对 review 和风险判断有用的关系。
5. **可解释**：每条影响范围结论都要能追踪到图谱边或规则。

## 3. 图谱节点

### 3.1 Repository

```json
{
  "type": "Repository",
  "id": "repo_123",
  "owner": "acme",
  "name": "billing-service",
  "default_branch": "main",
  "language": "typescript"
}
```

### 3.2 File

```json
{
  "type": "File",
  "path": "src/billing/invoice.ts",
  "language": "typescript",
  "file_type": "source",
  "risk_tag": "billing_core"
}
```

### 3.3 Symbol

```json
{
  "type": "Symbol",
  "name": "generateInvoice",
  "kind": "function",
  "file_path": "src/billing/invoice.ts"
}
```

### 3.4 Test

```json
{
  "type": "Test",
  "path": "src/billing/invoice.test.ts",
  "test_type": "unit",
  "covers": ["generateInvoice"]
}
```

### 3.5 API Endpoint

```json
{
  "type": "APIEndpoint",
  "method": "POST",
  "path": "/api/invoices",
  "handler": "createInvoice"
}
```

### 3.6 Database Entity

```json
{
  "type": "DatabaseEntity",
  "entity_type": "table",
  "name": "invoices"
}
```

### 3.7 Pull Request

```json
{
  "type": "PullRequest",
  "number": 142,
  "title": "Add monthly billing cycle",
  "merged_at": "2026-05-01T10:00:00Z"
}
```

### 3.8 Incident / Risk Event

后续可接入事故复盘或线上告警：

```json
{
  "type": "Incident",
  "id": "inc_2026_04_12",
  "title": "Duplicate invoice generation",
  "severity": "sev2"
}
```

## 4. 图谱边

| 边 | 含义 |
|---|---|
| `CONTAINS` | repo 包含文件、文件包含 symbol |
| `IMPORTS` | 文件 import 另一个文件或模块 |
| `CALLS` | symbol 调用 symbol，MVP 不做，后续可选 |
| `TESTS` | 测试文件覆盖源文件或 symbol |
| `HANDLES` | handler 处理 API endpoint |
| `READS_TABLE` | 代码读取数据库表 |
| `WRITES_TABLE` | 代码写入数据库表 |
| `CHANGED_BY` | 文件被 PR 修改过 |
| `RELATED_TO` | PR 与模块或风险关联 |
| `CAUSED` | PR 与 incident 关联，后续支持 |

## 5. MVP 图谱范围

MVP 的 ChangeGraph Lite 只做以下关系：

- Repository -> File；
- File -> imports File / dependency；
- Test File -> source File；
- PR -> changed File；
- File -> risk tag；
- 可选 File -> owner / historical risk marker。

MVP 不做：

- 完整图数据库；
- 深度调用图；
- 跨服务拓扑；
- 自动事故图谱；
- 语义向量检索。

## 6. 索引策略

### 6.1 文件分类

文件类型枚举：

- `source`；
- `test`；
- `config`；
- `migration`；
- `documentation`；
- `dependency_manifest`；
- `infra`；
- `unknown`。

识别规则示例：

```yaml
test:
  - "*.test.*"
  - "*.spec.*"
  - "__tests__/**"
migration:
  - "migrations/**"
  - "db/migrate/**"
config:
  - "*.yaml"
  - "*.yml"
  - "*.json"
  - "*.toml"
```

### 6.2 语言支持优先级

MVP 推荐：

- TypeScript / JavaScript；
- Python 可作为 P1。

Beta：

- Go；
- Java；
- Ruby。

Enterprise：

- C#；
- Kotlin；
- Rust；
- C++。

### 6.3 Symbol 提取

TypeScript 示例：

- function declarations；
- class declarations；
- exported const functions；
- interface/type；
- route handlers。

Python 示例：

- functions；
- classes；
- methods；
- FastAPI / Flask routes。

## 7. 测试映射

### 7.1 直接命名映射

```text
src/billing/invoice.ts
src/billing/invoice.test.ts
```

### 7.2 目录映射

```text
src/billing/invoice.ts
__tests__/billing/invoice.test.ts
```

### 7.3 import 映射

如果测试文件 import 源文件，则建立 `TESTS` 边。

### 7.4 LLM 辅助映射

当规则无法匹配时，可以让 LLM 判断测试是否覆盖特定行为，但必须标记为低置信度。

## 8. 高风险路径识别

默认高风险路径规则：

```yaml
risk_paths:
  payment:
    patterns:
      - "**/payment/**"
      - "**/billing/**"
      - "**/invoice/**"
    severity: high
  auth:
    patterns:
      - "**/auth/**"
      - "**/permissions/**"
    severity: high
  migration:
    patterns:
      - "**/migrations/**"
      - "**/schema/**"
    severity: medium
  infra:
    patterns:
      - "infra/**"
      - "terraform/**"
      - "k8s/**"
    severity: medium
```

团队可以自定义覆盖。

## 9. 影响范围计算

### 9.1 输入

- changed files；
- changed symbols；
- 简单 import / dependency graph；
- test mapping；
- risk tags；
- historical PR；
- team rules。

### 9.2 输出

```json
{
  "directly_changed": [],
  "directly_impacted": [],
  "potentially_impacted": [],
  "related_tests": [],
  "missing_test_areas": [],
  "risk_paths": []
}
```

### 9.3 影响深度

MVP 默认使用 1 到 2 跳：

- 0 跳：直接修改文件；
- 1 跳：直接 import / 被 import 文件；
- 2 跳：二级依赖，仅用于提示，不作为强结论。

## 10. 风险信号

ChangeGraph 产生的风险信号包括：

| 信号 | 说明 | 示例 |
|---|---|---|
| high_risk_path_changed | 修改了高风险路径 | billing、auth |
| no_related_test_changed | 改了源文件但没有测试变更 | source changed only |
| migration_without_rollback | migration 无 rollback | db migrate |
| dependency_manifest_changed | 依赖文件修改 | package.json |
| config_changed | 配置变更 | feature flag config |
| many_modules_changed | 跨模块大 PR | 10+ dirs |
| historical_incident_path | 历史事故相关路径 | invoice bug |

## 11. 数据存储方案

### 11.1 MVP 方案

MVP 使用 PostgreSQL 存储：

- files；
- file_edges；
- pr_file_changes；
- risk_tags。

优点：

- 简单；
- 成本低；
- 便于部署；
- 可以满足 MVP。

### 11.2 Beta 方案

加入图数据库或向量数据库：

- Neo4j：更强图查询；
- pgvector：语义搜索；
- Qdrant：独立向量检索。

## 12. 增量更新

触发条件：

- repo 首次安装；
- PR 创建；
- PR 更新；
- main branch push；
- 手动重建索引。

更新方式：

1. 获取 changed files；
2. 重新解析 changed files；
3. 删除旧 symbol 与 edge；
4. 写入新 symbol 与 edge；
5. 更新索引版本。

## 13. 图谱质量指标

- 文件分类准确率；
- 测试映射准确率；
- 影响范围人工认可率；
- 高风险路径召回率；
- 索引更新时间；
- 索引失败率。

## 14. 实现记录 (Sprint 5)

Sprint 5 实现了 ChangeGraph Lite v1：

- **File classification**: 基于 path/status/extension，10 种类别（source/test/docs/config/migration/dependency/ci/deploy/asset/unknown）。
- **Dependency scan**: 只基于 GitHub patch/diff，不 clone repo；支持 TS/JS import/require/dynamic import()、Python import/from、YAML workflow uses:。
- **Test matching**: 支持 *.test.*、*.spec.*、`__tests__`、test/、tests/，按 basename / 同目录生成 candidate mappings。
- **High-risk path matcher**: 4 条内置规则（migrations/db、auth/security、ci/deploy、dependency/config），固定在代码中。
- **Recommendation guardrail**: 高风险路径变更 + 无测试变更 + 无 CI success → blocker 降级为 merge_with_caution；从不自动升级。
- **存储**: `pull_request_change_graphs` 表，JSON 列存储所有信号。
- **UI**: Report Detail 新增 ChangeGraph Lite 区域；GitHub Check 新增简洁 ChangeGraph 信号。

## 15. 后续扩展

- 函数级调用图；
- API schema 变更检测；
- DB schema lineage；
- 线上 incident 关联；
- observability signal 关联；
- owner mapping；
- 架构漂移检测。
