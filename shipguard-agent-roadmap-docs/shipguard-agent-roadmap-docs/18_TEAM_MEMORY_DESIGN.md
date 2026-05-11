# Team Memory 设计

## 1. 定义

Team Memory 是 ShipGuard 的团队级工程记忆层。

它记录团队的显性和隐性工程知识，让 ShipGuard 越用越懂团队，而不是每次 PR 都从零开始。

## 2. Team Memory 内容

包括：

- 团队规则；
- 历史 PR；
- review 偏好；
- 高风险路径；
- 历史事故；
- owner；
- 测试习惯；
- 发布习惯；
- 被采纳 finding；
- false positive 反馈。

## 3. 阶段规划

### P0

不做完整 Team Memory。

只做：

- 内置规则模板；
- 高风险路径模板；
- 可选 owner / historical risk 标记。

### P1

Team Memory v1：显式配置。

- team rules；
- high-risk paths；
- owner mapping；
- module notes；
- review preferences。

### P2

Team Memory v2：半自动沉淀。

- accepted finding → rule candidate；
- review feedback → preference；
- history PR → risk path suggestion；
- CODEOWNERS / review history → owner inference。

所有自动生成的 memory 必须人工确认。

### P6

组织级 Delivery Memory。

- 跨团队规则；
- incident history；
- release patterns；
- engineering quality trend；
- agent reliability memory。

## 4. Memory 数据结构

```text
memory_id
organization_id
repo_id optional
scope
memory_type
content
source
confidence
status
version
created_by
created_at
updated_at
```

memory_type：

```text
rule
risk_path
owner_mapping
review_preference
incident_pattern
test_preference
release_preference
agent_reliability
```

status：

```text
candidate
active
disabled
archived
```

## 5. 检索与应用

在分析 PR 时：

1. 根据 repo、path、module 检索相关 memory；
2. 将 active memory 注入 rule engine；
3. 将 relevant memory 提供给 LLM，但标记为 policy context；
4. Evidence Pack 中记录命中的 rule / memory source_ref。

## 6. 版本化

团队规则和 memory 必须版本化。

原因：

- 避免规则变更不可追溯；
- 支持审计；
- 支持回滚；
- 支持评测对比。

## 7. 风险

- 旧规则可能失效；
- 自动挖掘可能误导；
- false positive 会污染 memory；
- 敏感信息不应写入 memory；
- memory 不应覆盖用户最新显式指令和安全策略。

## 8. 验收标准

P1：

- 能创建、编辑、启用团队规则；
- Evidence Pack 能引用规则来源；
- finding feedback 能被记录。

P2：

- 能生成 rule candidate；
- 人工确认后生效；
- 能降低重复误报或重复漏报。
