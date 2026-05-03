# API 与 Webhook 规范

## 1. API 设计原则

- REST API 优先；
- 所有请求必须带 tenant context；
- 所有写操作必须审计；
- 所有分析任务异步执行；
- 所有 API 返回结构化 JSON；
- 错误码统一；
- 支持后续 GraphQL 或 internal RPC 扩展。

## 2. 认证方式

### 2.1 Web Dashboard

- Cookie session 或 JWT；
- OAuth 登录；
- 支持 GitHub OAuth；
- 最小 Report Detail 页面必须校验用户对 repo 的访问权限；
- 私有 repo report 不允许匿名公开访问；
- Enterprise 后续支持 SSO/SAML。

### 2.2 API Token

后续支持：

- org-level API token；
- repo-level token；
- scoped permissions；
- expiration。

### 2.3 GitHub Webhook

使用 GitHub webhook secret 验签：

- header：`X-Hub-Signature-256`；
- algorithm：HMAC-SHA256；
- 验签失败返回 401。

## 3. 通用响应格式

成功：

```json
{
  "data": {},
  "meta": {
    "request_id": "req_123"
  }
}
```

错误：

```json
{
  "error": {
    "code": "not_found",
    "message": "Repository not found",
    "details": {}
  },
  "meta": {
    "request_id": "req_123"
  }
}
```

## 4. 错误码

| code | HTTP | 说明 |
|---|---:|---|
| `unauthorized` | 401 | 未登录或 token 无效 |
| `forbidden` | 403 | 权限不足 |
| `not_found` | 404 | 资源不存在 |
| `conflict` | 409 | 资源冲突 |
| `rate_limited` | 429 | 限流 |
| `validation_error` | 400 | 参数错误 |
| `provider_error` | 502 | 外部服务错误 |
| `internal_error` | 500 | 内部错误 |

## 5. Webhook API

### 5.1 GitHub Webhook

```http
POST /webhooks/github
```

Headers：

```text
X-GitHub-Event: pull_request
X-GitHub-Delivery: uuid
X-Hub-Signature-256: sha256=...
```

处理事件：

| Event | Action | 行为 |
|---|---|---|
| `installation` | created | 创建安装记录 |
| `installation` | deleted | 禁用安装 |
| `pull_request` | opened | 创建分析任务 |
| `pull_request` | synchronize | 创建分析任务 |
| `pull_request` | reopened | 创建分析任务 |
| `pull_request` | ready_for_review | 创建分析任务 |
| `check_suite` | completed | 更新 GitHub Checks / Actions 状态，可重新分析 |
| `check_run` | completed | 更新单个 check run 状态，可重新分析 |
| `status` | created | 更新 commit status，可重新分析 |

返回：

```json
{
  "data": {
    "received": true,
    "delivery_id": "..."
  }
}
```

## 6. Organization API

### 6.1 获取当前用户组织

```http
GET /api/v1/organizations
```

响应：

```json
{
  "data": [
    {
      "id": "org_123",
      "name": "Acme",
      "slug": "acme",
      "role": "admin"
    }
  ]
}
```

## 7. Repository API

### 7.1 获取 repo 列表

```http
GET /api/v1/orgs/{org_id}/repositories
```

响应：

```json
{
  "data": [
    {
      "id": "repo_123",
      "provider": "github",
      "owner": "acme",
      "name": "billing-service",
      "default_branch": "main",
      "is_active": true,
      "last_indexed_at": "2026-05-03T10:00:00Z"
    }
  ]
}
```

### 7.2 获取 repo 设置

```http
GET /api/v1/repositories/{repo_id}/settings
```

### 7.3 更新 repo 设置

```http
PATCH /api/v1/repositories/{repo_id}/settings
```

请求：

```json
{
  "auto_analyze_pr": true,
  "publish_pr_comment": false,
  "fail_check_on_high_risk": false,
  "risk_paths": [
    {
      "name": "billing",
      "patterns": ["services/billing/**"],
      "severity": "high"
    }
  ]
}
```

## 8. Pull Request API

### 8.1 获取 PR 列表

```http
GET /api/v1/repositories/{repo_id}/pull-requests?state=open&risk=high
```

响应：

```json
{
  "data": [
    {
      "id": "pr_123",
      "provider_pr_number": 142,
      "title": "Add monthly billing cycle",
      "author": "alice",
      "state": "open",
      "head_sha": "abc123",
      "risk_level": "high",
      "latest_report_id": "report_123",
      "updated_at": "2026-05-03T10:00:00Z"
    }
  ]
}
```

