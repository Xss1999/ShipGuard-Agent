import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EVIDENCE_PACK_VERSION,
  PULL_REQUEST_CONTEXT_VERSION
} from "@shipguard/shared";
import {
  buildEvidencePackV1,
  composeAnalysisReport,
  EvidencePackValidationError
} from "./evidence-pack";
import { InMemoryWorkerStore } from "../testing/in-memory-worker-store";

describe("Evidence Pack v1", () => {
  it("maps PR context into a tenant-scoped evidence pack", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const bundle = await store.getAnalysisJobExecutionBundle(
      store.analysisJobs[0]?.id ?? ""
    );
    assert.ok(bundle);

    const evidencePack = buildEvidencePackV1(bundle, {
      id: "ctx_job",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_7_head456",
      headSha: "head456",
      baseSha: "base123",
      contextVersion: PULL_REQUEST_CONTEXT_VERSION,
      prMetadata: { number: 7, title: "Add monthly billing cycle" },
      changedFiles: [{ path: "src/billing.ts", status: "modified" }],
      diffChunks: [
        {
          file_path: "src/billing.ts",
          patch: "@@ -1 +1\n+monthly billing"
        }
      ],
      checkRuns: [{ name: "test", status: "completed", conclusion: "success" }],
      commitStatuses: [{ context: "ci", state: "success" }],
      unverifiedAreas: [{ type: "missing_patch", file_path: "bin/app" }],
      fetchErrors: [],
      codeowners: null,
      isComplete: true,
      fetchedAt: new Date("2026-05-04T01:00:00Z")
    });

    assert.equal(evidencePack.version, EVIDENCE_PACK_VERSION);
    assert.equal(evidencePack.organization_id, "org_acme");
    assert.equal(evidencePack.repository.full_name, "acme/billing-service");
    assert.equal(evidencePack.pull_request.number, 7);
    assert.equal(evidencePack.context.context_version, PULL_REQUEST_CONTEXT_VERSION);
    assert.equal(evidencePack.files.changed_files.length, 1);
    assert.equal(evidencePack.files.diff_chunks.length, 1);
    assert.equal(evidencePack.ci.check_runs.length, 1);
    assert.equal(evidencePack.unverified_areas.length, 1);
  });

  it("rejects malformed LLM report fields before persistence", () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const evidencePack = {
      version: EVIDENCE_PACK_VERSION,
      organization_id: "org_acme",
      repository: {
        id: "repo_1001",
        full_name: "acme/billing-service",
        default_branch: "main"
      },
      pull_request: {
        id: "pr_7",
        number: 7,
        title: "Add monthly billing cycle",
        base_branch: "main",
        head_branch: "feature/billing-cycle",
        base_sha: "base123",
        head_sha: "head456"
      },
      context: {
        context_version: PULL_REQUEST_CONTEXT_VERSION,
        fetched_at: "2026-05-04T01:00:00.000Z",
        is_complete: true
      },
      files: {
        changed_files: [],
        diff_chunks: []
      },
      ci: {
        check_runs: [],
        commit_statuses: []
      },
      unverified_areas: [],
      fetch_errors: [],
      uncertainty_notes: [],
      codeowners: null
    };

    assert.throws(
      () =>
        composeAnalysisReport({
          analysisJob: store.analysisJobs[0],
          evidencePack,
          summaryOutput: {
            summary: "Billing change",
            risk_level: "severe",
            recommendation: "needs_fix"
          },
          riskOutput: { findings: [] },
          missingTestsOutput: { missing_tests: [] },
          promptVersions: { summary: "summary_v1" },
          modelInfo: { provider: "mock", model: "deterministic" },
          rawOutputs: {}
        }),
      EvidencePackValidationError
    );
  });
});
