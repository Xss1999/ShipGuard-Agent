-- CreateTable: organization_members
CREATE TABLE "organization_members" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'viewer',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable: rules
CREATE TABLE "rules" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "rule_type" TEXT NOT NULL DEFAULT 'custom_natural_language',
    "severity" TEXT NOT NULL DEFAULT 'medium',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "scope" JSONB NOT NULL DEFAULT '{}',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT,
    "updated_by" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable: rule_versions
CREATE TABLE "rule_versions" (
    "id" TEXT NOT NULL,
    "rule_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable: team_memories
CREATE TABLE "team_memories" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "repo_id" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'organization',
    "memory_type" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "status" TEXT NOT NULL DEFAULT 'active',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT,
    "updated_by" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "team_memories_pkey" PRIMARY KEY ("id")
);

-- CreateTable: team_memory_versions
CREATE TABLE "team_memory_versions" (
    "id" TEXT NOT NULL,
    "memory_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_memory_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable: finding_feedbacks
CREATE TABLE "finding_feedbacks" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "report_id" TEXT NOT NULL,
    "finding_index" INTEGER NOT NULL,
    "finding_title" TEXT NOT NULL,
    "feedback" TEXT NOT NULL,
    "github_login" TEXT NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finding_feedbacks_pkey" PRIMARY KEY ("id")
);

-- Indexes: organization_members
CREATE INDEX "organization_members_user_id_idx" ON "organization_members"("user_id");
CREATE UNIQUE INDEX "organization_members_organization_id_user_id_key" ON "organization_members"("organization_id", "user_id");

-- Indexes: rules
CREATE INDEX "rules_organization_id_idx" ON "rules"("organization_id");
CREATE INDEX "rule_versions_rule_id_idx" ON "rule_versions"("rule_id");
CREATE UNIQUE INDEX "rule_versions_rule_id_version_key" ON "rule_versions"("rule_id", "version");

-- Indexes: team_memories
CREATE INDEX "team_memories_organization_id_idx" ON "team_memories"("organization_id");
CREATE INDEX "team_memories_organization_id_status_idx" ON "team_memories"("organization_id", "status");
CREATE INDEX "team_memories_organization_id_memory_type_idx" ON "team_memories"("organization_id", "memory_type");
CREATE INDEX "team_memory_versions_memory_id_idx" ON "team_memory_versions"("memory_id");
CREATE UNIQUE INDEX "team_memory_versions_memory_id_version_key" ON "team_memory_versions"("memory_id", "version");

-- Indexes: finding_feedbacks
CREATE INDEX "finding_feedbacks_organization_id_idx" ON "finding_feedbacks"("organization_id");
CREATE INDEX "finding_feedbacks_report_id_idx" ON "finding_feedbacks"("report_id");

-- Foreign keys: organization_members
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Foreign keys: rules
ALTER TABLE "rules" ADD CONSTRAINT "rules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rule_versions" ADD CONSTRAINT "rule_versions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Foreign keys: team_memories
ALTER TABLE "team_memories" ADD CONSTRAINT "team_memories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "team_memory_versions" ADD CONSTRAINT "team_memory_versions_memory_id_fkey" FOREIGN KEY ("memory_id") REFERENCES "team_memories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Foreign keys: finding_feedbacks
ALTER TABLE "finding_feedbacks" ADD CONSTRAINT "finding_feedbacks_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
