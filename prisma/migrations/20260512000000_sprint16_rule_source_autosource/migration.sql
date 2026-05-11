-- AlterTable: add source and autoSource to rules
ALTER TABLE "rules" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "rules" ADD COLUMN "auto_source" JSONB;

-- CreateIndex
CREATE INDEX "rules_organization_id_source_idx" ON "rules"("organization_id", "source");
