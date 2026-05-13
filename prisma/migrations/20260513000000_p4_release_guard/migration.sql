-- P4 Release Guard: 发布管理数据模型
-- 创建 releases, release_reports, rollout_plans 三张表

BEGIN;

-- 发布记录
CREATE TABLE releases (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  repository_id TEXT NOT NULL REFERENCES repositories(id),
  version_tag TEXT NOT NULL,
  target_branch TEXT NOT NULL DEFAULT 'main',
  head_sha TEXT,
  status TEXT NOT NULL DEFAULT 'planned',
  release_type TEXT NOT NULL DEFAULT 'standard',
  included_pr_ids JSONB DEFAULT '[]',
  release_recommendation TEXT,
  risk_summary TEXT,
  created_by TEXT,
  released_at TIMESTAMPTZ,
  rolled_back_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(repository_id, version_tag)
);

CREATE INDEX idx_releases_org ON releases(organization_id);
CREATE INDEX idx_releases_repo ON releases(repository_id);
CREATE INDEX idx_releases_status ON releases(status);

-- 发布风险报告
CREATE TABLE release_reports (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  repository_id TEXT NOT NULL REFERENCES repositories(id),
  release_id TEXT NOT NULL UNIQUE REFERENCES releases(id),
  risk_level TEXT NOT NULL,
  release_recommendation TEXT NOT NULL,
  included_prs JSONB DEFAULT '[]',
  migration_risks JSONB DEFAULT '[]',
  feature_flag_recommendations JSONB DEFAULT '[]',
  monitoring_plan JSONB DEFAULT '[]',
  risk_justification TEXT,
  source_refs JSONB DEFAULT '[]',
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_release_reports_org ON release_reports(organization_id);
CREATE INDEX idx_release_reports_repo ON release_reports(repository_id);

-- 上线/回滚计划
CREATE TABLE rollout_plans (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  repository_id TEXT NOT NULL REFERENCES repositories(id),
  release_id TEXT NOT NULL UNIQUE REFERENCES releases(id),
  rollout_strategy TEXT NOT NULL DEFAULT 'full',
  rollout_steps JSONB DEFAULT '[]',
  rollback_steps JSONB DEFAULT '[]',
  approval_requirements JSONB DEFAULT '[]',
  rollback_triggers JSONB DEFAULT '[]',
  estimated_duration_minutes INT,
  uncertainty_notes JSONB DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_rollout_plans_org ON rollout_plans(organization_id);
CREATE INDEX idx_rollout_plans_repo ON rollout_plans(repository_id);

COMMIT;
