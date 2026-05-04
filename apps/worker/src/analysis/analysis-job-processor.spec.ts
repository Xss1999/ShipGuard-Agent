import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PULL_REQUEST_CONTEXT_VERSION } from "@shipguard/shared";
import {
  AnalysisJobProcessor,
  MAX_ANALYSIS_JOB_ATTEMPTS
} from "./analysis-job-processor";
import { GitHubPrContextError } from "../github/github-pr-context-client";
import { InMemoryWorkerStore } from "../testing/in-memory-worker-store";

describe("AnalysisJobProcessor", () => {
  it("stores PR context and marks a queued job as succeeded", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const processor = new AnalysisJobProcessor(store, {
      async fetchPullRequestContext() {
        return {
          prMetadata: { number: 7, title: "Add monthly billing cycle" },
          changedFiles: [{ path: "src/billing.ts", status: "modified" }],
          diffChunks: [{ file_path: "src/billing.ts", patch: "@@ patch" }],
          checkRuns: [{ name: "test", status: "completed", conclusion: "success" }],
          commitStatuses: [{ context: "ci", state: "success" }],
          unverifiedAreas: [],
          fetchErrors: []
        };
      }
    });

    await processor.process(store.queuePayload());

    assert.equal(store.analysisJobs[0]?.status, "succeeded");
    assert.equal(store.analysisJobs[0]?.contextVersion, PULL_REQUEST_CONTEXT_VERSION);
    assert.equal(store.contexts.length, 1);
    assert.equal(store.contexts[0]?.analysisJobId, store.analysisJobs[0]?.id);
    assert.equal(store.contexts[0]?.organizationId, store.analysisJobs[0]?.organizationId);
    assert.equal(store.contexts[0]?.isComplete, true);
  });

  it("records retrying for retryable GitHub failures", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const processor = new AnalysisJobProcessor(store, {
      async fetchPullRequestContext() {
        throw new GitHubPrContextError(
          "github_rate_limited",
          "GitHub rate limit exceeded",
          true
        );
      }
    });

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
    const processor = new AnalysisJobProcessor(store, {
      async fetchPullRequestContext() {
        throw new GitHubPrContextError(
          "github_unavailable",
          "GitHub is unavailable",
          true
        );
      }
    });

    await processor.process(store.queuePayload());

    assert.equal(store.analysisJobs[0]?.status, "failed");
    assert.equal(store.analysisJobs[0]?.retryCount, MAX_ANALYSIS_JOB_ATTEMPTS);
    assert.equal(store.analysisJobs[0]?.errorCode, "github_unavailable");
  });

  it("marks non-retryable GitHub failures as failed without throwing", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const processor = new AnalysisJobProcessor(store, {
      async fetchPullRequestContext() {
        throw new GitHubPrContextError(
          "github_forbidden",
          "GitHub installation lacks permission",
          false
        );
      }
    });

    await processor.process(store.queuePayload());

    assert.equal(store.analysisJobs[0]?.status, "failed");
    assert.equal(store.analysisJobs[0]?.retryCount, 0);
    assert.equal(store.analysisJobs[0]?.errorCode, "github_forbidden");
  });
});

