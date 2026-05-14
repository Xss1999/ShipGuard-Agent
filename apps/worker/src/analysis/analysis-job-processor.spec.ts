import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PULL_REQUEST_CONTEXT_VERSION } from "@shipguard/shared";
import {
  AnalysisJobProcessor,
  MAX_ANALYSIS_JOB_ATTEMPTS
} from "./analysis-job-processor";
import { LlmAnalysisEngine } from "./llm-analysis-engine";
import { GitHubPrContextError } from "../github/github-pr-context-client";
import { DeterministicLlmGateway } from "../llm/deterministic-llm-gateway";
import { InMemoryWorkerStore } from "../testing/in-memory-worker-store";

/** GitHubPrContextClient 缺失的辅助方法 mock */
const mockGitHubExtraMethods = {
  async fetchShipguardYaml(): Promise<null> { return null; },
  async fetchCompareCommits(): Promise<{ files: never[] }> { return { files: [] }; }
};

describe("AnalysisJobProcessor", () => {
  it("stores PR context, persists a report, and marks a queued job as succeeded", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const processor = new AnalysisJobProcessor(
      store,
      {
        ...mockGitHubExtraMethods,
        async fetchPullRequestContext() {
          return {
            prMetadata: { number: 7, title: "Add monthly billing cycle" },
            changedFiles: [{ path: "src/billing.ts", status: "modified" }],
            diffChunks: [{ file_path: "src/billing.ts", patch: "@@ patch" }],
            checkRuns: [{ name: "test", status: "completed", conclusion: "success" }],
            commitStatuses: [{ context: "ci", state: "success" }],
            unverifiedAreas: [],
            fetchErrors: [],
            codeowners: null
          };
        }
      },
      new LlmAnalysisEngine(new DeterministicLlmGateway()),
      {
        async publish(input) {
          return {
            checkRunId: 1234,
            status: "completed",
            conclusion: input.conclusion
          };
        }
      }
    );

    await processor.process(store.queuePayload());

    assert.equal(store.analysisJobs[0]?.status, "succeeded");
    assert.equal(store.analysisJobs[0]?.contextVersion, PULL_REQUEST_CONTEXT_VERSION);
    assert.equal(store.contexts.length, 1);
    assert.equal(store.contexts[0]?.analysisJobId, store.analysisJobs[0]?.id);
    assert.equal(store.contexts[0]?.organizationId, store.analysisJobs[0]?.organizationId);
    assert.equal(store.contexts[0]?.isComplete, true);
    assert.equal(store.reports.length, 1);
    assert.equal(store.reports[0]?.analysisJobId, store.analysisJobs[0]?.id);
    assert.equal(store.reports[0]?.organizationId, store.analysisJobs[0]?.organizationId);
    assert.equal(store.pullRequests[0]?.latestReportId, store.reports[0]?.id);
    assert.equal(store.analysisJobs[0]?.promptVersions?.summary, "summary_v4");
    assert.equal(store.analysisJobs[0]?.modelInfo?.model, "deterministic");
    assert.equal(store.changeGraphs.length, 1);
    assert.equal(store.changeGraphs[0]?.analysisJobId, store.analysisJobs[0]?.id);
    assert.equal(store.githubCheckRuns.length, 1);
    assert.equal(store.githubCheckRuns[0]?.analysisReportId, store.reports[0]?.id);
    assert.equal(store.githubCheckRuns[0]?.checkRunId, 1234);
    assert.equal(store.githubCheckRuns[0]?.detailsUrl, "https://shipguard.local/reports/" + store.reports[0]?.id);
  });

  it("adds template rule matches to the evidence pack and raises recommendation floor", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const processor = new AnalysisJobProcessor(
      store,
      {
        ...mockGitHubExtraMethods,
        async fetchPullRequestContext() {
          return {
            prMetadata: {
              number: 7,
              title: "Add migration",
              description: "Creates invoice table"
            },
            changedFiles: [
              {
                filename: "prisma/migrations/20260506000000_add_invoice/migration.sql",
                status: "added"
              }
            ],
            diffChunks: [
              {
                file_path: "prisma/migrations/20260506000000_add_invoice/migration.sql",
                patch: "+CREATE TABLE invoices (id TEXT PRIMARY KEY);"
              }
            ],
            checkRuns: [],
            commitStatuses: [],
            unverifiedAreas: [],
            fetchErrors: [],
            codeowners: null
          };
        }
      },
      new LlmAnalysisEngine(new DeterministicLlmGateway()),
      {
        async publish(input) {
          return {
            checkRunId: 4567,
            status: "completed",
            conclusion: input.conclusion
          };
        }
      }
    );

    await processor.process(store.queuePayload());

    const report = store.reports[0];
    assert.ok(report);
    assert.equal(report.recommendation, "needs_fix");
    assert.equal(store.githubCheckRuns[0]?.conclusion, "neutral");
    assert.equal(
      report.evidencePack.template_rules?.matches[0]?.rule_id,
      "migration_rollback_required"
    );
    assert.equal(
      report.findings.some((finding) =>
        finding.title.includes("Migration rollback required")
      ),
      true
    );
  });

  it("records retrying for retryable GitHub failures", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const processor = new AnalysisJobProcessor(
      store,
      {
        ...mockGitHubExtraMethods,
        async fetchPullRequestContext() {
          throw new GitHubPrContextError(
            "github_rate_limited",
            "GitHub rate limit exceeded",
            true
          );
        }
      },
      new LlmAnalysisEngine(new DeterministicLlmGateway())
    );

    await assert.rejects(
      () => processor.process(store.queuePayload()),
      /GitHub rate limit exceeded/
    );

    assert.equal(store.analysisJobs[0]?.status, "retrying");
    assert.equal(store.analysisJobs[0]?.retryCount, 1);
    assert.equal(store.analysisJobs[0]?.errorCode, "github_rate_limited");
  });

  it("marks retryable failures as failed after the retry budget is exhausted", async () => {
    const store = InMemoryWorkerStore.withQueuedJob({
      retryCount: MAX_ANALYSIS_JOB_ATTEMPTS - 1
    });
    const processor = new AnalysisJobProcessor(
      store,
      {
        ...mockGitHubExtraMethods,
        async fetchPullRequestContext() {
          throw new GitHubPrContextError(
            "github_unavailable",
            "GitHub is unavailable",
            true
          );
        }
      },
      new LlmAnalysisEngine(new DeterministicLlmGateway())
    );

    await processor.process(store.queuePayload());

    assert.equal(store.analysisJobs[0]?.status, "failed");
    assert.equal(store.analysisJobs[0]?.retryCount, MAX_ANALYSIS_JOB_ATTEMPTS);
    assert.equal(store.analysisJobs[0]?.errorCode, "github_unavailable");
  });

  it("marks non-retryable GitHub failures as failed without throwing", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const processor = new AnalysisJobProcessor(
      store,
      {
        ...mockGitHubExtraMethods,
        async fetchPullRequestContext() {
          throw new GitHubPrContextError(
            "github_forbidden",
            "GitHub installation lacks permission",
            false
          );
        }
      },
      new LlmAnalysisEngine(new DeterministicLlmGateway())
    );

    await processor.process(store.queuePayload());

    assert.equal(store.analysisJobs[0]?.status, "failed");
    assert.equal(store.analysisJobs[0]?.retryCount, 0);
    assert.equal(store.analysisJobs[0]?.errorCode, "github_forbidden");
  });

  it("retries LLM schema failures and records the final failed state", async () => {
    const store = InMemoryWorkerStore.withQueuedJob({
      retryCount: MAX_ANALYSIS_JOB_ATTEMPTS - 1
    });
    const processor = new AnalysisJobProcessor(
      store,
      {
        ...mockGitHubExtraMethods,
        async fetchPullRequestContext() {
          return {
            prMetadata: { number: 7, title: "Add monthly billing cycle" },
            changedFiles: [{ path: "src/billing.ts", status: "modified" }],
            diffChunks: [{ file_path: "src/billing.ts", patch: "@@ patch" }],
            checkRuns: [],
            commitStatuses: [],
            unverifiedAreas: [],
            fetchErrors: [],
            codeowners: null
          };
        }
      },
      new LlmAnalysisEngine({
        async completeJson() {
          return {
            summary: "Billing change",
            risk_level: "severe",
            recommendation: "needs_fix"
          };
        }
      })
    );

    await processor.process(store.queuePayload());

    assert.equal(store.analysisJobs[0]?.status, "failed");
    assert.equal(store.analysisJobs[0]?.retryCount, MAX_ANALYSIS_JOB_ATTEMPTS);
    assert.equal(store.analysisJobs[0]?.errorCode, "llm_invalid_schema");
    assert.equal(store.reports.length, 0);
  });

  it("does not generate a report for cancelled jobs", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    store.analysisJobs[0]!.status = "cancelled";
    let githubCalled = false;
    const processor = new AnalysisJobProcessor(
      store,
      {
        ...mockGitHubExtraMethods,
        async fetchPullRequestContext() {
          githubCalled = true;
          throw new Error("should not be called");
        }
      },
      new LlmAnalysisEngine(new DeterministicLlmGateway())
    );

    await processor.process(store.queuePayload());

    assert.equal(githubCalled, false);
    assert.equal(store.reports.length, 0);
    assert.equal(store.analysisJobs[0]?.status, "cancelled");
  });

  it("records a non-retryable GitHub Check publish failure and fails the job", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const processor = new AnalysisJobProcessor(
      store,
      {
        ...mockGitHubExtraMethods,
        async fetchPullRequestContext() {
          return {
            prMetadata: { number: 7, title: "Add monthly billing cycle" },
            changedFiles: [{ path: "src/billing.ts", status: "modified" }],
            diffChunks: [{ file_path: "src/billing.ts", patch: "@@ patch" }],
            checkRuns: [],
            commitStatuses: [],
            unverifiedAreas: [],
            fetchErrors: [],
            codeowners: null
          };
        }
      },
      new LlmAnalysisEngine(new DeterministicLlmGateway()),
      {
        async publish() {
          const error = new Error("Checks permission is read-only") as Error & {
            code: string;
            retryable: boolean;
          };
          error.code = "github_check_forbidden";
          error.retryable = false;
          throw error;
        }
      }
    );

    await processor.process(store.queuePayload());

    assert.equal(store.analysisJobs[0]?.status, "failed");
    assert.equal(store.analysisJobs[0]?.errorCode, "github_check_forbidden");
    assert.equal(store.reports.length, 1);
    assert.equal(store.githubCheckRuns.length, 1);
    assert.equal(store.githubCheckRuns[0]?.status, "publish_failed");
    assert.equal(store.githubCheckRuns[0]?.publishError, "Checks permission is read-only");
  });
});
