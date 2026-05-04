import { AnalysisJobStatus } from "@shipguard/shared";
import { GitHubPrContext } from "../github/github-pr-context-client";

export interface WorkerAnalysisJobRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  status: AnalysisJobStatus;
  headSha: string | null;
  retryCount: number;
  contextVersion?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
}

export interface WorkerRepositoryRecord {
  id: string;
  organizationId: string;
  githubInstallationId?: string | null;
  providerRepoId: number;
  owner: string;
  name: string;
  fullName: string;
}

export interface WorkerPullRequestRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  number: number;
  title: string;
  description?: string | null;
  state: string;
  baseBranch: string;
  headBranch: string;
  baseSha?: string | null;
  headSha?: string | null;
}

export interface WorkerInstallationRecord {
  id: string;
  providerInstallationId: number;
}

export interface AnalysisJobExecutionBundle {
  analysisJob: WorkerAnalysisJobRecord;
  repository: WorkerRepositoryRecord;
  pullRequest: WorkerPullRequestRecord;
  installation: WorkerInstallationRecord | null;
}

export interface PullRequestContextRecord extends GitHubPrContext {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  analysisJobId: string;
  headSha: string | null;
  baseSha: string | null;
  contextVersion: string;
  isComplete: boolean;
  fetchedAt: Date;
}

export interface WorkerStore {
  getAnalysisJobExecutionBundle(
    analysisJobId: string
  ): Promise<AnalysisJobExecutionBundle | null>;
  markAnalysisJobRunning(analysisJobId: string): Promise<void>;
  markAnalysisJobRetrying(
    analysisJobId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void>;
  markAnalysisJobFailed(
    analysisJobId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void>;
  markAnalysisJobSucceeded(
    analysisJobId: string,
    contextVersion: string
  ): Promise<void>;
  savePullRequestContext(context: PullRequestContextRecord): Promise<void>;
}

