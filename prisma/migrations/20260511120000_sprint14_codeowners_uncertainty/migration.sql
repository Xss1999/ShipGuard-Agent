-- AlterTable: add codeowners to pull_request_contexts
ALTER TABLE "pull_request_contexts" ADD COLUMN "codeowners" Json;

-- AlterTable: add uncertainty_notes to analysis_reports
ALTER TABLE "analysis_reports" ADD COLUMN "uncertainty_notes" Json NOT NULL DEFAULT '[]';

-- AlterTable: add owners to pull_request_change_graphs
ALTER TABLE "pull_request_change_graphs" ADD COLUMN "owners" Json NOT NULL DEFAULT '[]';
