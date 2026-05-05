CREATE TABLE "pull_request_change_graphs" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "repository_id" TEXT NOT NULL,
  "pull_request_id" TEXT NOT NULL,
  "analysis_job_id" TEXT NOT NULL,
  "head_sha" TEXT,
  "graph_version" TEXT NOT NULL,
  "file_classifications" JSON NOT NULL DEFAULT '[]',
  "dependency_edges" JSON NOT NULL DEFAULT '[]',
  "test_mappings" JSON NOT NULL DEFAULT '[]',
  "high_risk_paths" JSON NOT NULL DEFAULT '[]',
  "verified_checks" JSON NOT NULL DEFAULT '[]',
  "unverified_areas" JSON NOT NULL DEFAULT '[]',
  "risk_signals" JSON NOT NULL DEFAULT '[]',
  "test_signals" JSON NOT NULL DEFAULT '[]',
  "generated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "pull_request_change_graphs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pull_request_change_graphs_analysis_job_id_key"
  ON "pull_request_change_graphs"("analysis_job_id");

CREATE INDEX "pull_request_change_graphs_organization_id_idx"
  ON "pull_request_change_graphs"("organization_id");

CREATE INDEX "pull_request_change_graphs_repository_id_head_sha_idx"
  ON "pull_request_change_graphs"("repository_id", "head_sha");

CREATE INDEX "pull_request_change_graphs_pull_request_id_head_sha_idx"
  ON "pull_request_change_graphs"("pull_request_id", "head_sha");

ALTER TABLE "pull_request_change_graphs"
  ADD CONSTRAINT "pull_request_change_graphs_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pull_request_change_graphs"
  ADD CONSTRAINT "pull_request_change_graphs_repository_id_fkey"
  FOREIGN KEY ("repository_id") REFERENCES "repositories"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pull_request_change_graphs"
  ADD CONSTRAINT "pull_request_change_graphs_pull_request_id_fkey"
  FOREIGN KEY ("pull_request_id") REFERENCES "pull_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pull_request_change_graphs"
  ADD CONSTRAINT "pull_request_change_graphs_analysis_job_id_fkey"
  FOREIGN KEY ("analysis_job_id") REFERENCES "analysis_jobs"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
