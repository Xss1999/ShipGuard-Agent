# API 规格

## 1. API 原则

- Evidence Pack 是核心资源。
- P0 API 服务 GitHub 集成和 Report Detail。
- P1+ 扩展 Team、Rules、Analytics。
- 所有 API 需要鉴权和审计。

## 2. P0 API

### 2.1 GitHub Webhook

`POST /api/webhooks/github`

Headers：

```text
X-GitHub-Event
X-GitHub-Delivery
X-Hub-Signature-256
```

行为：

- 验证签名；
- 记录 webhook event；
- 创建 analysis job；
- 返回 2xx。

### 2.2 Get Report

`GET /api/reports/{report_id}`

返回 Evidence Pack。

访问控制：

- 用户必须通过 GitHub OAuth；
- 必须有 repo access。

### 2.3 Get Report by PR

`GET /api/repos/{repo_id}/pulls/{pull_number}/reports/latest`

返回最新 head_sha 的 report。

### 2.4 List Findings

`GET /api/reports/{report_id}/findings`

返回 finding 列表。

### 2.5 Health Check

`GET /healthz`

### 2.6 Readiness Check

`GET /readyz`

## 3. P1 API

### Teams

```text
GET /api/orgs/{org_id}
GET /api/orgs/{org_id}/members
POST /api/orgs/{org_id}/members
PATCH /api/orgs/{org_id}/members/{member_id}
```

### Rules

```text
GET /api/orgs/{org_id}/rules
POST /api/orgs/{org_id}/rules
GET /api/rules/{rule_id}
PATCH /api/rules/{rule_id}
POST /api/rules/{rule_id}/test
```

### Feedback

```text
POST /api/findings/{finding_id}/feedback
POST /api/reports/{report_id}/feedback
```

### Analytics

```text
GET /api/orgs/{org_id}/analytics/risk-summary
GET /api/orgs/{org_id}/analytics/finding-breakdown
GET /api/orgs/{org_id}/analytics/value-report
```

## 4. P2 API

### Issue-to-Plan

```text
POST /api/plans
GET /api/plans/{plan_id}
POST /api/integrations/jira/webhook
POST /api/integrations/linear/webhook
POST /api/integrations/slack/events
```

## 5. P3 API

### Agent Tasks

```text
POST /api/agent-tasks
GET /api/agent-tasks/{task_id}
POST /api/agent-tasks/{task_id}/approve
POST /api/agent-tasks/{task_id}/cancel
```

## 6. P4 API

### Release Guard

```text
POST /api/releases/{release_id}/analyze
GET /api/releases/{release_id}/risk-report
POST /api/releases/{release_id}/approval
```

## 7. Error Response

```json
{
  "error": {
    "code": "permission_denied",
    "message": "User does not have access to this repository.",
    "request_id": "req_123"
  }
}
```

## 8. API 安全

- OAuth / session auth；
- repo membership 校验；
- CSRF protection for UI；
- rate limiting；
- audit logging；
- no raw secrets in response。
