# 数据模型与数据库设计

## 1. 数据库选择

MVP 推荐：

- PostgreSQL：主业务数据；
- Redis：队列、缓存、限流；
- ChangeGraph Lite 使用 PostgreSQL 表和轻量索引；
- 后续可加入 pgvector、Neo4j / Qdrant。

## 2. 命名约定

- 主键：`id`，字符串形式，例如 `org_...`；
- 时间字段：`created_at`、`updated_at`；
- 删除：优先软删除，字段 `deleted_at`；
- 多租户：核心表必须包含 `organization_id`；
- JSON 字段：使用 `jsonb`；
- 外部平台 ID：使用 `provider_*` 前缀。

## 3. 核心实体关系

```mermaid
erDiagram
    organizations ||--o{ users : has
    organizations ||--o{ repositories : owns
    repositories ||--o{ pull_requests : has
    pull_requests ||--o{ analysis_jobs : has
    analysis_jobs ||--o| reports : generates
    reports ||--o{ findings : contains
    reports ||--o{ check_runs : publishes
    repositories ||--o{ team_rules : has
    reports ||--o{ report_feedback : receives
    repositories ||--o{ code_files : indexes
    code_files ||--o{ code_symbols : contains
```

## 4. 表结构

### 4.1 organizations

```sql
CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
```

### 4.2 users

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  email TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  provider TEXT,
  provider_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.3 github_installations

```sql
CREATE TABLE github_installations (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  provider_installation_id BIGINT NOT NULL UNIQUE,
  account_login TEXT NOT NULL,
  account_type TEXT NOT NULL,
  permissions JSONB NOT NULL DEFAULT '{}',
  repository_selection TEXT,
  suspended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.4 repositories

```sql
CREATE TABLE repositories (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  github_installation_id TEXT REFERENCES github_installations(id),
  provider TEXT NOT NULL DEFAULT 'github',
  provider_repo_id BIGINT NOT NULL,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  full_name TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  primary_language TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  settings JSONB NOT NULL DEFAULT '{}',
  last_indexed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(provider, provider_repo_id)
);
```

### 4.5 pull_requests

```sql
CREATE TABLE pull_requests (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  repository_id TEXT REFERENCES repositories(id),
  provider TEXT NOT NULL DEFAULT 'github',
  provider_pr_id BIGINT NOT NULL,
  number INT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  author_login TEXT,
  state TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  head_branch TEXT NOT NULL,
  base_sha TEXT,
  head_sha TEXT,
  changed_files_count INT,
  additions INT,
  deletions INT,
  latest_report_id TEXT,
  opened_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  merged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(repository_id, number)
);
```

### 4.6 webhook_events

```sql
CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  provider TEXT NOT NULL,
  delivery_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  action TEXT,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.7 analysis_jobs

