import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CHANGEGRAPH_LITE_VERSION,
  RepositorySettingsDto
} from "@shipguard/shared";
import {
  applyTemplateRuleRecommendationFloor,
  evaluateTemplateRules
} from "./template-rules";
import { PullRequestContextRecord } from "../persistence/worker-store.port";

const defaultSettings: RepositorySettingsDto = {
  auto_analyze_pr: true,
  publish_pr_comment: false,
  fail_check_on_high_risk: false,
  ruleset_version: "template_rules_v1",
  enabled_template_rules: {
    migration_rollback_required: true,
    auth_security_requires_tests: true,
    dependency_manifest_requires_lockfile: true,
    ci_deploy_change_requires_successful_check: true
  },
  risk_paths: [],
  review_comment_mode: "check_only",
  review_comment_min_severity: "medium"
};

describe("Template rule engine", () => {
  it("matches migrations without rollback evidence", () => {
    const result = evaluateTemplateRules({
      settings: defaultSettings,
      context: contextFor([
        {
          file_path: "prisma/migrations/20260506000000_add_table/migration.sql",
          patch: "+CREATE TABLE invoices (id TEXT PRIMARY KEY);"
        }
      ]),
      changeGraph: graphFor({
        fileClassifications: [
          {
            file_path: "prisma/migrations/20260506000000_add_table/migration.sql",
            status: "added",
            category: "migration"
          }
        ],
        highRiskPaths: [
          {
            rule_id: "hr_migrations_db",
            category: "migrations/db",
            risk_level: "high",
            file_path: "prisma/migrations/20260506000000_add_table/migration.sql",
            reason: "Database migration changed"
          }
        ]
      })
    });

    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0]?.rule_id, "migration_rollback_required");
    assert.equal(
      applyTemplateRuleRecommendationFloor("safe_to_merge", result.matches),
      "needs_fix"
    );
  });

  it("does not match migrations with rollback evidence", () => {
    const result = evaluateTemplateRules({
      settings: defaultSettings,
      context: contextFor([
        {
          file_path: "prisma/migrations/20260506000000_add_table/migration.sql",
          patch: "+CREATE TABLE invoices (id TEXT PRIMARY KEY);\n+-- rollback: DROP TABLE invoices;"
        }
      ]),
      changeGraph: graphFor({
        fileClassifications: [
          {
            file_path: "prisma/migrations/20260506000000_add_table/migration.sql",
            status: "added",
            category: "migration"
          }
        ]
      })
    });

    assert.equal(result.matches.length, 0);
  });

  it("matches auth/security changes without tests and suppresses when tests changed", () => {
    const base = {
      settings: defaultSettings,
      context: contextFor([{ file_path: "src/auth/session.ts", patch: "+export const auth = true;" }])
    };

    const noTests = evaluateTemplateRules({
      ...base,
      changeGraph: graphFor({
        fileClassifications: [
          { file_path: "src/auth/session.ts", status: "modified", category: "source" }
        ],
        highRiskPaths: [
          {
            rule_id: "hr_auth_security",
            category: "auth/security",
            risk_level: "critical",
            file_path: "src/auth/session.ts",
            reason: "Auth path changed"
          }
        ]
      })
    });
    assert.equal(noTests.matches[0]?.rule_id, "auth_security_requires_tests");

    const withTests = evaluateTemplateRules({
      ...base,
      changeGraph: graphFor({
        fileClassifications: [
          { file_path: "src/auth/session.ts", status: "modified", category: "source" },
          { file_path: "src/auth/session.spec.ts", status: "modified", category: "test" }
        ],
        highRiskPaths: [
          {
            rule_id: "hr_auth_security",
            category: "auth/security",
            risk_level: "critical",
            file_path: "src/auth/session.ts",
            reason: "Auth path changed"
          }
        ]
      })
    });
    assert.equal(withTests.matches.length, 0);
  });

  it("uses repo risk_paths for auth/security test requirements", () => {
    const result = evaluateTemplateRules({
      settings: {
        ...defaultSettings,
        risk_paths: [
          {
            id: "risk_auth",
            name: "Auth/Security",
            patterns: ["src/session/**"],
            severity: "critical",
            enabled: true
          }
        ]
      },
      context: contextFor([
        { file_path: "src/session/token-store.ts", patch: "+export const token = true;" }
      ]),
      changeGraph: graphFor({
        fileClassifications: [
          {
            file_path: "src/session/token-store.ts",
            status: "modified",
            category: "source"
          }
        ],
        highRiskPaths: []
      })
    });

    assert.equal(result.matches[0]?.rule_id, "auth_security_requires_tests");
    assert.equal(result.matches[0]?.file_path, "src/session/token-store.ts");
  });

  it("matches package manifests without lockfile changes", () => {
    const result = evaluateTemplateRules({
      settings: defaultSettings,
      context: contextFor([{ file_path: "package.json", patch: "+\"left-pad\": \"1.3.0\"" }]),
      changeGraph: graphFor({
        fileClassifications: [
          { file_path: "package.json", status: "modified", category: "dependency" }
        ]
      })
    });

    assert.equal(result.matches[0]?.rule_id, "dependency_manifest_requires_lockfile");
  });

  it("matches CI/deploy changes without successful checks", () => {
    const result = evaluateTemplateRules({
      settings: defaultSettings,
      context: contextFor([{ file_path: ".github/workflows/ci.yml", patch: "+name: ci" }]),
      changeGraph: graphFor({
        fileClassifications: [
          { file_path: ".github/workflows/ci.yml", status: "modified", category: "ci" }
        ],
        highRiskPaths: [
          {
            rule_id: "hr_ci_deploy",
            category: "ci/deploy",
            risk_level: "medium",
            file_path: ".github/workflows/ci.yml",
            reason: "CI changed"
          }
        ],
        verifiedChecks: []
      })
    });

    assert.equal(result.matches[0]?.rule_id, "ci_deploy_change_requires_successful_check");
    assert.equal(
      applyTemplateRuleRecommendationFloor("needs_fix", result.matches),
      "needs_fix"
    );
    assert.equal(
      applyTemplateRuleRecommendationFloor("blocker", result.matches),
      "blocker"
    );
  });
});

function contextFor(
  diffChunks: Array<{ file_path: string; patch: string }>
): PullRequestContextRecord {
  return {
    id: "ctx_1",
    organizationId: "org_acme",
    repositoryId: "repo_1",
    pullRequestId: "pr_1",
    analysisJobId: "job_1",
    headSha: "head456",
    baseSha: "base123",
    contextVersion: "pr_context_v1",
    prMetadata: { title: "Test PR", description: "" },
    changedFiles: diffChunks.map((chunk) => ({
      filename: chunk.file_path,
      status: "modified"
    })),
    diffChunks,
    checkRuns: [],
    commitStatuses: [],
    unverifiedAreas: [],
    fetchErrors: [],
    codeowners: null,
    isComplete: true,
    fetchedAt: new Date("2026-05-06T01:00:00Z")
  };
}

function graphFor(input: {
  fileClassifications?: any[];
  highRiskPaths?: any[];
  verifiedChecks?: any[];
}) {
  return {
    version: CHANGEGRAPH_LITE_VERSION,
    file_classifications: input.fileClassifications ?? [],
    dependency_edges: [],
    test_mappings: [],
    high_risk_paths: input.highRiskPaths ?? [],
    verified_checks: input.verifiedChecks ?? [],
    unverified_areas: [],
    risk_signals: [],
    test_signals: [],
    owners: [],
    generated_at: "2026-05-06T01:00:00.000Z"
  };
}
