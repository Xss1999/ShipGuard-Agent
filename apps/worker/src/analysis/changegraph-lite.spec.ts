import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildChangeGraphLite,
  classifyFiles,
  extractDependencies,
  buildTestMappings,
  matchHighRiskPaths,
  normalizeVerifiedChecks,
  buildUnverifiedAreas,
  buildRiskSignals,
  buildTestSignals,
  applyRecommendationGuardrail,
  shouldApplyGuardrail
} from "./changegraph-lite";
import {
  ChangeGraphLiteDto,
  CHANGEGRAPH_LITE_VERSION,
  FileClassificationDto
} from "@shipguard/shared";
import { PullRequestContextRecord } from "../persistence/worker-store.port";

function makeContext(overrides: Partial<PullRequestContextRecord> = {}): PullRequestContextRecord {
  return {
    id: "ctx_test",
    organizationId: "org_1",
    repositoryId: "repo_1",
    pullRequestId: "pr_1",
    analysisJobId: "job_1",
    headSha: "abc123",
    baseSha: "base456",
    contextVersion: "pr_context_v1",
    prMetadata: {},
    changedFiles: [],
    diffChunks: [],
    checkRuns: [],
    commitStatuses: [],
    unverifiedAreas: [],
    fetchErrors: [],
    codeowners: null,
    isComplete: true,
    fetchedAt: new Date(),
    ...overrides
  };
}

