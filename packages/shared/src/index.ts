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

export const EVIDENCE_PACK_VERSION = "evidence_pack_v1" as const;

export type EvidencePackVersion = typeof EVIDENCE_PACK_VERSION;

export const RISK_LEVELS = ["low", "medium", "high", "critical"] as const;

export type RiskLevel = (typeof RISK_LEVELS)[number];

export const MERGE_RECOMMENDATIONS = [
  "safe_to_merge",
  "merge_with_caution",
  "needs_fix",
  "blocker"
] as const;

export type MergeRecommendation = (typeof MERGE_RECOMMENDATIONS)[number];

export const GITHUB_CHECK_STATUSES = [
  "queued",
  "in_progress",
  "completed",
  "publish_failed"
] as const;

export type GitHubCheckStatus = (typeof GITHUB_CHECK_STATUSES)[number];

export const GITHUB_CHECK_CONCLUSIONS = [
  "action_required",
  "cancelled",
  "failure",
  "neutral",
  "success",
  "skipped",
  "timed_out"
] as const;

export type GitHubCheckConclusion = (typeof GITHUB_CHECK_CONCLUSIONS)[number];

export interface AnalysisJobQueuePayload {
  analysis_job_id: string;
  organization_id: string;
  repository_id: string;
  pull_request_id: string;
  head_sha: string | null;
}

export interface EvidencePackDto {
  version: EvidencePackVersion;
  organization_id: string;
  repository: {
    id: string;
    full_name: string;
    default_branch: string;
  };
  pull_request: {
    id: string;
    number: number;
    title: string;
    description?: string | null;
    author?: string | null;
    state?: string;
    base_branch: string;
    head_branch: string;
    base_sha: string | null;
    head_sha: string | null;
  };
  context: {
    context_version: PullRequestContextVersion | string;
    fetched_at: string;
    is_complete: boolean;
  };
  files: {
    changed_files: Record<string, unknown>[];
    diff_chunks: Record<string, unknown>[];
  };
  ci: {
    check_runs: Record<string, unknown>[];
    commit_statuses: Record<string, unknown>[];
  };
  unverified_areas: Record<string, unknown>[];
  fetch_errors: Record<string, unknown>[];
}

export interface AnalysisFindingDto {
  severity: RiskLevel;
  title: string;
  description: string;
  file_path: string | null;
  evidence: string | null;
  recommendation: string | null;
}

export interface MissingTestDto {
  area: string;
  reason: string;
  suggested_test: string;
}

export interface AnalysisReportDto {
  id: string;
  organization_id: string;
  repository_id: string;
  pull_request_id: string;
  analysis_job_id: string;
  head_sha: string | null;
  evidence_pack_version: EvidencePackVersion;
  summary: string;
  risk_level: RiskLevel;
  recommendation: MergeRecommendation;
  findings: AnalysisFindingDto[];
  missing_tests: MissingTestDto[];
  evidence_pack: EvidencePackDto | Record<string, unknown>;
  prompt_versions: Record<string, unknown>;
  model_info: Record<string, unknown>;
  validation_errors: Record<string, unknown>[];
  generated_at: string;
}

export interface GithubCheckRunDto {
  id: string;
  organization_id: string;
  repository_id: string;
  pull_request_id: string;
  analysis_job_id: string;
  analysis_report_id: string;
  head_sha: string | null;
  check_run_id: number | null;
  status: GitHubCheckStatus;
  conclusion: GitHubCheckConclusion | null;
  details_url: string;
  publish_error: string | null;
  retry_count: number;
  published_at: string | null;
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
