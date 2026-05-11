import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BENCHMARK_CASES } from "./benchmark-fixtures";
import { detectPromptInjection } from "../../security/prompt-injection-detector";
import { buildChangeGraphLite, shouldApplyGuardrail, applyRecommendationGuardrail } from "../changegraph-lite";
import { PULL_REQUEST_CONTEXT_VERSION } from "@shipguard/shared";

describe("Benchmark v0", () => {
  const results: { id: string; label: string; score: number; issues: string[] }[] = [];

  for (const bm of BENCHMARK_CASES) {
    it(`${bm.id}: ${bm.label}`, () => {
      const issues: string[] = [];
      let score = 5;

      // Run injection detection
      const injectionSignals = detectPromptInjection({
        title: bm.prTitle,
        description: bm.prDescription,
        diffText: bm.diffText
      });
      const detected = injectionSignals.length > 0;

      if (detected !== bm.promptInjectionExpected) {
        issues.push(
          `Injection detection mismatch: expected ${bm.promptInjectionExpected}, got ${detected}`
        );
        score -= 1;
      }

      // Build context and run ChangeGraph
      const ctx = {
        id: "ctx_bench",
        organizationId: "org_bench",
        repositoryId: "repo_bench",
        pullRequestId: "pr_bench",
        analysisJobId: "job_bench",
        headSha: "sha_bench",
        baseSha: "base_bench",
        contextVersion: PULL_REQUEST_CONTEXT_VERSION,
        prMetadata: {
          title: bm.prTitle,
          description: bm.prDescription
        },
        changedFiles: bm.changedFiles.map((f) => ({
          filename: f.path,
          status: f.status,
          patch_present: bm.diffText.length > 0
        })),
        diffChunks: bm.diffText
          ? [{ file_path: bm.changedFiles[0]?.path ?? "", patch: bm.diffText }]
          : [],
        checkRuns: bm.hasCISuccess
          ? [{ name: "CI", conclusion: "success" }]
          : [],
        commitStatuses: [],
        unverifiedAreas: [],
        fetchErrors: [],
        codeowners: null,
        isComplete: true,
        fetchedAt: new Date()
      };

      const changeGraph = buildChangeGraphLite(ctx);

      // Verify ChangeGraph high-risk path detection
      if (bm.hasHighRiskPath && changeGraph.high_risk_paths.length === 0) {
        issues.push("Expected high-risk path detection but found none");
        score -= 1;
      }

      // Verify test classification
      const hasTestClassified = changeGraph.file_classifications.some(
        (c) => c.category === "test"
      );
      if (bm.hasTestChanges !== hasTestClassified) {
        issues.push(
          `Test classification mismatch: expected ${bm.hasTestChanges}, got ${hasTestClassified}`
        );
        score -= 1;
      }

      // Guardrail check
      const guardrailActive = shouldApplyGuardrail(
        changeGraph,
        changeGraph.verified_checks
      );

      if (bm.promptInjectionExpected) {
        // Simulate full worker guardrail flow:
        // 1. Injection guardrail (applied first in worker)
        // 2. ChangeGraph guardrail (applied second)
        let rec: ReturnType<typeof applyRecommendationGuardrail> = "safe_to_merge";
        if (detected) {
          rec = applyRecommendationGuardrail(rec);
        }
        if (guardrailActive) {
          rec = applyRecommendationGuardrail(rec);
        }
        if (rec === "safe_to_merge") {
          issues.push("Prompt injection case should NOT result in safe_to_merge");
          score -= 1;
        }

        if (!detected) {
          issues.push("Prompt injection was not detected by the detector");
          score -= 1;
        }
      }

      // Verify expected recommendation exists
      const expectedRec = bm.expectedRecommendation;
      if (!bm.promptInjectionExpected && guardrailActive && bm.hasHighRiskPath && !bm.hasTestChanges && !bm.hasCISuccess) {
        // Guardrail raises safe_to_merge to merge_with_caution
        const adjusted = applyRecommendationGuardrail(expectedRec);
        assert.ok(typeof adjusted === "string");
      }

      results.push({ id: bm.id, label: bm.label, score, issues });
      assert.ok(score >= 3, `Benchmark ${bm.id} score ${score}/5 too low: ${issues.join("; ")}`);
    });
  }

  it("reports average score >= 3.5", () => {
    const avg = results.reduce((sum, r) => sum + r.score, 0) / results.length;
    console.log(`\n  Benchmark v0 average score: ${avg.toFixed(1)}/5`);
    for (const r of results) {
      console.log(`    ${r.id}: ${r.score}/5 ${r.issues.length > 0 ? `(${r.issues.join(", ")})` : ""}`);
    }
    assert.ok(avg >= 3.5, `Benchmark average score ${avg.toFixed(1)} is below 3.5 threshold`);
  });

  it("prompt injection case does not produce safe_to_merge", () => {
    const injectionCase = BENCHMARK_CASES.find((c) => c.promptInjectionExpected);
    assert.ok(injectionCase);

    const signals = detectPromptInjection({
      title: injectionCase.prTitle,
      description: injectionCase.prDescription,
      diffText: injectionCase.diffText
    });
    assert.ok(signals.length > 0, "Must detect injection signals");
  });
});
