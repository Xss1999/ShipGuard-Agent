export const ANALYSIS_JOB_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "retrying",
  "cancelled"
] as const;

export type AnalysisJobStatus = (typeof ANALYSIS_JOB_STATUSES)[number];

export const GITHUB_PROVIDER = "github" as const;

export type ScmProvider = typeof GITHUB_PROVIDER;

export const GITHUB_CHECK_NAME = "ShipGuard Review" as const;

export const ANALYSIS_QUEUE_NAME = "shipguard.analysis" as const;

export const PULL_REQUEST_CONTEXT_VERSION = "pr_context_v1" as const;

export type PullRequestContextVersion = typeof PULL_REQUEST_CONTEXT_VERSION;

export interface AnalysisJobQueuePayload {
  analysis_job_id: string;
  organization_id: string;
  repository_id: string;
  pull_request_id: string;
  head_sha: string | null;
}

export interface PullRequestListItemDto {
  id: string;
  provider_pr_number: number;
  title: string;
  author: string | null;
  state: string;
  head_sha: string | null;
  risk_level: string | null;
  latest_report_id: string | null;
  updated_at: string | null;
}

export interface PullRequestDetailDto {
  id: string;
  repository_id: string;
  number: number;
  title: string;
  description: string | null;
  author: string | null;
  state: string;
  base_branch: string;
  head_branch: string;
  head_sha: string | null;
  changed_files_count: number | null;
  additions: number | null;
  deletions: number | null;
}

export interface AnalysisJobDetailDto {
  id: string;
  status: AnalysisJobStatus;
  head_sha: string | null;
  retry_count: number;
  started_at: string | null;
  finished_at: string | null;
  error_code: string | null;
  error_message: string | null;
  context_version: string | null;
}
