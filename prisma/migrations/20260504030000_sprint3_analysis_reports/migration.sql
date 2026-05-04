CREATE TABLE "analysis_reports" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "repository_id" TEXT NOT NULL,
  "pull_request_id" TEXT NOT NULL,
  "analysis_job_id" TEXT NOT NULL,
  "head_sha" TEXT,
  "evidence_pack_version" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "risk_level" TEXT NOT NULL,
  "recommendation" TEXT NOT NULL,
  "findings" JSONB NOT NULL DEFAULT '[]',
  "missing_tests" JSONB NOT NULL DEFAULT '[]',
  "evidence_pack" JSONB NOT NULL DEFAULT '{}',
  "prompt_versions" JSONB NOT NULL DEFAULT '{}',
  "model_info" JSONB NOT NULL DEFAULT '{}',
  "raw_outputs" JSONB NOT NULL DEFAULT '{}',
  "validation_errors" JSONB NOT NULL DEFAULT '[]',
  "generated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "analysis_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "analysis_reports_analysis_job_id_key"
  ON "analysis_reports"("analysis_job_id");

CREATE INDEX "analysis_reports_organization_id_idx"
  ON "analysis_reports"("organization_id");

CREATE INDEX "analysis_reports_repository_id_head_sha_idx"
  ON "analysis_reports"("repository_id", "head_sha");

CREATE INDEX "analysis_reports_pull_request_id_head_sha_idx"
  ON "analysis_reports"("pull_request_id", "head_sha");

ALTER TABLE "analysis_reports"
  ADD CONSTRAINT "analysis_reports_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "analysis_reports"
  ADD CONSTRAINT "analysis_reports_repository_id_fkey"
  FOREIGN KEY ("repository_id") REFERENCES "repositories"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "analysis_reports"
  ADD CONSTRAINT "analysis_reports_pull_request_id_fkey"
  FOREIGN KEY ("pull_request_id") REFERENCES "pull_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "analysis_reports"
  ADD CONSTRAINT "analysis_reports_analysis_job_id_fkey"
  FOREIGN KEY ("analysis_job_id") REFERENCES "analysis_jobs"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