describe("classifyFiles", () => {
  it("classifies TypeScript source files", () => {
    const result = classifyFiles([
      { path: "src/index.ts", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "source");
    assert.equal(result[0]?.file_path, "src/index.ts");
  });

  it("classifies test files by .test.ts extension", () => {
    const result = classifyFiles([
      { path: "src/utils.test.ts", status: "added" }
    ]);
    assert.equal(result[0]?.category, "test");
  });

  it("classifies test files by .spec.ts extension", () => {
    const result = classifyFiles([
      { path: "src/utils.spec.ts", status: "added" }
    ]);
    assert.equal(result[0]?.category, "test");
  });

  it("classifies test files in __tests__ directory", () => {
    const result = classifyFiles([
      { path: "__tests__/utils.ts", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "test");
  });

  it("classifies test files in test/ directory", () => {
    const result = classifyFiles([
      { path: "test/utils.ts", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "test");
  });

  it("classifies docs files", () => {
    const result = classifyFiles([
      { path: "README.md", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "docs");
  });

  it("classifies migration files", () => {
    const result = classifyFiles([
      { path: "prisma/migrations/2026_test/migration.sql", status: "added" }
    ]);
    assert.equal(result[0]?.category, "migration");
  });

  it("classifies dependency manifests", () => {
    const result = classifyFiles([
      { path: "package.json", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "dependency");
  });

  it("classifies CI workflow files", () => {
    const result = classifyFiles([
      { path: ".github/workflows/ci.yml", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "ci");
  });

  it("classifies deploy/docker files", () => {
    const result = classifyFiles([
      { path: "Dockerfile", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "deploy");
  });

  it("classifies unknown files", () => {
    const result = classifyFiles([
      { path: "some/weird/file.xyz", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "unknown");
  });

  it("prefers test classification over source", () => {
    const result = classifyFiles([
      { path: "src/components/test/button.ts", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "test");
  });
});

describe("extractDependencies", () => {
  it("extracts ES imports from TypeScript patches", () => {
    const result = extractDependencies([
      {
        path: "src/a.ts",
        status: "modified",
        patch: '@@ -1,3 +1,5 @@\n+import { b } from "./b";\n+import type { C } from "./c";\n'
      },
      { path: "src/b.ts", status: "modified", patch: "" },
      { path: "src/c.ts", status: "modified", patch: "" }
    ]);
    assert.ok(result.length > 0);
    const hasImport = result.some((e) => e.dependency_type === "import");
    assert.ok(hasImport);
  });

  it("extracts require() calls from JS patches", () => {
    const result = extractDependencies([
      {
        path: "src/a.js",
        status: "modified",
        patch: '@@ -1 +1,2 @@\n+const b = require("./b");\n'
      },
      { path: "src/b.js", status: "modified", patch: "" }
    ]);
    assert.ok(result.length > 0);
    const hasRequire = result.some((e) => e.dependency_type === "require");
    assert.ok(hasRequire);
  });

  it("extracts dynamic import() calls", () => {
    const result = extractDependencies([
      {
        path: "src/a.ts",
        status: "modified",
        patch: '@@ -1 +1,2 @@\n+const m = await import("./lazy");\n'
      },
      { path: "src/lazy.ts", status: "added", patch: "" }
    ]);
    const hasDynamic = result.some((e) => e.dependency_type === "dynamic_import");
    assert.ok(hasDynamic);
  });

  it("extracts Python imports from py patches", () => {
    const result = extractDependencies([
      {
        path: "src/a.py",
        status: "modified",
        patch: '@@ -1 +1,2 @@\n+from .b import helper\n'
      },
      { path: "src/b.py", status: "modified", patch: "" }
    ]);
    const hasPy = result.some((e) => e.dependency_type === "python_from");
    assert.ok(hasPy);
  });

  it("extracts YAML workflow uses: from patches", () => {
    const result = extractDependencies([
      {
        path: ".github/workflows/ci.yml",
        status: "modified",
        patch: '@@ -5,3 +5,3 @@\n+    uses: ./deploy/action\n'
      },
      { path: "deploy/action", status: "modified", patch: "" }
    ]);
    const hasYaml = result.some((e) => e.dependency_type === "yaml_uses");
    assert.ok(hasYaml);
  });

  it("ignores external/non-relative imports", () => {
    const result = extractDependencies([
      {
        path: "src/a.ts",
        status: "modified",
        patch: '@@ -1 +1,2 @@\n+import express from "express";\n'
      }
    ]);
    assert.equal(result.length, 0);
  });
});

describe("buildTestMappings", () => {
  it("matches by basename", () => {
    const classifications: FileClassificationDto[] = [
      { file_path: "src/foo.ts", status: "modified", category: "source" },
      { file_path: "src/foo.test.ts", status: "added", category: "test" }
    ];
    const result = buildTestMappings(classifications);
    const match = result.find(
      (m) => m.source_file === "src/foo.ts" && m.test_file === "src/foo.test.ts"
    );
    assert.ok(match);
    assert.equal(match?.mapping_type, "basename_match");
  });

  it("matches by __tests__ directory", () => {
    const classifications: FileClassificationDto[] = [
      { file_path: "src/bar.ts", status: "modified", category: "source" },
      { file_path: "__tests__/src/bar.test.ts", status: "added", category: "test" }
    ];
    const result = buildTestMappings(classifications);
    const match = result.find(
      (m) => m.source_file === "src/bar.ts" && m.test_file === "__tests__/src/bar.test.ts"
    );
    assert.ok(match);
  });

  it("returns empty for no matches", () => {
    const classifications: FileClassificationDto[] = [
      { file_path: "src/a.ts", status: "modified", category: "source" },
      { file_path: "src/b.test.ts", status: "added", category: "test" }
    ];
    const result = buildTestMappings(classifications);
    assert.equal(result.length, 0);
  });
});

describe("matchHighRiskPaths", () => {
  it("matches migration paths", () => {
    const result = matchHighRiskPaths([
      { path: "prisma/migrations/2026_foo/migration.sql", status: "added" }
    ]);
    assert.ok(result.length > 0);
    const match = result[0];
    assert.equal(match?.category, "migrations/db");
    assert.equal(match?.risk_level, "high");
  });

  it("matches auth paths", () => {
    const result = matchHighRiskPaths([
      { path: "src/auth/login.ts", status: "modified" }
    ]);
    const match = result[0];
    assert.equal(match?.category, "auth/security");
    assert.equal(match?.risk_level, "critical");
  });

  it("matches CI paths", () => {
    const result = matchHighRiskPaths([
      { path: ".github/workflows/deploy.yml", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "ci/deploy");
    assert.equal(result[0]?.risk_level, "medium");
  });

  it("matches dependency manifest (package.json)", () => {
    const result = matchHighRiskPaths([
      { path: "package.json", status: "modified" }
    ]);
    assert.equal(result[0]?.category, "dependency/config");
  });

  it("returns empty for normal source files", () => {
    const result = matchHighRiskPaths([
      { path: "src/utils.ts", status: "modified" }
    ]);
    assert.equal(result.length, 0);
  });

  it("matches prisma/schema.prisma as dependency/config", () => {
    const result = matchHighRiskPaths([
      { path: "prisma/schema.prisma", status: "modified" }
    ]);
    assert.ok(result.length > 0);
    assert.equal(result[0]?.category, "dependency/config");
  });
});

describe("normalizeVerifiedChecks", () => {
  it("normalizes check runs", () => {
    const ctx = makeContext({
      checkRuns: [
        { name: "CI", conclusion: "success" },
        { name: "Lint", conclusion: "failure" }
      ]
    });
    const result = normalizeVerifiedChecks(ctx);
    assert.ok(result.length > 0);
    assert.equal(result[0]?.source, "check_run");
    assert.equal(result[0]?.name, "CI");
    assert.equal(result[0]?.conclusion, "success");
  });

  it("normalizes commit statuses", () => {
    const ctx = makeContext({
      commitStatuses: [{ context: "ci/build", state: "success" }]
    });
    const result = normalizeVerifiedChecks(ctx);
    assert.equal(result[0]?.source, "commit_status");
  });

  it("uses status as fallback for missing conclusion", () => {
    const ctx = makeContext({
      checkRuns: [{ name: "CI", status: "completed" }]
    });
    const result = normalizeVerifiedChecks(ctx);
    assert.equal(result[0]?.conclusion, "completed");
  });
});

describe("buildUnverifiedAreas", () => {
  it("includes files without patches", () => {
    const result = buildUnverifiedAreas(
      [{ path: "src/large.ts", status: "modified" }],
      []
    );
    assert.equal(result[0]?.type, "missing_patch");
  });

  it("preserves existing unverified areas", () => {
    const result = buildUnverifiedAreas(
      [],
      [{ type: "no_ci", file_path: "src/x.ts", reason: "No CI coverage" }]
    );
    assert.equal(result[0]?.type, "no_ci");
  });
});

describe("buildRiskSignals", () => {
  it("generates high_risk_path_changed signal", () => {
    const classifications: FileClassificationDto[] = [
      { file_path: "src/auth/login.ts", status: "modified", category: "source" }
    ];
    const highRiskPaths = matchHighRiskPaths([
      { path: "src/auth/login.ts", status: "modified" }
    ]);
    const result = buildRiskSignals(classifications, highRiskPaths, [], [
      { path: "src/auth/login.ts", status: "modified" }
    ]);
    const hr = result.find((s) => s.signal === "high_risk_path_changed");
    assert.ok(hr);
  });

  it("generates no_related_test_changed signal", () => {
    const classifications: FileClassificationDto[] = [
      { file_path: "src/foo.ts", status: "modified", category: "source" }
    ];
    const result = buildRiskSignals(classifications, [], [], [
      { path: "src/foo.ts", status: "modified" }
    ]);
    const nt = result.find((s) => s.signal === "no_related_test_changed");
    assert.ok(nt);
  });

  it("generates dependency_manifest_changed signal", () => {
    const classifications: FileClassificationDto[] = [
      { file_path: "package.json", status: "modified", category: "dependency" }
    ];
    const result = buildRiskSignals(classifications, [], [], [
      { path: "package.json", status: "modified" }
    ]);
    const dm = result.find((s) => s.signal === "dependency_manifest_changed");
    assert.ok(dm);
  });

  it("generates many_modules_changed signal for 5+ dirs", () => {
    const files = [
      { path: "a/a.ts", status: "modified" },
      { path: "b/b.ts", status: "modified" },
      { path: "c/c.ts", status: "modified" },
      { path: "d/d.ts", status: "modified" },
      { path: "e/e.ts", status: "modified" }
    ];
    const classifications = files.map((f) => ({
      file_path: f.path,
      status: f.status,
      category: "source" as const
    }));
    const result = buildRiskSignals(classifications, [], [], files);
    const mc = result.find((s) => s.signal === "many_modules_changed");
    assert.ok(mc);
  });
});

describe("buildTestSignals", () => {
  it("generates source_without_test signal", () => {
    const classifications: FileClassificationDto[] = [
      { file_path: "src/untested.ts", status: "modified", category: "source" }
    ];
    const result = buildTestSignals(classifications, []);
    const swt = result.find((s) => s.signal === "source_without_test");
    assert.ok(swt);
    assert.equal(swt?.test_file, null);
  });

  it("generates test_covers_source signal", () => {
    const classifications: FileClassificationDto[] = [
      { file_path: "src/foo.ts", status: "modified", category: "source" },
      { file_path: "src/foo.test.ts", status: "modified", category: "test" }
    ];
    const mappings = buildTestMappings(classifications);
    const result = buildTestSignals(classifications, mappings);
    const tcs = result.find((s) => s.signal === "test_covers_source");
    assert.ok(tcs);
  });
});

describe("applyRecommendationGuardrail", () => {
  it("upgrades safe_to_merge to merge_with_caution", () => {
    assert.equal(applyRecommendationGuardrail("safe_to_merge"), "merge_with_caution");
  });

  it("keeps merge_with_caution unchanged", () => {
    assert.equal(applyRecommendationGuardrail("merge_with_caution"), "merge_with_caution");
  });

  it("keeps needs_fix unchanged", () => {
    assert.equal(applyRecommendationGuardrail("needs_fix"), "needs_fix");
  });

  it("keeps blocker unchanged (never auto-escalate)", () => {
    assert.equal(applyRecommendationGuardrail("blocker"), "blocker");
  });
});

describe("shouldApplyGuardrail", () => {
  function makeCg(overrides: Partial<ChangeGraphLiteDto> = {}): ChangeGraphLiteDto {
    return {
      version: CHANGEGRAPH_LITE_VERSION,
      file_classifications: [],
      dependency_edges: [],
      test_mappings: [],
      high_risk_paths: [],
      verified_checks: [],
      unverified_areas: [],
      risk_signals: [],
      test_signals: [],
      owners: [],
      generated_at: new Date().toISOString(),
      ...overrides
    };
  }

  it("returns true when high-risk, no tests, no CI success", () => {
    const cg = makeCg({
      high_risk_paths: [
        {
          rule_id: "hr_auth_security",
          category: "auth/security",
          risk_level: "critical",
          file_path: "src/auth/login.ts",
          reason: "auth change"
        }
      ]
    });
    assert.equal(shouldApplyGuardrail(cg, []), true);
  });

  it("returns false when test files are present", () => {
    const cg = makeCg({
      file_classifications: [
        { file_path: "src/auth.test.ts", status: "modified", category: "test" }
      ],
      high_risk_paths: [
        {
          rule_id: "hr_auth_security",
          category: "auth/security",
          risk_level: "critical",
          file_path: "src/auth/login.ts",
          reason: "auth change"
        }
      ]
    });
    assert.equal(shouldApplyGuardrail(cg, []), false);
  });

  it("returns false when CI has success signal", () => {
    const cg = makeCg({
      high_risk_paths: [
        {
          rule_id: "hr_auth_security",
          category: "auth/security",
          risk_level: "critical",
          file_path: "src/auth/login.ts",
          reason: "auth change"
        }
      ]
    });
    assert.equal(
      shouldApplyGuardrail(cg, [
        { name: "CI", conclusion: "success", source: "check_run" }
      ]),
      false
    );
  });

  it("returns false when no high-risk paths", () => {
    const cg = makeCg();
    assert.equal(shouldApplyGuardrail(cg, []), false);
  });
});

describe("buildChangeGraphLite", () => {
  it("produces full ChangeGraph from context", () => {
    const ctx = makeContext({
      changedFiles: [
        { filename: "src/index.ts", status: "modified", patch: 'import "./utils"' },
        { filename: "src/index.test.ts", status: "added", patch: 'import { main } from "./index"' },
        { filename: ".github/workflows/ci.yml", status: "modified", patch: "uses: ./deploy/action\n" }
      ],
      checkRuns: [
        { name: "CI", conclusion: "success" }
      ],
      unverifiedAreas: [
        { type: "no_diff", file_path: "src/big.ts" }
      ]
    });

    const result = buildChangeGraphLite(ctx);

    assert.equal(result.version, "changegraph_lite_v1");
    assert.ok(result.file_classifications.length > 0);
    assert.ok(result.high_risk_paths.length > 0);
    assert.ok(result.verified_checks.length > 0);
    assert.ok(typeof result.generated_at === "string");
  });

  it("reads patches from diffChunks using real GitHub mapper shape", () => {
    const ctx = makeContext({
      changedFiles: [
        { filename: "src/index.ts", status: "modified", patch_present: true },
        { filename: "src/utils.ts", status: "modified", patch_present: true },
        { filename: "src/binary.bin", status: "modified", patch_present: false }
      ],
      diffChunks: [
        { file_path: "src/index.ts", patch: '@@ -1 +1,2 @@\n+import { helper } from "./utils";\n' },
        { file_path: "src/utils.ts", patch: '@@ -1 +1 @@\n-export const OLD = 1;\n+export const helper = 2;\n' }
      ],
      checkRuns: []
    });

    const result = buildChangeGraphLite(ctx);

    // Dependency edge should be found from the diffChunks patch
    const importEdge = result.dependency_edges.find(
      (e) => e.dependency_type === "import"
    );
    assert.ok(importEdge, "should extract import from diffChunks patch");

    // src/binary.bin has patch_present: false and no diffChunks entry = missing_patch
    const missingPatch = result.unverified_areas.find(
      (a) => a.file_path === "src/binary.bin"
    );
    assert.ok(missingPatch, "should flag missing_patch for files without patch");

    // src/index.ts has patch in diffChunks, should NOT be missing_patch
    const falseMissing = result.unverified_areas.find(
      (a) => a.file_path === "src/index.ts"
    );
    assert.equal(falseMissing, undefined);
  });
});
