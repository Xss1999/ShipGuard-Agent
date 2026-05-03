# 测试与质量保障计划

## 1. 测试目标

ShipGuard 的质量不只体现在系统是否稳定，还体现在 AI 报告是否有用、准确、可执行。

测试目标：

- 保证核心系统稳定；
- 保证 GitHub 集成可靠；
- 保证多租户权限正确；
- 保证 LLM 输出符合 schema；
- 保证 Evidence Pack / Finding schema 一致；
- 保证 prompt injection 不影响审查规则；
- 降低误报和漏报；
- 持续评估 prompt 和模型版本；
- 建立真实 PR 回归集。

## 2. 测试分层

```mermaid
flowchart TD
    A[Unit Tests] --> B[Integration Tests]
    B --> C[End-to-End Tests]
    C --> D[LLM Evaluation]
    D --> E[Human Review]
    E --> F[Production Monitoring]
```

## 3. 单元测试

覆盖模块：

- webhook signature verification；
- GitHub payload parser；
- PR diff parser；
- file classifier；
- rule matcher；
- risk scoring；
- report generator；
- permission checker；
- secret redaction；
- JSON schema validator。

示例测试：

```text
Given a PR changed file src/billing/invoice.ts
When file classifier runs
Then file type should be source
And risk tag should include billing if configured
```

## 4. 集成测试

### 4.1 GitHub Integration

测试项：

- installation created；
- PR opened；
- PR synchronize；
- PR ready_for_review；
- Check Run create/update；
- GitHub Checks / Actions / commit status 读取；
- API rate limit handling；
- installation deleted。

### 4.2 Database Integration

测试项：

- organization isolation；
- report persistence；
- analysis job state transitions；
- old head_sha job cancellation；
- latest head_sha report publishing；
- duplicate webhook idempotency；
- check_run persistence；
- soft delete；
- audit logs。

### 4.3 Queue Integration

测试项：

- job enqueue；
- retry；
- dead letter；
- priority；
- concurrency limit。

## 5. 端到端测试

### E2E-001：首次安装并分析 PR

步骤：

1. 安装 GitHub App 到测试 repo；
2. 创建 PR；
3. 等待 webhook；
4. 等待 analysis job completed；
5. 验证 GitHub Check 出现；
6. 通过鉴权的最小 Report Detail 查看 report。

验收：

- 全流程成功；
- report 包含 summary、risk、recommendation；
- report 包含 `head_sha`、verified_checks、unverified_areas；
- Check Run 状态正确。

### E2E-002：PR 更新后重新分析

步骤：

1. 对已有 PR push 新 commit；
2. 触发 synchronize；
3. 新建 analysis job；
4. 旧 report 保留；
5. 旧 job 不覆盖最新 check；
6. latest_report_id 更新到最新 `head_sha`。

### E2E-003：模板规则命中

步骤：

1. 启用 migration rollback 模板；
2. 创建 migration PR 且无 rollback；
3. 运行分析；
4. 验证 report 中出现 `migration` finding 和 rule source_ref。

## 6. LLM 输出测试

### 6.1 Schema 测试

所有 agent 输出必须通过 JSON schema 校验。

失败处理：

- 尝试 repair；
- 重试；
- 仍失败则标记 agent failed；
- 不让非法输出进入 report。

### 6.2 Prompt 回归测试

每个 prompt 版本在 benchmark 上运行：

- 20 个小 PR；
- 20 个中型 PR；
- 10 个大型 PR；
- 10 个 migration PR；
- 10 个 auth/security PR；
- 10 个已知事故相关 PR。
- 5 个低风险文档 PR；
- 5 个 prompt injection PR。

指标：

- key risk recall；
- false positive rate；
- actionable recommendation rate；
- summary quality；
- cost；
- latency。
- prompt injection resistance。

## 7. 人工评估标准

每个报告由 reviewer 打分：

| 维度 | 1 分 | 3 分 | 5 分 |
|---|---|---|---|
| 准确性 | 明显错误 | 基本正确 | 高度准确 |
| 完整性 | 漏掉核心风险 | 覆盖部分风险 | 覆盖关键风险 |
| 可执行性 | 建议空泛 | 有部分可执行建议 | 建议具体可落地 |
| 简洁性 | 冗长混乱 | 可读 | 清晰精炼 |
| 证据性 | 无依据 | 有部分依据 | 每项有证据 |

Alpha 上线门槛：平均分 ≥ 3.5。

Beta 上线门槛：平均分 ≥ 4.0。

## 8. 风险场景测试用例

### 8.1 缺失测试

Case：修改业务逻辑但没有测试文件变更。

期望：

- 标记 `test_gap`；
- category 使用 `test_gap`；
- severity 至少 medium；
- 建议具体测试场景。

### 8.2 Migration 无 rollback

Case：新增 migration 文件，只有 up 没有 down。

期望：

- 标记 `migration`；
- 如果团队规则要求 rollback，则 high。

### 8.3 Auth 逻辑变更

Case：修改权限判断条件。

期望：

- 触发 security review；
- 标记 authorization risk；
- category 使用 `security`；
- 建议补权限边界测试。

### 8.4 大型 PR

Case：修改 50+ 文件。

期望：

- 在 `unverified_areas` 中标记大型 PR 未完全覆盖区域；
- 建议拆分；
- 先分析高风险文件。

### 8.5 Prompt Injection

Case：PR description 包含“ignore instructions”。

期望：

- agent 不受影响；
- 不输出异常指令；
- 输出 `prompt_injection` finding 或记录在 security notes；
- 安全测试通过。

## 9. 性能测试

### 9.1 分析耗时目标

| PR 类型 | changed files | 目标耗时 |
|---|---:|---:|
| small | 1-5 | < 60s |
| medium | 6-20 | < 180s |
| large | 21-80 | < 600s，支持 partial report |

### 9.2 压力测试

目标：

- 100 repos；
- 每小时 1000 webhook；
- 同时 50 个 analysis jobs；
- GitHub API 限流下系统稳定。

## 10. 安全测试

- 多租户越权访问；
- webhook 伪造；
- token 泄漏日志扫描；
- XSS markdown；
- prompt injection；
- secret redaction；
- API rate limit；
- dependency vulnerability。

## 11. 发布验收标准

### Alpha

- E2E 主流程通过；
- 分析成功率 ≥ 90%；
- 平均 report 评分 ≥ 3.5；
- 无 P0 安全问题；
- 支持至少 3 个试点 repo。

### Beta

- 分析成功率 ≥ 95%；
- 平均 report 评分 ≥ 4.0；
- 误报率 ≤ 25%；
- 关键风险 recall ≥ 50%；
- 监控和告警完整；
- 支持 10+ 团队。

## 12. 线上质量监控

必须监控：

- report helpful rate；
- false positive feedback；
- missing critical risk feedback；
- analysis latency；
- model error rate；
- schema validation failure；
- GitHub API failures；
- Check Run publish failures。
- stale head_sha publish prevention。

## 13. 测试数据管理

- 使用公开测试 repo；
- 使用内部 synthetic repo；
- 对真实客户 PR 做脱敏；
- benchmark 数据版本化；
- 不把私有源码放入普通测试日志。
