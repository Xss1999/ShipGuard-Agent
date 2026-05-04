CREATE TABLE "github_check_runs" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "repository_id" TEXT NOT NULL,
  "pull_request_id" TEXT NOT NULL,
  "analysis_job_id" TEXT NOT NULL,
  "analysis_report_id" TEXT NOT NULL,
  "head_sha" TEXT,
  "check_run_id" BIGINT,
  "status" TEXT NOT NULL,
  "conclusion" TEXT,
  "details_url" TEXT NOT NULL,
  "publish_error" TEXT,
  "retry_count" INTEGER NOT NULL DEFAULT 0,
  "published_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "github_check_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "github_check_runs_analysis_report_id_key"
  ON "github_check_runs"("analysis_report_id");

CREATE INDEX "github_check_runs_organization_id_idx"
  ON "github_check_runs"("organization_id");

CREATE INDEX "github_check_runs_repository_id_head_sha_idx"
  ON "github_check_runs"("repository_id", "head_sha");

CREATE INDEX "github_check_runs_pull_request_id_head_sha_idx"
  ON "github_check_runs"("pull_request_id", "head_sha");

CREATE INDEX "github_check_runs_analysis_job_id_idx"
  ON "github_check_runs"("analysis_job_id");

ALTER TABLE "github_check_runs"
  ADD CONSTRAINT "github_check_runs_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "github_check_runs"
  ADD CONSTRAINT "github_check_runs_repository_id_fkey"
  FOREIGN KEY ("repository_id") REFERENCES "repositories"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "github_check_runs"
  ADD CONSTRAINT "github_check_runs_pull_request_id_fkey"
  FOREIGN KEY ("pull_request_id") REFERENCES "pull_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "github_check_runs"
  ADD CONSTRAINT "github_check_runs_analysis_job_id_fkey"
  FOREIGN KEY ("analysis_job_id") REFERENCES "analysis_jobs"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "github_check_runs"
  ADD CONSTRAINT "github_check_runs_analysis_report_id_fkey"
  FOREIGN KEY ("analysis_report_id") REFERENCES "analysis_reports"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