```sql
CREATE TABLE analysis_jobs (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  repository_id TEXT REFERENCES repositories(id),
  pull_request_id TEXT REFERENCES pull_requests(id),
  trigger_type TEXT NOT NULL,
  trigger_ref TEXT,
  mode TEXT NOT NULL DEFAULT 'full',
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'retrying', 'cancelled')),
  priority INT NOT NULL DEFAULT 100,
  head_sha TEXT,
  context_version TEXT,
  orchestrator_version TEXT,
  prompt_versions JSONB NOT NULL DEFAULT '{}',
  model_info JSONB NOT NULL DEFAULT '{}',
  retry_count INT NOT NULL DEFAULT 0,
  superseded_by_job_id TEXT,
  error_code TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

约束：

- 同一 PR 的旧 `head_sha` job 在新 commit 到来后必须失效或取消；
- 只有最新 `head_sha` 的成功 job 可以发布 GitHub Check；
- webhook 重投必须通过 `delivery_id` 和 PR/head_sha 幂等处理。

### 4.8 reports

```sql
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  schema_version TEXT NOT NULL DEFAULT '1.0',
  organization_id TEXT REFERENCES organizations(id),
  repository_id TEXT REFERENCES repositories(id),
  pull_request_id TEXT REFERENCES pull_requests(id),
  analysis_job_id TEXT REFERENCES analysis_jobs(id),
  github_installation_id TEXT REFERENCES github_installations(id),
  pull_number INT NOT NULL,
  base_sha TEXT,
  head_sha TEXT NOT NULL,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  risk_score INT NOT NULL CHECK (risk_score >= 0 AND risk_score <= 100),
  confidence NUMERIC(4,3),
  merge_recommendation TEXT NOT NULL
    CHECK (merge_recommendation IN ('safe_to_merge', 'merge_with_caution', 'needs_fix', 'blocker')),
  summary TEXT NOT NULL,
  impact JSONB NOT NULL DEFAULT '{}',
  verified_checks JSONB NOT NULL DEFAULT '[]',
  unverified_areas JSONB NOT NULL DEFAULT '[]',
  uncertainty_notes JSONB NOT NULL DEFAULT '[]',
  recommended_actions JSONB NOT NULL DEFAULT '[]',
  source_refs JSONB NOT NULL DEFAULT '[]',
  risk_justification TEXT,
  analysis_metadata JSONB NOT NULL DEFAULT '{}',
  markdown TEXT NOT NULL,
  raw_agent_outputs JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.9 findings

