CREATE TABLE "external_agents" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "command" TEXT NOT NULL,
  "model" TEXT,
  "max_runtime_seconds" INTEGER NOT NULL DEFAULT 900,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "external_agents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agent_tasks" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "repository_id" TEXT NOT NULL,
  "pull_request_id" TEXT NOT NULL,
  "analysis_report_id" TEXT NOT NULL,
  "external_agent_id" TEXT,
  "provider" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "task_type" TEXT NOT NULL,
  "source" JSON NOT NULL DEFAULT '{}',
  "instructions" TEXT NOT NULL,
  "head_sha" TEXT,
  "error_code" TEXT,
  "error_message" TEXT,
  "approved_at" TIMESTAMPTZ(6),
  "rejected_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "agent_tasks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agent_patches" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "repository_id" TEXT NOT NULL,
  "pull_request_id" TEXT NOT NULL,
  "analysis_report_id" TEXT NOT NULL,
  "agent_task_id" TEXT NOT NULL,
  "patch_text" TEXT NOT NULL,
  "changed_files" JSON NOT NULL DEFAULT '[]',
  "tests_added" JSON NOT NULL DEFAULT '[]',
  "tests_run" JSON NOT NULL DEFAULT '[]',
  "explanation" TEXT NOT NULL,
  "confidence" DOUBLE PRECISION,
  "known_limitations" JSON NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "agent_patches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agent_action_logs" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "repository_id" TEXT NOT NULL,
  "pull_request_id" TEXT NOT NULL,
  "agent_task_id" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "stdout" TEXT NOT NULL,
  "stderr" TEXT NOT NULL,
  "exit_code" INTEGER,
  "duration_ms" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "agent_action_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sandbox_runs" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "repository_id" TEXT NOT NULL,
  "pull_request_id" TEXT NOT NULL,
  "analysis_report_id" TEXT NOT NULL,
  "agent_task_id" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "policy" JSON NOT NULL DEFAULT '{}',
  "verification_steps" JSON NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "sandbox_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "external_agents_organization_id_provider_key"
  ON "external_agents"("organization_id", "provider");

CREATE INDEX "external_agents_organization_id_idx"
  ON "external_agents"("organization_id");

CREATE INDEX "agent_tasks_organization_id_idx"
  ON "agent_tasks"("organization_id");

CREATE INDEX "agent_tasks_analysis_report_id_idx"
  ON "agent_tasks"("analysis_report_id");

CREATE INDEX "agent_tasks_pull_request_id_head_sha_idx"
  ON "agent_tasks"("pull_request_id", "head_sha");

CREATE UNIQUE INDEX "agent_patches_agent_task_id_key"
  ON "agent_patches"("agent_task_id");

CREATE INDEX "agent_patches_organization_id_idx"
  ON "agent_patches"("organization_id");

CREATE INDEX "agent_patches_analysis_report_id_idx"
  ON "agent_patches"("analysis_report_id");

CREATE INDEX "agent_action_logs_organization_id_idx"
  ON "agent_action_logs"("organization_id");

CREATE INDEX "agent_action_logs_agent_task_id_idx"
  ON "agent_action_logs"("agent_task_id");

CREATE UNIQUE INDEX "sandbox_runs_agent_task_id_key"
  ON "sandbox_runs"("agent_task_id");

CREATE INDEX "sandbox_runs_organization_id_idx"
  ON "sandbox_runs"("organization_id");

CREATE INDEX "sandbox_runs_analysis_report_id_idx"
  ON "sandbox_runs"("analysis_report_id");

ALTER TABLE "external_agents"
  ADD CONSTRAINT "external_agents_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_tasks"
  ADD CONSTRAINT "agent_tasks_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_tasks"
  ADD CONSTRAINT "agent_tasks_repository_id_fkey"
  FOREIGN KEY ("repository_id") REFERENCES "repositories"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_tasks"
  ADD CONSTRAINT "agent_tasks_pull_request_id_fkey"
  FOREIGN KEY ("pull_request_id") REFERENCES "pull_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_tasks"
  ADD CONSTRAINT "agent_tasks_analysis_report_id_fkey"
  FOREIGN KEY ("analysis_report_id") REFERENCES "analysis_reports"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_tasks"
  ADD CONSTRAINT "agent_tasks_external_agent_id_fkey"
  FOREIGN KEY ("external_agent_id") REFERENCES "external_agents"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "agent_patches"
  ADD CONSTRAINT "agent_patches_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_patches"
  ADD CONSTRAINT "agent_patches_repository_id_fkey"
  FOREIGN KEY ("repository_id") REFERENCES "repositories"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_patches"
  ADD CONSTRAINT "agent_patches_pull_request_id_fkey"
  FOREIGN KEY ("pull_request_id") REFERENCES "pull_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_patches"
  ADD CONSTRAINT "agent_patches_analysis_report_id_fkey"
  FOREIGN KEY ("analysis_report_id") REFERENCES "analysis_reports"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_patches"
  ADD CONSTRAINT "agent_patches_agent_task_id_fkey"
  FOREIGN KEY ("agent_task_id") REFERENCES "agent_tasks"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_action_logs"
  ADD CONSTRAINT "agent_action_logs_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_action_logs"
  ADD CONSTRAINT "agent_action_logs_repository_id_fkey"
  FOREIGN KEY ("repository_id") REFERENCES "repositories"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_action_logs"
  ADD CONSTRAINT "agent_action_logs_pull_request_id_fkey"
  FOREIGN KEY ("pull_request_id") REFERENCES "pull_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_action_logs"
  ADD CONSTRAINT "agent_action_logs_agent_task_id_fkey"
  FOREIGN KEY ("agent_task_id") REFERENCES "agent_tasks"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sandbox_runs"
  ADD CONSTRAINT "sandbox_runs_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sandbox_runs"
  ADD CONSTRAINT "sandbox_runs_repository_id_fkey"
  FOREIGN KEY ("repository_id") REFERENCES "repositories"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sandbox_runs"
  ADD CONSTRAINT "sandbox_runs_pull_request_id_fkey"
  FOREIGN KEY ("pull_request_id") REFERENCES "pull_requests"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sandbox_runs"
  ADD CONSTRAINT "sandbox_runs_analysis_report_id_fkey"
  FOREIGN KEY ("analysis_report_id") REFERENCES "analysis_reports"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sandbox_runs"
  ADD CONSTRAINT "sandbox_runs_agent_task_id_fkey"
  FOREIGN KEY ("agent_task_id") REFERENCES "agent_tasks"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
