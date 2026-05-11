-- CreateTable: report_sessions
CREATE TABLE "report_sessions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "analysis_report_id" TEXT NOT NULL,
    "viewer_github_login" TEXT NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL,
    "last_active_at" TIMESTAMPTZ(6) NOT NULL,
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "scroll_depth_percent" INTEGER,
    "sections_viewed" JSONB NOT NULL DEFAULT '[]',
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),

    CONSTRAINT "report_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "report_sessions_organization_id_idx" ON "report_sessions"("organization_id");
CREATE INDEX "report_sessions_analysis_report_id_idx" ON "report_sessions"("analysis_report_id");
CREATE INDEX "report_sessions_viewer_github_login_idx" ON "report_sessions"("viewer_github_login");

-- AddForeignKey: organization
ALTER TABLE "report_sessions" ADD CONSTRAINT "report_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: report
ALTER TABLE "report_sessions" ADD CONSTRAINT "report_sessions_analysis_report_id_fkey" FOREIGN KEY ("analysis_report_id") REFERENCES "analysis_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