```sql
CREATE TABLE findings (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  report_id TEXT REFERENCES reports(id),
  category TEXT NOT NULL CHECK (category IN (
    'test_gap',
    'migration',
    'security',
    'performance',
    'compatibility',
    'maintainability',
    'requirement_mismatch',
    'dependency_risk',
    'prompt_injection',
    'unknown_risk'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  confidence NUMERIC(4,3),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  source_refs JSONB NOT NULL DEFAULT '[]',
  recommended_action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'acknowledged', 'fixed', 'dismissed', 'false_positive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.10 team_rules

```sql
CREATE TABLE team_rules (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  repository_id TEXT REFERENCES repositories(id),
  name TEXT NOT NULL,
  description TEXT,
  text TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  scope JSONB NOT NULL DEFAULT '{}',
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
```

### 4.11 report_feedback

```sql
CREATE TABLE report_feedback (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  report_id TEXT REFERENCES reports(id),
  user_id TEXT REFERENCES users(id),
  rating TEXT NOT NULL,
  labels JSONB NOT NULL DEFAULT '[]',
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.12 code_files

```sql
CREATE TABLE code_files (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  repository_id TEXT REFERENCES repositories(id),
  path TEXT NOT NULL,
  language TEXT,
  file_type TEXT,
  size_bytes INT,
  sha TEXT,
  risk_tags JSONB NOT NULL DEFAULT '[]',
  indexed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(repository_id, path)
);
```

### 4.13 code_symbols

```sql
CREATE TABLE code_symbols (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  repository_id TEXT REFERENCES repositories(id),
  code_file_id TEXT REFERENCES code_files(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  start_line INT,
  end_line INT,
  signature TEXT,
  exported BOOLEAN DEFAULT false,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.14 code_file_edges

```sql
CREATE TABLE code_file_edges (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  repository_id TEXT REFERENCES repositories(id),
  source_file_id TEXT REFERENCES code_files(id),
  target_file_id TEXT REFERENCES code_files(id),
  edge_type TEXT NOT NULL,
  confidence NUMERIC(4,3),
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 4.15 check_runs

```sql
CREATE TABLE check_runs (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  repository_id TEXT REFERENCES repositories(id),
  pull_request_id TEXT REFERENCES pull_requests(id),
  report_id TEXT REFERENCES reports(id),
  provider TEXT NOT NULL DEFAULT 'github',
  check_run_id TEXT,
  name TEXT NOT NULL DEFAULT 'ShipGuard Review',
  status TEXT NOT NULL,
  check_conclusion TEXT,
  head_sha TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  publish_error TEXT,
  retry_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

MVP 默认映射：

| merge_recommendation | conclusion |
|---|---|
| `safe_to_merge` | `success` |
| `merge_with_caution` | `neutral` |
| `needs_fix` | `neutral` |
| `blocker` | `failure` |

### 4.16 audit_logs

```sql
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  actor_user_id TEXT REFERENCES users(id),
  actor_type TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}',
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

## 5. 索引建议

```sql
CREATE INDEX idx_repositories_org ON repositories(organization_id);
CREATE INDEX idx_pull_requests_repo ON pull_requests(repository_id);
CREATE INDEX idx_pull_requests_head_sha ON pull_requests(head_sha);
CREATE INDEX idx_analysis_jobs_pr_status ON analysis_jobs(pull_request_id, status);
CREATE INDEX idx_analysis_jobs_pr_head_sha ON analysis_jobs(pull_request_id, head_sha);
CREATE INDEX idx_reports_pr_created ON reports(pull_request_id, created_at DESC);
CREATE INDEX idx_reports_pr_head_sha ON reports(pull_request_id, head_sha);
CREATE INDEX idx_findings_report ON findings(report_id);
CREATE INDEX idx_check_runs_report ON check_runs(report_id);
CREATE INDEX idx_check_runs_pr_head_sha ON check_runs(pull_request_id, head_sha);
CREATE INDEX idx_team_rules_repo_enabled ON team_rules(repository_id, enabled);
CREATE INDEX idx_code_files_repo_path ON code_files(repository_id, path);
CREATE INDEX idx_code_symbols_repo_name ON code_symbols(repository_id, name);
CREATE INDEX idx_webhook_events_delivery ON webhook_events(delivery_id);
```

## 6. Evidence Pack JSON Schema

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
  "confidence": 0.74,
  "merge_recommendation": "needs_fix",
  "summary": "...",
  "impact": {
    "changed_areas": [],
    "impacted_modules": [],
    "impacted_services": [],
    "risk_paths": []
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
    "analysis_duration_ms": 0
  }
}
```

枚举与评分：

- `risk_score` 范围为 0 到 100；
- 默认映射：0-24 low，25-59 medium，60-84 high，85-100 critical；
- `source_refs.type` 支持 `file`、`diff`、`test_result`、`check_run`、`rule`、`historical_pr`；
- P0 可只实现 `file`、`diff`、`check_run`、`rule`，但 schema 先统一。

## 7. 数据保留策略

MVP 默认：

- webhook payload：保留 30 天；
- reports：保留 1 年；
- raw agent outputs：保留 90 天；
- audit logs：保留 1 年；
- code index：持续保留直到 repo 卸载；
- PR diff/context：只保留生成 Evidence Pack 所需的最小数据，默认 30 到 90 天；
- 源码片段：只保留必要上下文，默认 90 天；
- 不长期存储完整代码库内容。

Enterprise 可配置：

- 不保存源码片段；
- 仅保存 report metadata；
- 自定义保留周期；
- 删除请求支持。

## 8. 数据迁移规范

每次 schema 变更必须：

- 包含 up migration；
- 包含 down migration 或 rollback plan；
- 在 staging 验证；
- 对大表变更使用 online migration；
- 所有 migration PR 必须触发 ShipGuard 自审。

## 9. 敏感数据处理

敏感字段：

- GitHub installation token；
- OAuth token；
- webhook secret；
- API token；
- 原始源码片段；
- 用户 email。

处理方式：

- token 加密存储；
- 不在日志中输出；
- 源码片段尽量不持久化；
- 删除 repo 时清理相关索引；
- 支持 org-level data deletion。

## 10. 后续扩展表

- `billing_subscriptions`；
- `model_usage_records`；
- `agent_runs`；
- `agent_actions`；
- `incidents`；
- `release_checks`；
- `issue_plans`；
- `coding_agent_integrations`。
