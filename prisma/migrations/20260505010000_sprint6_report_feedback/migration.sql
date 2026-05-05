CREATE TABLE "report_feedback" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "repository_id" TEXT NOT NULL,
  "pull_request_id" TEXT NOT NULL,
  "analysis_report_id" TEXT NOT NULL,
  "github_login" TEXT NOT NULL,
  "rating" TEXT NOT NULL,
  "comment" TEXT,
  "labels" JSON NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "report_feedback_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "report_feedback_organization_id_idx"
  ON "report_feedback"("organization_id");

CREATE INDEX "report_feedback_analysis_report_id_idx"
  ON "report_feedback"("analysis_report_id");

ALTER TABLE "report_feedback"
  ADD CONSTRAINT "report_feedback_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "report_feedback"
  ADD CONSTRAINT "report_feedback_repository_id_fkey"
  FOREIGN KEY ("repository_id") REFERENCES "repositories"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "report_feedback"
  ADD CONSTRAINT "report_feedback_pull_request_id_fkey"
  FOREIGN KEY ("pull_request_id") REFERENCES "pull_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "report_feedback"
  ADD CONSTRAINT "report_feedback_analysis_report_id_fkey"
  FOREIGN KEY ("analysis_report_id") REFERENCES "analysis_reports"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
