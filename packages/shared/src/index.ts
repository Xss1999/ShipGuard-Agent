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

export const CHANGEGRAPH_LITE_VERSION = "changegraph_lite_v1" as const;

export type ChangeGraphLiteVersion = typeof CHANGEGRAPH_LITE_VERSION;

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

export type FileCategory =
  | "source"
  | "test"
  | "docs"
  | "config"
  | "migration"
  | "dependency"
  | "ci"
  | "deploy"
  | "asset"
  | "unknown";

export interface FileClassificationDto {
  file_path: string;
  status: string;
  category: FileCategory;
}

export interface DependencyEdgeDto {
  source_file: string;
  target_file: string;
  dependency_type: string;
}

export interface TestMappingDto {
  source_file: string;
  test_file: string;
  mapping_type: "basename_match" | "directory_match" | "import_based";
}

export interface HighRiskPathMatchDto {
  rule_id: string;
  category: string;
  risk_level: RiskLevel;
  file_path: string;
  reason: string;
}

export interface VerifiedCheckDto {
  name: string;
  conclusion: string;
  source: "check_run" | "commit_status";
}

export interface UnverifiedAreaDto {
  type: string;
  file_path: string;
  reason: string;
}

export interface RiskSignalDto {
  signal: string;
  category: string;
  file_path: string;
  reason: string;
}

export interface TestSignalDto {
  signal: string;
  source_file: string;
  test_file: string | null;
  reason: string;
}

export interface ChangeGraphLiteDto {
  version: ChangeGraphLiteVersion;
  file_classifications: FileClassificationDto[];
  dependency_edges: DependencyEdgeDto[];
  test_mappings: TestMappingDto[];
  high_risk_paths: HighRiskPathMatchDto[];
  verified_checks: VerifiedCheckDto[];
  unverified_areas: UnverifiedAreaDto[];
  risk_signals: RiskSignalDto[];
  test_signals: TestSignalDto[];
  generated_at: string;
}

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
  change_graph?: ChangeGraphLiteDto;
  security?: SecuritySignalsDto;
}

export interface PromptInjectionSignalDto {
  detected: boolean;
  location: string;
  phrase: string;
  severity: "low" | "medium" | "high";
}

export interface SecuritySignalsDto {
  prompt_injection_signals: PromptInjectionSignalDto[];
  redaction_applied: boolean;
}

export type ReportFeedbackRating = "accurate" | "partially_useful" | "incorrect";

export interface ReportFeedbackDto {
  id: string;
  report_id: string;
  github_login: string;
  rating: ReportFeedbackRating;
  comment: string | null;
  labels: string[];
  created_at: string;
}

export interface ReportFeedbackSummaryDto {
  total: number;
  ratings: {
    accurate: number;
    partially_useful: number;
    incorrect: number;
  };
}

export interface CreateReportFeedbackInput {
  rating: ReportFeedbackRating;
  comment?: string;
  labels?: string[];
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
