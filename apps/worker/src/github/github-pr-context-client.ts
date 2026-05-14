export interface GitHubPrContextRequest {
  installationId: number;
  owner: string;
  repo: string;
  pullNumber: number;
  headSha: string | null;
}

import { CodeownersRuleDto } from "@shipguard/shared";

export interface GitHubPrContext {
  prMetadata: Record<string, unknown>;
  changedFiles: Record<string, unknown>[];
  diffChunks: Record<string, unknown>[];
  checkRuns: Record<string, unknown>[];
  commitStatuses: Record<string, unknown>[];
  unverifiedAreas: Record<string, unknown>[];
  fetchErrors: Record<string, unknown>[];
  codeowners: CodeownersRuleDto[] | null;
}

export interface GitHubCompareCommitsInput {
  installationId: number;
  owner: string;
  repo: string;
  baseSha: string;
  headSha: string;
}

export interface GitHubCompareCommitsResult {
  files: Array<{ filename: string; status: string; additions: number; deletions: number }>;
}

export interface GitHubPrContextClient {
  fetchPullRequestContext(
    request: GitHubPrContextRequest
  ): Promise<GitHubPrContext>;
  fetchShipguardYaml(owner: string, repo: string, ref: string): Promise<string | null>;
  fetchCompareCommits(input: GitHubCompareCommitsInput): Promise<GitHubCompareCommitsResult>;
}

export class GitHubPrContextError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
    this.name = "GitHubPrContextError";
  }
}

export function toGitHubPrContextError(error: unknown): GitHubPrContextError {
  if (error instanceof GitHubPrContextError) {
    return error;
  }

  const status =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : null;
  const message = error instanceof Error ? error.message : "GitHub request failed";

  if (status === 429 || (status !== null && status >= 500)) {
    return new GitHubPrContextError("github_retryable_error", message, true);
  }

  if (status === 401 || status === 403) {
    return new GitHubPrContextError("github_forbidden", message, false);
  }

  if (status === 404) {
    return new GitHubPrContextError("github_not_found", message, false);
  }

  if (status !== null) {
    return new GitHubPrContextError("github_provider_error", message, false);
  }

  return new GitHubPrContextError("github_network_error", message, true);
}

