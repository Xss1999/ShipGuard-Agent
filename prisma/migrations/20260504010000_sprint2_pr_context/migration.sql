CREATE TABLE pull_request_contexts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  repository_id TEXT NOT NULL REFERENCES repositories(id),
  pull_request_id TEXT NOT NULL REFERENCES pull_requests(id),
  analysis_job_id TEXT NOT NULL UNIQUE REFERENCES analysis_jobs(id),
  head_sha TEXT,
  base_sha TEXT,
  context_version TEXT NOT NULL,
  pr_metadata JSONB NOT NULL DEFAULT '{}',
  changed_files JSONB NOT NULL DEFAULT '[]',
  diff_chunks JSONB NOT NULL DEFAULT '[]',
  check_runs JSONB NOT NULL DEFAULT '[]',
  commit_statuses JSONB NOT NULL DEFAULT '[]',
  unverified_areas JSONB NOT NULL DEFAULT '[]',
  fetch_errors JSONB NOT NULL DEFAULT '[]',
  is_complete BOOLEAN NOT NULL DEFAULT false,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_pull_request_contexts_org ON pull_request_contexts(organization_id);
CREATE INDEX idx_pull_request_contexts_repo_head_sha ON pull_request_contexts(repository_id, head_sha);
CREATE INDEX idx_pull_request_contexts_pr_head_sha ON pull_request_contexts(pull_request_id, head_sha);

