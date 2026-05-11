import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GITHUB_CHECK_NAME } from "@shipguard/shared";
import {
  checkConclusionForRecommendation,
  renderGithubCheckOutput
} from "./github-check-renderer";

describe("GitHub Check renderer", () => {
  it("maps merge recommendations to GitHub Check conclusions", () => {
    assert.equal(checkConclusionForRecommendation("safe_to_merge"), "success");
    assert.equal(checkConclusionForRecommendation("merge_with_caution"), "neutral");
    assert.equal(checkConclusionForRecommendation("needs_fix"), "neutral");
    assert.equal(checkConclusionForRecommendation("blocker"), "failure");
  });

  it("renders a concise markdown check output with a report link", () => {
    const output = renderGithubCheckOutput(
      {
        id: "report_1",
        organizationId: "org_acme",
        repositoryId: "repo_1",
        pullRequestId: "pr_1",
        analysisJobId: "job_1",
        headSha: "head456",
        evidencePackVersion: "evidence_pack_v1",
        summary: "Adds monthly billing support.",
        riskLevel: "medium",
        recommendation: "merge_with_caution",
        findings: [
          {
            id: "finding_abc123",
            severity: "medium",
            category: "test_gap",
            confidence: 0.8,
            title: "Billing path changed",
            description: "The billing path changed without a matching test.",
            file_path: "src/billing.ts",
            source_refs: [{ type: "file", path: "src/billing.ts", start_line: null, end_line: null, commit_sha: null }],
            evidence: "@@ patch",
            recommendation: "Add a regression test.",
            status: "open"
          }
        ],
        missingTests: [
          {
            area: "billing",
            reason: "No billing test was changed.",
            suggested_test: "Add monthly billing regression coverage."
          }
        ],
        evidencePack: {
          version: "evidence_pack_v1",
          organization_id: "org_acme",
          repository: {
            id: "repo_1",
            full_name: "acme/billing-service",
            default_branch: "main"
          },
          pull_request: {
            id: "pr_1",
            number: 7,
            title: "Add monthly billing support",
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
            changed_files: [{ path: "src/billing.ts" }],
            diff_chunks: [{ file_path: "src/billing.ts", patch: "@@ patch" }]
          },
          ci: {
            check_runs: [{ name: "test", conclusion: "success" }],
            commit_statuses: []
          },
          unverified_areas: [],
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
          },
          uncertainty_notes: [],
          codeowners: null
        },
        promptVersions: { summary: "summary_v1" },
        modelInfo: { provider: "mock" },
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date("2026-05-04T01:00:00Z")
      },
      "https://shipguard.example/reports/report_1"
    );

    assert.equal(output.title, GITHUB_CHECK_NAME);
    assert.match(output.summary, /Adds monthly billing support/);
    assert.match(output.summary, /medium/);
    assert.match(output.summary, /merge_with_caution/);
    assert.match(output.text, /Billing path changed/);
    assert.match(output.text, /Add monthly billing regression coverage/);
    assert.match(output.text, /Template Rule Matches/);
    assert.match(output.text, /migration_rollback_required/);
    assert.match(output.text, /https:\/\/shipguard.example\/reports\/report_1/);
    assert.ok(output.summary.length <= 60000);
    assert.ok(output.text.length <= 60000);
  });
});