### 8.2 获取 PR 详情

```http
GET /api/v1/pull-requests/{pr_id}
```

响应：

```json
{
  "data": {
    "id": "pr_123",
    "repository_id": "repo_123",
    "number": 142,
    "title": "Add monthly billing cycle",
    "description": "...",
    "author": "alice",
    "state": "open",
    "base_branch": "main",
    "head_branch": "feature/billing-cycle",
    "head_sha": "abc123",
    "changed_files_count": 12,
    "additions": 520,
    "deletions": 80
  }
}
```

## 9. Analysis API

### 9.1 手动触发分析

```http
POST /api/v1/pull-requests/{pr_id}/analysis-jobs
```

请求：

```json
{
  "reason": "manual_rerun",
  "mode": "full"
}
```

响应：

```json
{
  "data": {
    "job_id": "job_123",
    "status": "queued",
    "head_sha": "abc123"
  }
}
```

### 9.2 获取分析任务

```http
GET /api/v1/analysis-jobs/{job_id}
```

响应：

```json
{
  "data": {
    "id": "job_123",
    "status": "succeeded",
    "head_sha": "abc123",
    "retry_count": 0,
    "started_at": "2026-05-03T10:00:00Z",
    "finished_at": "2026-05-03T10:02:10Z",
    "error_code": null,
    "error_message": null,
    "report_id": "report_123"
  }
}
```

Analysis job 状态：

| status | 说明 |
|---|---|
| `queued` | 已入队 |
| `running` | 正在获取上下文或分析 |
| `succeeded` | 已生成 report |
| `failed` | 分析失败且等待人工或自动处理 |
| `retrying` | 等待重试 |
| `cancelled` | 被更新的 PR commit 取代 |
 
同一 PR 多次 push 时，只允许最新 `head_sha` 的 job 发布 GitHub Check；旧 job 必须标记为 `cancelled` 或在发布前失效。

## 10. Report API

### 10.1 获取最新报告

```http
GET /api/v1/pull-requests/{pr_id}/reports/latest
```

响应：

```json
{
  "data": {
    "id": "report_123",
    "schema_version": "1.0",
    "installation_id": "inst_123",
    "repo_id": "repo_123",
    "pr_id": "pr_123",
    "pull_number": 142,
    "base_sha": "base123",
    "head_sha": "abc123",
    "risk_level": "high",
    "risk_score": 82,
    "merge_recommendation": "needs_fix",
    "summary": "This PR adds monthly billing cycle...",
    "findings": [],
    "impact": {},
    "verified_checks": [],
    "unverified_areas": [],
    "uncertainty_notes": [],
    "recommended_actions": [],
    "source_refs": [],
    "risk_justification": "Billing core path changed without refund regression coverage.",
    "analysis_metadata": {
      "model": "gpt-x",
      "prompt_versions": {
        "summary": "pr_summary_v1"
      },
      "ruleset_version": "default-v1",
      "analysis_duration_ms": 122000
    },
    "created_at": "2026-05-03T10:02:10Z"
  }
}
```

### 10.3 Evidence Pack v1 Schema

Evidence Pack 是 GitHub Check、Report Detail、数据库、prompt 输出和 benchmark 的唯一核心报告结构。

```json
{
  "schema_version": "1.0",
  "report_id": "report_123",
  "installation_id": "inst_123",
  "repo_id": "repo_123",
  "pr_id": "pr_123",
  "pull_number": 142,
  "base_sha": "base123",
  "head_sha": "abc123",
  "risk_level": "high",
  "risk_score": 82,
  "merge_recommendation": "needs_fix",
  "summary": "This PR changes monthly billing generation logic.",
  "impact": {
    "changed_modules": ["billing-service"],
    "affected_paths": ["services/billing/**"],
    "risk_paths": ["billing", "refund"]
  },
  "findings": [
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
  ],
  "verified_checks": [],
  "unverified_areas": [],
  "uncertainty_notes": [],
  "recommended_actions": [],
  "source_refs": [],
  "risk_justification": "High-risk billing path changed without full regression evidence.",
  "analysis_metadata": {
    "model": "...",
    "prompt_versions": {},
    "ruleset_version": "default-v1",
    "analysis_duration_ms": 0,
    "analyzed_at": "2026-05-03T10:02:10Z"
  }
}
```

