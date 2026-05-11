# 数据模型

## 1. P0 核心表

### organizations

```sql
CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'github',
  provider_org_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### installations

```sql
CREATE TABLE installations (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id),
  provider TEXT NOT NULL DEFAULT 'github',
  provider_installation_id TEXT NOT NULL,
  account_login TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(provider, provider_installation_id)
);
```

### repositories

```sql
CREATE TABLE repositories (
  id TEXT PRIMARY KEY,
  installation_id TEXT REFERENCES installations(id),
  provider TEXT NOT NULL DEFAULT 'github',
  provider_repo_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  private BOOLEAN NOT NULL DEFAULT true,
  default_branch TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(provider, provider_repo_id)
);
```

### pull_requests

```sql
CREATE TABLE pull_requests (
  id TEXT PRIMARY KEY,
  repo_id TEXT REFERENCES repositories(id),
  provider_pr_id TEXT,
  pull_number INT NOT NULL,
  title TEXT,
  author_login TEXT,
  base_branch TEXT,
  head_branch TEXT,
  base_sha TEXT,
  head_sha TEXT,
  state TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(repo_id, pull_number)
);
```

### webhook_events

```sql
CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'github',
  delivery_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  repo_id TEXT,
  pull_number INT,
  head_sha TEXT,
  status TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  error_message TEXT,
  UNIQUE(provider, delivery_id)
);
```

### analysis_jobs

```sql
CREATE TABLE analysis_jobs (
  id TEXT PRIMARY KEY,
  repo_id TEXT REFERENCES repositories(id),
  pull_request_id TEXT REFERENCES pull_requests(id),
  pull_number INT NOT NULL,
  base_sha TEXT,
  head_sha TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','retrying','cancelled')),
  attempt_count INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 3,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  error_code TEXT,
  error_message TEXT,
  model_used TEXT,
  prompt_version TEXT,
  ruleset_version TEXT,
  cost_estimate NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### reports

```sql
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  analysis_job_id TEXT REFERENCES analysis_jobs(id),
  repo_id TEXT REFERENCES repositories(id),
  pull_request_id TEXT REFERENCES pull_requests(id),
  pull_number INT NOT NULL,
  base_sha TEXT,
  head_sha TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('low','medium','high','critical')),
  risk_score INT NOT NULL CHECK (risk_score >= 0 AND risk_score <= 100),
  merge_recommendation TEXT NOT NULL CHECK (merge_recommendation IN ('safe_to_merge','merge_with_caution','needs_fix','blocker')),
  summary TEXT,
  risk_justification TEXT,
  evidence_pack JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### findings

```sql
CREATE TABLE findings (
  id TEXT PRIMARY KEY,
  report_id TEXT REFERENCES reports(id),
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  confidence NUMERIC NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  title TEXT NOT NULL,
  description TEXT,
  source_refs JSONB,
  recommended_action TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','acknowledged','fixed','dismissed','false_positive')) DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### check_runs

```sql
CREATE TABLE check_runs (
  id TEXT PRIMARY KEY,
  report_id TEXT REFERENCES reports(id),
  provider TEXT NOT NULL DEFAULT 'github',
  external_check_run_id TEXT,
  status TEXT NOT NULL,
  conclusion TEXT,
  published_at TIMESTAMPTZ,
  publish_error TEXT,
  retry_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### audit_logs

```sql
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

## 2. P1 表

- users；
- organization_members；
- teams；
- team_members；
- rules；
- rule_versions；
- feedback；
- team_memory。

## 3. P2 表

- external_integrations；
- issue_sources；
- engineering_plans；
- plan_source_refs；
- slack_notifications。

## 4. P3 表

- external_agents；
- agent_tasks；
- agent_action_logs；
- patches；
- sandbox_runs。

## 5. P4 表

- releases；
- release_reports；
- rollout_plans；
- rollback_plans；
- monitoring_plans；
- feature_flag_refs。

## 6. 数据保留

P0 默认：

- 保存 Evidence Pack；
- 保存最小 PR metadata；
- 不长期保存完整源码；
- diff/context 可短期保留；
- 日志脱敏。
