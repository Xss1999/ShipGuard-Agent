# 指标、埋点与评估体系

## 1. North Star Metric

ShipGuard 的北极星指标：

> **被团队采纳的高价值 PR 风险建议数量。**

定义：

```text
Accepted High-Value Findings = 用户标记为有帮助、或导致 PR 修改、补测试、拆分、暂缓合并的 finding 数量。
```

原因：

- 仅统计分析次数容易虚高；
- 仅统计报告打开率无法证明价值；
- 被采纳的风险建议直接体现 ShipGuard 是否帮助团队做出更可信的合并决策。

## 2. 指标分层

```mermaid
flowchart TD
    A[Business Metrics] --> B[Product Usage Metrics]
    B --> C[Quality Metrics]
    C --> D[System Metrics]
    D --> E[Model Metrics]
```

## 3. 产品使用指标

| 指标 | 定义 | 用途 |
|---|---|---|
| Active Organizations | 过去 7 天有 PR 分析的组织数 | 团队采用情况 |
| Active Repositories | 过去 7 天有 PR 分析的 repo 数 | 使用范围 |
| PR Analyses | 分析的 PR 数 | 使用量 |
| Report Open Rate | 报告被打开 / 报告生成 | 报告入口价值 |
| Rerun Rate | 手动重新分析 / 报告数 | 用户是否迭代修复 |
| Feedback Rate | 有反馈 / 报告数 | 质量闭环活跃度 |
| Template Rule Enabled Rate | 启用内置模板规则的 repo 占比 | MVP 团队化程度 |

## 4. 质量指标

| 指标 | 定义 | 目标 |
|---|---|---:|
| Helpful Rate | 用户标记 helpful 的报告占比 | ≥ 50% |
| Actionable Rate | 建议被人工认为可执行的占比 | ≥ 60% |
| False Positive Rate | 用户标记误报的 finding 占比 | ≤ 25% |
| Critical Miss Rate | 用户标记漏掉关键问题的报告占比 | 持续下降 |
| Accepted Finding Rate | 被采纳 finding / 总 finding | ≥ 25% |
| Reviewer Time Saved | review 时间下降 | ≥ 20% |

## 5. 系统指标

| 指标 | 目标 |
|---|---:|
| Webhook success rate | ≥ 99% |
| Analysis success rate | ≥ 95% |
| Small PR latency | < 60s |
| Medium PR latency | < 180s |
| Check publish success rate | ≥ 98% |
| Stale head_sha publish prevention | 100% |
| API p95 latency | < 500ms |
| Report Detail uptime | ≥ 99.5% |

## 6. 模型与成本指标

| 指标 | 说明 |
|---|---|
| Tokens per analysis | 单次分析 token 消耗 |
| Cost per analysis | 单次分析成本 |
| LLM error rate | 模型调用失败率 |
| Schema failure rate | 输出 schema 校验失败率 |
| Prompt version performance | prompt 版本质量对比 |
| Model fallback rate | fallback 触发率 |

## 7. 事件埋点

### 7.1 Web App Events

```json
{
  "event": "report_viewed",
  "user_id": "user_123",
  "organization_id": "org_123",
  "repository_id": "repo_123",
  "report_id": "report_123",
  "head_sha": "abc123",
  "risk_level": "high",
  "timestamp": "2026-05-03T10:00:00Z"
}
```

事件列表：

- `github_connected`；
- `repo_enabled`；
- `repo_disabled`；
- `report_viewed`；
- `finding_expanded`；
- `feedback_submitted`；
- `analysis_rerun_clicked`；
- `rule_created`；
- `rule_updated`；
- `rule_disabled`；
- `settings_updated`。

### 7.2 Backend Events

- `webhook_received`；
- `analysis_job_created`；
- `analysis_job_started`；
- `analysis_job_completed`；
- `analysis_job_failed`；
- `llm_call_started`；
- `llm_call_completed`；
- `check_run_published`；
- `check_run_publish_failed`；
- `analysis_job_cancelled`；
- `stale_head_sha_publish_prevented`；
- `report_generated`。

## 8. Report Feedback Taxonomy

反馈选项：

```yaml
ratings:
  - helpful
  - partially_helpful
  - not_helpful
labels:
  - accurate
  - actionable
  - too_verbose
  - too_generic
  - false_positive
  - missed_important_risk
  - wrong_severity
  - good_test_suggestion
  - good_security_finding
```

## 9. Dashboards

MVP 只做内部运营指标和最小 Report Detail；客户可见的完整 Dashboard 属于 P1+。

### 9.1 PM Dashboard（P1+）

- 每周活跃团队；
- 每周分析 PR；
- 报告打开率；
- 建议采纳率；
- 试点团队留存；
- 付费转化漏斗。

### 9.2 Engineering Dashboard

- analysis success rate；
- latency p50/p95/p99；
- queue depth；
- LLM error rate；
- GitHub API rate limit；
- check publish failure。
- stale head_sha publish prevention。

### 9.3 AI Quality Dashboard

- prompt 版本评分；
- false positive trend；
- schema failure rate；
- prompt injection regression pass rate；
- model cost；
- benchmark performance；
- feedback labels。

### 9.4 Customer Value Dashboard

给客户展示：

- 已分析 PR 数；
- 高风险 PR 数；
- 被采纳建议数；
- 补测试建议数；
- 团队规则命中；
- review 时间趋势。

## 10. A/B 测试

可测试：

- 报告长度；
- 风险评分展示方式；
- GitHub Check conclusion 策略；
- prompt 版本；
- 模型选择；
- 是否默认发布 PR comment。

A/B 指标：

- report open rate；
- helpful rate；
- false positive rate；
- user complaint rate；
- rerun rate。

## 11. ROI 计算

面向客户的 ROI 公式：

```text
节省时间 = 分析 PR 数 × 平均节省 review 时间 × reviewer 时薪
避免事故价值 = 被提前发现的高风险问题数量 × 估算事故成本
总价值 = 节省时间 + 避免事故价值
```

示例：

```text
每月 300 个 PR
每个 PR 节省 10 分钟 review
Senior engineer 时薪 $100
节省时间价值 = 300 × 10/60 × 100 = $5,000/月
```

## 12. 数据使用原则

- 不用客户私有代码训练通用模型，除非客户明确授权；
- 反馈数据用于改进该团队的规则和报告；
- 聚合匿名指标可用于产品分析；
- 企业客户可选择关闭匿名产品分析。