枚举：

| field | values |
|---|---|
| `risk_level` | `low`, `medium`, `high`, `critical` |
| `merge_recommendation` | `safe_to_merge`, `merge_with_caution`, `needs_fix`, `blocker` |
| `finding.severity` | `low`, `medium`, `high`, `critical` |
| `finding.status` | `open`, `acknowledged`, `fixed`, `dismissed`, `false_positive` |
| `finding.category` | `test_gap`, `migration`, `security`, `performance`, `compatibility`, `maintainability`, `requirement_mismatch`, `dependency_risk`, `prompt_injection`, `unknown_risk` |
| `source_ref.type` | `file`, `diff`, `test_result`, `check_run`, `rule`, `historical_pr` |

`risk_score` 范围为 0-100，默认映射为：0-24 low，25-59 medium，60-84 high，85-100 critical。

### 10.2 获取报告 Markdown

```http
GET /api/v1/reports/{report_id}/markdown
```

响应：

```json
{
  "data": {
    "markdown": "# ShipGuard Review\n..."
  }
}
```

## 11. Rule API

Rule API 属于 P1。MVP P0 只需要读取内置规则模板、高风险路径模板和模板级开关。

### 11.1 获取规则列表

```http
GET /api/v1/repositories/{repo_id}/rules
```

响应：

```json
{
  "data": [
    {
      "id": "rule_123",
      "name": "Payment idempotency test",
      "text": "Payment 相关改动必须包含幂等性测试。",
      "severity": "high",
      "enabled": true,
      "scope": {
        "paths": ["services/payment/**"]
      }
    }
  ]
}
```

### 11.2 创建规则

```http
POST /api/v1/repositories/{repo_id}/rules
```

请求：

```json
{
  "name": "Migration rollback required",
  "text": "数据库 migration 必须包含 rollback 或 down migration。",
  "severity": "high",
  "scope": {
    "paths": ["migrations/**", "db/migrate/**"]
  },
  "enabled": true
}
```

### 11.3 更新规则

```http
PATCH /api/v1/rules/{rule_id}
```

### 11.4 删除规则

```http
DELETE /api/v1/rules/{rule_id}
```

## 12. Feedback API

### 12.1 提交报告反馈

```http
POST /api/v1/reports/{report_id}/feedback
```

请求：

```json
{
  "rating": "helpful",
  "labels": ["accurate", "actionable"],
  "comment": "The missing refund test was useful."
}
```

响应：

```json
{
  "data": {
    "id": "feedback_123",
    "created_at": "2026-05-03T10:10:00Z"
  }
}
```

## 13. GitHub Check 输出规范

Check name：

```text
ShipGuard Review
```

Conclusion 映射：

| recommendation | check conclusion |
|---|---|
| `safe_to_merge` | success |
| `merge_with_caution` | neutral |
| `needs_fix` | neutral |
| `blocker` | failure |

MVP 默认不强制阻塞合并。团队后续可以通过 GitHub branch protection 自行将 ShipGuard Check 配置为 required check。

Check output：

```json
{
  "title": "ShipGuard Review: Needs Fix",
  "summary": "High risk PR. Missing refund regression tests.",
  "text": "Full markdown report..."
}
```

Check 发布状态必须持久化：

```json
{
  "check_run_id": "github_check_123",
  "check_conclusion": "neutral",
  "published_at": "2026-05-03T10:03:00Z",
  "publish_error": null,
  "retry_count": 0
}
```

## 14. 内部 LLM Gateway API

业务服务调用：

```http
POST /internal/llm/generate
```

请求：

```json
{
  "model_policy": "default_review",
  "prompt_template": "pr_summary_v3",
  "input": {},
  "response_schema": {},
  "max_tokens": 4000,
  "temperature": 0.1
}
```

响应：

```json
{
  "data": {
    "output": {},
    "model": "...",
    "prompt_version": "pr_summary_v3",
    "tokens": {
      "input": 12000,
      "output": 1600
    },
    "latency_ms": 4200
  }
}
```

## 15. API 版本策略

- 外部 API 使用 `/api/v1`；
- breaking change 升级到 `/api/v2`；
- 内部 API 不承诺长期稳定；
- webhook payload 存储原始版本，避免事件解析变化导致追溯困难。
