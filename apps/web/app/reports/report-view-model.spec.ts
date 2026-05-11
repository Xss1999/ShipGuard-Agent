import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";
import { buildReportViewModel } from "./report-view-model";

describe("buildReportViewModel", () => {
  it("normalizes an analysis report for the Report Detail page", () => {
    const viewModel = buildReportViewModel({
      id: "report_1",
      organization_id: "org_acme",
      repository_id: "repo_1",
      pull_request_id: "pr_1",
      analysis_job_id: "job_1",
      head_sha: "head456",
      evidence_pack_version: EVIDENCE_PACK_VERSION,
      summary: "Adds billing support.",
      risk_level: "medium",
      recommendation: "merge_with_caution",
      findings: [
        {
          id: "finding_abc123",
          severity: "medium",
          category: "test_gap",
          confidence: 0.8,
          title: "Billing path changed",
          description: "Billing behavior changed without coverage.",
          file_path: "src/billing.ts",
          source_refs: [{ type: "file", path: "src/billing.ts", start_line: null, end_line: null, commit_sha: null }],
          evidence: "@@ patch",
          recommendation: "Add tests.",
          status: "open"
        }
      ],
      missing_tests: [
        {
          area: "billing",
          reason: "No billing tests changed.",
          suggested_test: "Add monthly billing regression coverage."
        }
      ],
      evidence_pack: {
        version: EVIDENCE_PACK_VERSION,
        organization_id: "org_acme",
        repository: {
          id: "repo_1",
          full_name: "acme/billing-service",
          default_branch: "main"
        },
        pull_request: {
          id: "pr_1",
          number: 7,
          title: "Add billing support",
          base_branch: "main",
          head_branch: "feature/billing",
          base_sha: "base123",
          head_sha: "head456"
        },
        context: {
          context_version: "pr_context_v1",
          fetched_at: "2026-05-04T01:00:00.000Z",
          is_complete: true
        },
        files: {
          changed_files: [{ path: "src/billing.ts", status: "modified" }],
          diff_chunks: [{ file_path: "src/billing.ts", patch: "@@ patch" }]
        },
        ci: {
          check_runs: [{ name: "test", conclusion: "success" }],
          commit_statuses: []
        },
        unverified_areas: [{ type: "missing_patch", file_path: "dist/app.bin" }],
        fetch_errors: [],
        template_rules: {
          ruleset_version: "template_rules_v1",
          enabled_rules: ["migration_rollback_required"],
          matches: [
            {
              rule_id: "migration_rollback_required",
              severity: "high",
              file_path: "prisma/migrations/20260506000000_add_table/migration.sql",
              evidence: "Migration file changed without rollback evidence.",
              recommendation: "Add rollback plan or explain reversibility."
            }
          ]
        }
      },
      prompt_versions: { summary: "summary_v1" },
      model_info: { provider: "deepseek", model: "deepseek-v4-flash" },
      validation_errors: [],
      uncertainty_notes: [],
      generated_at: "2026-05-04T02:00:00.000Z"
    });

    assert.equal(viewModel.reportId, "report_1");
    assert.equal(viewModel.repositoryFullName, "acme/billing-service");
    assert.equal(viewModel.pullRequestTitle, "Add billing support");
    assert.equal(viewModel.changedFiles[0]?.path, "src/billing.ts");
    assert.equal(viewModel.verifiedChecks[0]?.name, "test");
    assert.equal(viewModel.unverifiedAreas[0]?.file_path, "dist/app.bin");
    assert.equal(viewModel.templateRules?.rulesetVersion, "template_rules_v1");
    assert.equal(
      viewModel.templateRules?.matches[0]?.rule_id,
      "migration_rollback_required"
    );
    assert.equal(viewModel.modelLabel, "deepseek / deepseek-v4-flash");
  });
});
