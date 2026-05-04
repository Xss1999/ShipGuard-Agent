import {
  AnalysisJobQueuePayload,
  PULL_REQUEST_CONTEXT_VERSION
} from "@shipguard/shared";
import { createHash } from "node:crypto";
import {
  GitHubPrContextClient,
  GitHubPrContextError,
  toGitHubPrContextError
} from "../github/github-pr-context-client";
import {
  LlmAnalysisEngine,
  LlmAnalysisError,
  toLlmAnalysisError
} from "./llm-analysis-engine";
import { WorkerStore } from "../persistence/worker-store.port";

export const MAX_ANALYSIS_JOB_ATTEMPTS = 3;

export class AnalysisJobProcessor {
  constructor(
    private readonly store: WorkerStore,
    private readonly github: GitHubPrContextClient,
    private readonly analysisEngine: LlmAnalysisEngine
  ) {}

  async process(payload: AnalysisJobQueuePayload): Promise<void> {
    const bundle = await this.store.getAnalysisJobExecutionBundle(
      payload.analysis_job_id
    );
    if (!bundle) {
      throw new Error(`Analysis job not found: ${payload.analysis_job_id}`);
    }

    if (bundle.analysisJob.status === "cancelled") {
      return;
    }

    await this.store.markAnalysisJobRunning(bundle.analysisJob.id);

    try {
      if (!bundle.installation) {
        throw new GitHubPrContextError(
          "github_installation_missing",
          "Repository is not linked to a GitHub installation",
          false
        );
      }

      const context = await this.github.fetchPullRequestContext({
        installationId: bundle.installation.providerInstallationId,
        owner: bundle.repository.owner,
        repo: bundle.repository.name,
        pullNumber: bundle.pullRequest.number,
        headSha: bundle.analysisJob.headSha
      });

      const contextRecord = {
        id: contextId(bundle.analysisJob.id),
        organizationId: bundle.analysisJob.organizationId,
        repositoryId: bundle.analysisJob.repositoryId,
        pullRequestId: bundle.analysisJob.pullRequestId,
        analysisJobId: bundle.analysisJob.id,
        headSha: bundle.analysisJob.headSha,
        baseSha: bundle.pullRequest.baseSha ?? null,
        contextVersion: PULL_REQUEST_CONTEXT_VERSION,
        prMetadata: context.prMetadata,
        changedFiles: context.changedFiles,
        diffChunks: context.diffChunks,
        checkRuns: context.checkRuns,
        commitStatuses: context.commitStatuses,
        unverifiedAreas: context.unverifiedAreas,
        fetchErrors: context.fetchErrors,
        isComplete: true,
        fetchedAt: new Date()
      };
      await this.store.savePullRequestContext(contextRecord);

      const analysisReport = await this.analysisEngine.analyze(
        bundle,
        contextRecord
      );
      await this.store.saveAnalysisReport(analysisReport);
      await this.store.markAnalysisJobSucceeded(
        bundle.analysisJob.id,
        PULL_REQUEST_CONTEXT_VERSION,
        analysisReport.promptVersions,
        analysisReport.modelInfo
      );
    } catch (error) {
      const contextError = toAnalysisProcessingError(error);
      const nextRetryCount = bundle.analysisJob.retryCount + 1;
      if (
        contextError.retryable &&
        nextRetryCount < MAX_ANALYSIS_JOB_ATTEMPTS
      ) {
        await this.store.markAnalysisJobRetrying(
          bundle.analysisJob.id,
          contextError.code,
          contextError.message
        );
        throw contextError;
      }

      if (contextError.retryable) {
        await this.store.markAnalysisJobRetrying(
          bundle.analysisJob.id,
          contextError.code,
          contextError.message
        );
      }
      await this.store.markAnalysisJobFailed(
        bundle.analysisJob.id,
        contextError.code,
        contextError.message
      );
    }
  }
}

function toAnalysisProcessingError(
  error: unknown
): GitHubPrContextError | LlmAnalysisError {
  if (error instanceof LlmAnalysisError) {
    return error;
  }
  if (error instanceof GitHubPrContextError) {
    return error;
  }

  const maybeStatus =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number";
  if (maybeStatus) {
    return toGitHubPrContextError(error);
  }

  return toLlmAnalysisError(error);
}

function contextId(analysisJobId: string): string {
  return `ctx_${createHash("sha256")
    .update(analysisJobId)
    .digest("hex")
    .slice(0, 24)}`;
}
