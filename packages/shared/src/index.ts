export * from "./schemas/evidence-pack.schema";
export { ShipguardYamlSchema, mergeYamlWithSettings } from "./config/shipguard-config-schema";
export type { ShipguardYamlConfig } from "./config/shipguard-config-schema";

// 迁移自 API 模块的类型定义
export * from "./delivery-workflow-types";
export * from "./delivery-graph-types";
export * from "./enterprise-types";
export * from "./auto-merge-types";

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
export const JIRA_PROVIDER = "jira" as const;
export const LINEAR_PROVIDER = "linear" as const;

export type ScmProvider =
  | typeof GITHUB_PROVIDER
  | typeof JIRA_PROVIDER
  | typeof LINEAR_PROVIDER;

export const GITHUB_CHECK_NAME = "ShipGuard Review" as const;

export const ANALYSIS_QUEUE_NAME = "shipguard.analysis" as const;

export const AGENT_TASK_QUEUE_NAME = "shipguard.agent_tasks" as const;

export const PULL_REQUEST_CONTEXT_VERSION = "pr_context_v1" as const;

export type PullRequestContextVersion = typeof PULL_REQUEST_CONTEXT_VERSION;

export const EVIDENCE_PACK_VERSION = "evidence_pack_v1" as const;

export type EvidencePackVersion = typeof EVIDENCE_PACK_VERSION;

export const CHANGEGRAPH_LITE_VERSION = "changegraph_lite_v1" as const;

export type ChangeGraphLiteVersion = typeof CHANGEGRAPH_LITE_VERSION;

export const TEMPLATE_RULESET_VERSION = "template_rules_v1" as const;

export type TemplateRulesetVersion = typeof TEMPLATE_RULESET_VERSION;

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
  owners: FileOwnerDto[];
  generated_at: string;
}

export const TEMPLATE_RULE_IDS = [
  "migration_rollback_required",
  "auth_security_requires_tests",
  "dependency_manifest_requires_lockfile",
  "ci_deploy_change_requires_successful_check"
] as const;

export type TemplateRuleId = (typeof TEMPLATE_RULE_IDS)[number];

export interface RepositoryRiskPathDto {
  id: string;
  name: string;
  patterns: string[];
  severity: RiskLevel;
  enabled: boolean;
}

export interface RepositorySettingsDto {
  auto_analyze_pr: boolean;
  publish_pr_comment: boolean;
  fail_check_on_high_risk: boolean;
  ruleset_version: TemplateRulesetVersion;
  enabled_template_rules: Record<TemplateRuleId, boolean>;
  risk_paths: RepositoryRiskPathDto[];
  /** 评审评论模式: check_only | inline_comments | inline_with_check */
  review_comment_mode: "check_only" | "inline_comments" | "inline_with_check";
  /** 评审评论最小严重程度: high | medium | low */
  review_comment_min_severity: "high" | "medium" | "low";
}

export interface TemplateRuleDto {
  id: TemplateRuleId;
  name: string;
  severity: RiskLevel;
  enabled: boolean;
  description: string;
  scope: Record<string, unknown>;
  source: "builtin";
  ruleset_version: TemplateRulesetVersion;
}

export interface TemplateRuleMatchDto {
  rule_id: TemplateRuleId;
  severity: RiskLevel;
  file_path: string;
  evidence: string;
  recommendation: string;
}

export interface TemplateRulesEvidenceDto {
  ruleset_version: TemplateRulesetVersion;
  enabled_rules: TemplateRuleId[];
  matches: TemplateRuleMatchDto[];
}

export const DEFAULT_ENABLED_TEMPLATE_RULES: Record<TemplateRuleId, boolean> = {
  migration_rollback_required: true,
  auth_security_requires_tests: true,
  dependency_manifest_requires_lockfile: true,
  ci_deploy_change_requires_successful_check: true
};

export const DEFAULT_REPOSITORY_SETTINGS: RepositorySettingsDto = {
  auto_analyze_pr: true,
  publish_pr_comment: false,
  fail_check_on_high_risk: false,
  ruleset_version: TEMPLATE_RULESET_VERSION,
  enabled_template_rules: { ...DEFAULT_ENABLED_TEMPLATE_RULES },
  risk_paths: [],
  review_comment_mode: "check_only" as const,
  review_comment_min_severity: "medium" as const,
};

export const BUILTIN_TEMPLATE_RULES: Omit<TemplateRuleDto, "enabled">[] = [
  {
    id: "migration_rollback_required",
    name: "Migration rollback required",
    severity: "high",
    description:
      "Database migrations must include rollback evidence or a rollback plan.",
    scope: { categories: ["migration"] },
    source: "builtin",
    ruleset_version: TEMPLATE_RULESET_VERSION
  },
  {
    id: "auth_security_requires_tests",
    name: "Auth/security changes require tests",
    severity: "high",
    description:
      "Auth, permission, middleware, or security changes must include related tests.",
    scope: { high_risk_categories: ["auth/security"] },
    source: "builtin",
    ruleset_version: TEMPLATE_RULESET_VERSION
  },
  {
    id: "dependency_manifest_requires_lockfile",
    name: "Dependency manifest requires lockfile",
    severity: "medium",
    description:
      "Package manifest changes must include the matching lockfile update.",
    scope: { paths: ["package.json"] },
    source: "builtin",
    ruleset_version: TEMPLATE_RULESET_VERSION
  },
  {
    id: "ci_deploy_change_requires_successful_check",
    name: "CI/deploy changes require successful checks",
    severity: "medium",
    description:
      "CI or deployment configuration changes should have a successful external check.",
    scope: { high_risk_categories: ["ci/deploy"] },
    source: "builtin",
    ruleset_version: TEMPLATE_RULESET_VERSION
  }
];

export function normalizeRepositorySettings(
  value: unknown
): RepositorySettingsDto {
  const record = asRecord(value);
  if (record.publish_pr_comment === true) {
    throw new Error("publish_pr_comment is not supported");
  }

  return {
    auto_analyze_pr: booleanValue(
      record.auto_analyze_pr,
      DEFAULT_REPOSITORY_SETTINGS.auto_analyze_pr
    ),
    publish_pr_comment: booleanValue(
      record.publish_pr_comment,
      DEFAULT_REPOSITORY_SETTINGS.publish_pr_comment
    ),
    fail_check_on_high_risk: booleanValue(
      record.fail_check_on_high_risk,
      DEFAULT_REPOSITORY_SETTINGS.fail_check_on_high_risk
    ),
    ruleset_version: TEMPLATE_RULESET_VERSION,
    enabled_template_rules: normalizeEnabledTemplateRules(
      record.enabled_template_rules
    ),
    risk_paths: normalizeRiskPaths(record.risk_paths),
    review_comment_mode: normalizeReviewCommentMode(
      record.review_comment_mode
    ),
    review_comment_min_severity: normalizeReviewCommentMinSeverity(
      record.review_comment_min_severity
    ),
  };
}

export function templateRulesForSettings(
  settings: RepositorySettingsDto
): TemplateRuleDto[] {
  return BUILTIN_TEMPLATE_RULES.map((rule) => ({
    ...rule,
    enabled: settings.enabled_template_rules[rule.id]
  }));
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
  template_rules?: TemplateRulesEvidenceDto;
  custom_rules?: {
    id: string;
    name: string;
    description: string;
    severity: string;
    content: string;
  }[];
  team_memories?: {
    id: string;
    memory_type: string;
    scope: string;
    content: string;
    confidence: number;
  }[];
  uncertainty_notes: UncertaintyNoteDto[];
  codeowners: CodeownersRuleDto[] | null;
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

export interface UncertaintyNoteDto {
  note: string;
  impact: string;
}

export interface CodeownersRuleDto {
  pattern: string;
  owners: string[];
  optional: boolean;
}

export interface FileOwnerDto {
  file_path: string;
  owners: string[];
}

export interface ReportSessionDto {
  id: string;
  report_id: string;
  viewer_github_login: string;
  opened_at: string;
  last_active_at: string;
  duration_seconds: number;
  scroll_depth_percent: number | null;
  sections_viewed: string[];
  closed_at: string | null;
}

export interface CreateReportSessionInput {
  opened_at: string;
  last_active_at: string;
  duration_seconds: number;
  scroll_depth_percent?: number | null;
  sections_viewed?: string[];
}

export type ReportFeedbackRating = "accurate" | "partially_useful" | "incorrect";

export const REPORT_FEEDBACK_LABELS = [
  "false_positive",
  "missed_risk",
  "useful_missing_test",
  "adopted_suggestion"
] as const;

export type ReportFeedbackLabel = (typeof REPORT_FEEDBACK_LABELS)[number];

export interface ReportFeedbackDto {
  id: string;
  report_id: string;
  github_login: string;
  rating: ReportFeedbackRating;
  comment: string | null;
  labels: ReportFeedbackLabel[];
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
  labels?: ReportFeedbackLabel[];
}

export interface PilotPrItemDto {
  repository: {
    id: string;
    full_name: string;
  };
  pull_request: {
    id: string;
    number: number;
    title: string;
    state: string;
    author: string | null;
    head_sha: string | null;
    updated_at: string | null;
  };
  latest_job: {
    id: string;
    status: AnalysisJobStatus;
    error_code: string | null;
    error_message: string | null;
  } | null;
  latest_report: {
    id: string;
    risk_level: RiskLevel;
    recommendation: MergeRecommendation;
    generated_at: string;
  } | null;
  github_check: {
    check_run_id: number | null;
    status: GitHubCheckStatus;
    conclusion: GitHubCheckConclusion | null;
    details_url: string | null;
    publish_error: string | null;
  } | null;
  feedback: ReportFeedbackSummaryDto & {
    has_feedback: boolean;
    labels: Record<ReportFeedbackLabel, number>;
  };
}

export interface PilotFeedbackSummaryDto {
  total_reports: number;
  reports_with_feedback: number;
  feedback_coverage_rate: number;
  total_feedback: number;
  ratings: ReportFeedbackSummaryDto["ratings"];
  average_human_score: number | null;
  labels: Record<ReportFeedbackLabel, number>;
  high_risk_report_count: number;
  high_risk_accepted_count: number;
  high_risk_finding_acceptance_rate: number;
  suggestion_report_count: number;
  adopted_suggestion_count: number;
  suggestion_adoption_rate: number;
  reports_opened: number;
  open_rate: number;
}

export interface PilotSummaryDto {
  window_hours: number;
  prs: {
    total: number;
    with_reports: number;
    with_feedback: number;
  };
  jobs: {
    total: number;
    succeeded: number;
    failed: number;
    running: number;
    queued: number;
    success_rate: number;
  };
  github_checks: {
    publish_failed: number;
  };
  feedback: PilotFeedbackSummaryDto;
}

export interface RiskSummaryDto {
  window_hours: number;
  total_prs: number;
  risk_distribution: Record<RiskLevel, number>;
  recommendation_distribution: Record<MergeRecommendation, number>;
  blocker_pr_count: number;
  high_risk_pr_count: number;
}

export interface FindingBreakdownDto {
  window_hours: number;
  total_findings: number;
  by_severity: Record<RiskLevel, number>;
  top_files: { file_path: string; count: number }[];
  finding_feedback_rate: number;
  false_positive_rate: number;
}

export interface ValueReportDto {
  window_hours: number;
  total_reports: number;
  report_feedback_rate: number;
  report_feedback_summary: ReportFeedbackSummaryDto;
  finding_feedback_total: number;
  high_risk_pr_trend: { date: string; count: number }[];
  rules_configured: number;
  memories_active: number;
  open_rate: number;
  avg_session_duration_seconds: number;
  total_sessions: number;
}

export const EXTERNAL_AGENT_PROVIDERS = ["opencode_cli", "deepseek_api", "openai_api"] as const;

export type ExternalAgentProvider = (typeof EXTERNAL_AGENT_PROVIDERS)[number];

export const AGENT_TASK_TYPES = [
  "add_test",
  "implement_fix",
  "docs_update",
  "refactor",
  "dependency_update"
] as const;

export type AgentTaskType = (typeof AGENT_TASK_TYPES)[number];

export const AGENT_TASK_STATUSES = [
  "queued",
  "running",
  "completed",
  "verification_failed",
  "failed",
  "cancelled",
  "approved",
  "rejected"
] as const;

export type AgentTaskStatus = (typeof AGENT_TASK_STATUSES)[number];

export interface AgentPatchDto {
  id: string;
  agent_task_id: string;
  changed_files: string[];
  tests_added: string[];
  tests_run: string[];
  explanation: string;
  confidence: number | null;
  known_limitations: string[];
  patch: string;
  created_at: string | null;
}

export interface SandboxRunDto {
  id: string;
  status: "passed" | "failed";
  policy: Record<string, unknown>;
  steps: Array<{
    name: string;
    status: "passed" | "failed" | "skipped";
    message: string | null;
  }>;
  created_at: string | null;
}

export interface AgentTaskDto {
  id: string;
  provider: ExternalAgentProvider;
  status: AgentTaskStatus;
  task_type: AgentTaskType;
  report_id: string;
  pull_request_id: string;
  repository_id: string;
  head_sha: string | null;
  source: Record<string, unknown>;
  instructions: string;
  patch: AgentPatchDto | null;
  verification: SandboxRunDto | null;
  arbitration_group_id: string | null;
  arbitration_score: number | null;
  error_code: string | null;
  error_message: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  cancelled_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface CreateAgentTaskInput {
  report_id: string;
  task_type: AgentTaskType;
  source: Record<string, unknown>;
  instructions?: string;
  provider?: ExternalAgentProvider;
}

export interface AgentTaskQueuePayload {
  agent_task_id: string;
  organization_id: string;
  repository_id: string;
  pull_request_id: string;
  report_id: string;
  head_sha: string | null;
}

export const FINDING_FEEDBACK_LABELS = [
  "useful",
  "not_useful",
  "false_positive",
  "missed_issue",
  "accepted_recommendation",
  "dismissed_recommendation",
  "needs_more_context"
] as const;

export type FindingFeedbackLabel = (typeof FINDING_FEEDBACK_LABELS)[number];

export interface FindingFeedbackDto {
  id: string;
  report_id: string;
  finding_index: number;
  finding_title: string;
  feedback: FindingFeedbackLabel;
  github_login: string;
  comment: string | null;
  created_at: string;
}

export interface FindingFeedbackSummaryDto {
  total: number;
  by_feedback: Record<string, number>;
}

export const FINDING_CATEGORIES = [
  "test_gap",
  "migration",
  "security",
  "performance",
  "compatibility",
  "maintainability",
  "requirement_mismatch",
  "dependency_risk",
  "prompt_injection",
  "unknown_risk"
] as const;

export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export const FINDING_STATUSES = [
  "open",
  "acknowledged",
  "fixed",
  "dismissed",
  "false_positive"
] as const;

export type FindingStatus = (typeof FINDING_STATUSES)[number];

export interface SourceRefDto {
  type: "file";
  path: string;
  start_line: number | null;
  end_line: number | null;
  commit_sha: string | null;
}

export interface AnalysisFindingDto {
  id: string;
  severity: RiskLevel;
  category: FindingCategory;
  confidence: number;
  title: string;
  description: string;
  file_path: string | null;
  source_refs: SourceRefDto[];
  evidence: string | null;
  recommendation: string | null;
  status: FindingStatus;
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
  uncertainty_notes: UncertaintyNoteDto[];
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

export interface PaginatedResponse<T> {
  items: T[];
  next_cursor: string | null;
  has_more: boolean;
}

function normalizeEnabledTemplateRules(
  value: unknown
): Record<TemplateRuleId, boolean> {
  const record = asRecord(value);
  return {
    migration_rollback_required: booleanValue(
      record.migration_rollback_required,
      DEFAULT_ENABLED_TEMPLATE_RULES.migration_rollback_required
    ),
    auth_security_requires_tests: booleanValue(
      record.auth_security_requires_tests,
      DEFAULT_ENABLED_TEMPLATE_RULES.auth_security_requires_tests
    ),
    dependency_manifest_requires_lockfile: booleanValue(
      record.dependency_manifest_requires_lockfile,
      DEFAULT_ENABLED_TEMPLATE_RULES.dependency_manifest_requires_lockfile
    ),
    ci_deploy_change_requires_successful_check: booleanValue(
      record.ci_deploy_change_requires_successful_check,
      DEFAULT_ENABLED_TEMPLATE_RULES.ci_deploy_change_requires_successful_check
    )
  };
}

function normalizeRiskPaths(value: unknown): RepositoryRiskPathDto[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((item, index) => {
    const record = asRecord(item);
    const severity = stringValue(record.severity, "medium");
    if (!RISK_LEVELS.includes(severity as RiskLevel)) {
      throw new Error(`risk_paths[${index}].severity is invalid`);
    }
    const patterns = Array.isArray(record.patterns)
      ? record.patterns.filter((pattern): pattern is string =>
          typeof pattern === "string" && pattern.trim() !== ""
        )
      : [];
    if (patterns.length === 0) {
      throw new Error(`risk_paths[${index}].patterns must include a pattern`);
    }
    return {
      id: stringValue(record.id, `risk_path_${index + 1}`),
      name: stringValue(record.name, stringValue(record.id, "Custom risk path")),
      patterns,
      severity: severity as RiskLevel,
      enabled: booleanValue(record.enabled, true)
    };
  });
}

const VALID_REVIEW_COMMENT_MODES = ["check_only", "inline_comments", "inline_with_check"] as const;
const VALID_REVIEW_COMMENT_MIN_SEVERITIES = ["high", "medium", "low"] as const;

function normalizeReviewCommentMode(
  value: unknown
): "check_only" | "inline_comments" | "inline_with_check" {
  if (typeof value === "string" && (VALID_REVIEW_COMMENT_MODES as readonly string[]).includes(value)) {
    return value as "check_only" | "inline_comments" | "inline_with_check";
  }
  return DEFAULT_REPOSITORY_SETTINGS.review_comment_mode;
}

function normalizeReviewCommentMinSeverity(
  value: unknown
): "high" | "medium" | "low" {
  if (typeof value === "string" && (VALID_REVIEW_COMMENT_MIN_SEVERITIES as readonly string[]).includes(value)) {
    return value as "high" | "medium" | "low";
  }
  return DEFAULT_REPOSITORY_SETTINGS.review_comment_min_severity;
}

export interface AuditLogDto {
  id: string;
  organization_id: string | null;
  actor_user_id: string | null;
  actor_type: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export const PLAN_SOURCES = [
  "github_issue",
  "jira_issue",
  "linear_issue",
  "manual"
] as const;

export type PlanSource = (typeof PLAN_SOURCES)[number];

export const PLAN_STATUSES = [
  "draft",
  "analyzing",
  "ready",
  "adopted",
  "dismissed"
] as const;

export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const AGENT_SUITABILITY_LEVELS = [
  "highly_suitable",
  "suitable",
  "partially_suitable",
  "not_suitable"
] as const;

export type AgentSuitabilityLevel = (typeof AGENT_SUITABILITY_LEVELS)[number];

export interface PlanStepDto {
  step: number;
  title: string;
  description: string;
  estimated_complexity: "low" | "medium" | "high";
  files_likely_changed: string[];
  dependencies: string[];
}

export interface PlanRiskPathDto {
  path: string;
  reason: string;
  severity: RiskLevel;
}

export interface PlanAffectedModuleDto {
  module: string;
  reason: string;
  files: string[];
}

export interface PlanOwnerSuggestionDto {
  owner: string;
  confidence: number;
  reason: string;
}

export interface PlanAgentSuitabilityDto {
  level: AgentSuitabilityLevel;
  task_types: AgentTaskType[];
  reasoning: string;
}

export interface EngineeringPlanDto {
  id: string;
  organization_id: string;
  repository_id: string;
  source_type: PlanSource;
  source_id: string;
  source_url: string | null;
  status: PlanStatus;
  requirement_summary: string;
  clarifying_questions: string[];
  affected_modules: PlanAffectedModuleDto[];
  risk_paths: PlanRiskPathDto[];
  relevant_history: Array<{ type: string; summary: string; ref: string }>;
  recommended_steps: PlanStepDto[];
  test_plan: Array<{ area: string; suggested_test: string; priority: "high" | "medium" | "low" }>;
  owner_suggestions: PlanOwnerSuggestionDto[];
  agent_suitability: PlanAgentSuitabilityDto | null;
  uncertainty_notes: UncertaintyNoteDto[];
  source_refs: SourceRefDto[];
  plan_version: number;
  created_at: string;
  updated_at: string;
}

export const PLAN_ANALYSIS_QUEUE_NAME = "shipguard.plan_analysis" as const;

export interface SourceProviderType {
  key: "github" | "jira" | "linear";
  label: string;
}

export interface SourceIssue {
  title: string;
  body: string | null;
  labels: string[];
  url: string;
  author: string;
  created_at: string;
}

export type NotificationType = "high_risk_pr" | "blocker_finding" | "report_ready" | "plan_ready" | "rule_violation" | "test";

export type NotificationSeverity = "info" | "warning" | "critical";

export interface NotificationPayload {
  organizationId: string;
  type: NotificationType;
  title: string;
  message: string;
  url?: string;
  severity: NotificationSeverity;
}

export interface PlanAnalysisJobQueuePayload {
  plan_id: string;
  organization_id: string;
  repository_id: string;
  source_type: PlanSource;
  source_id: string;
}

export interface ArbitrationScoreDetail {
  provider: string;
  dimensions: {
    risk: number;
    test_completeness: number;
    diff_size: number;
    rule_compliance: number;
    readability: number;
    confidence: number;
  };
  totalScore: number;
  isWinner: boolean;
}

export interface ArbitrationResultDto {
  arbitration_group_id: string;
  task_id: string;
  winner_provider: string;
  scores: ArbitrationScoreDetail[];
  comparison_notes: string;
  created_at: string;
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : fallback;
}

// ========== Release Gate (P4-G5) ==========

export interface FindingSummary {
  id: string;
  severity: string;
  title: string;
  category: string;
}

export interface ApprovalRequirement {
  role: string;
  min_count: number;
  approved_count: number;
  satisfied: boolean;
}

export interface ReleaseGateStatusDto {
  release_id: string;
  allowed: boolean;
  recommendation: string;
  blockers: FindingSummary[];
  required_approvals: ApprovalRequirement[];
  checked_at: string;
}

// Feature Flag (P4-G1) 类型
export interface FeatureFlagState {
  key: string;
  name: string;
  enabled: boolean;
  rollout_percentage: number | null;
  targeting_rules: Array<{ rule_name: string; variation: string }>;
}

export interface FeatureFlagRecommendation {
  flag_key: string;
  current_state: FeatureFlagState;
  recommendation: string;
  risk_if_changed: "low" | "medium" | "high";
}

export interface FeatureFlagConfigDto {
  id: string;
  organization_id: string;
  provider: string;
  project_key: string | null;
  environment: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface RollbackPlanDto {
  id: string;
  release_id: string;
  organization_id: string;
  code_rollback: string | null;
  config_rollback: string | null;
  feature_flag_rollback: string | null;
  database_rollback: string | null;
  data_repair: string | null;
  verification_steps: unknown[];
  owners: unknown[];
  estimated_minutes: number | null;
  risks: unknown[];
  created_at: string;
  updated_at: string;
}

export interface MonitoringPlanDto {
  id: string;
  release_report_id: string;
  organization_id: string;
  metrics: unknown[];
  alerts: unknown[];
  dashboards: unknown[];
  owners: unknown[];
  created_at: string;
  updated_at: string;
}

// ========== Auto Fix (P5-1) ==========

export const FIX_CATEGORIES_LIST = ["lint_fix", "formatting", "type_error", "doc_sync", "small_dep_upgrade", "missing_tests", "low_risk_config"] as const;
export type FixCategory = (typeof FIX_CATEGORIES_LIST)[number];

export const AUTO_FIX_STATUSES = ["queued", "running", "completed", "verified", "rejected"] as const;
export type AutoFixStatus = (typeof AUTO_FIX_STATUSES)[number];

export interface AutoFixDto {
  id: string;
  organization_id: string;
  finding_id: string;
  analysis_report_id: string;
  agent_task_id: string | null;
  fix_category: FixCategory;
  status: AutoFixStatus;
  patch_ref: string | null;
  verification_result: unknown;
  draft_pr_url: string | null;
  created_at: string;
  updated_at: string;
}

// ========== Dependency Maintenance (P5-4) ==========

export type UpgradeCategory = "security_patch" | "patch_upgrade" | "minor_upgrade" | "major_upgrade";

export type BreakingChangeRisk = "low" | "medium" | "high";

export interface DependencyScanResultDto {
  name: string;
  current_version: string;
  latest_version: string;
  upgrade_category: UpgradeCategory;
  is_security: boolean;
  breaking_change_risk: BreakingChangeRisk;
}

export interface DependencyScanRunDto {
  id: string;
  organization_id: string;
  repository_id: string;
  scan_type: string;
  status: string;
  dependencies: DependencyScanResultDto[];
  security_alerts: unknown[];
  risk_report: unknown;
  created_at: string;
  updated_at: string;
}

// ========== Test Generation (P5-2) ==========

export const TEST_TYPE_LIST = ["regression", "edge_case", "migration", "compatibility", "contract", "snapshot"] as const;
export type TestType = (typeof TEST_TYPE_LIST)[number];

export const TEST_GEN_STATUSES = ["queued", "running", "completed", "verified", "rejected"] as const;
export type TestGenStatus = (typeof TEST_GEN_STATUSES)[number];

export interface TestGenerationRunDto {
  id: string;
  organization_id: string;
  finding_id: string;
  analysis_report_id: string;
  agent_task_id: string | null;
  test_types: TestType[];
  framework: string;
  status: TestGenStatus;
  test_code: string | null;
  test_result: unknown;
  coverage_report: unknown;
  created_at: string;
  updated_at: string;
}

// ========== Technical Debt Radar (P5-6) ==========

export interface DebtHotSpotDto {
  module: string;
  files: string[];
  score: number; // 0-100
  dimensions: {
    high_complexity: number;
    high_incident: number;
    low_coverage: number;
    missing_owner: number;
    stale_dependency: number;
    repeat_review_issues: number;
  };
  recommendation: string;
}

export interface DebtRadarSnapshotDto {
  id: string;
  organization_id: string;
  repository_id: string;
  snapshot_at: string;
  hot_spots: DebtHotSpotDto[];
  metrics: Record<string, unknown>;
  created_at: string;
}

// ========== Refactor Planner (P5-5) ==========

export interface RefactorPhaseDto {
  phase: number;
  name: string;
  files: string[];
  risk_level: "low" | "medium" | "high";
  rollback_boundary: string;
  test_plan: string[];
  pr_plan: { title: string; estimated_lines: number };
}

export interface RefactorPlanDto {
  id: string;
  organization_id: string;
  repository_id: string;
  goal: string;
  target_modules: string[];
  phases: RefactorPhaseDto[];
  compatibility_boundaries: string[];
  risk_paths: string[];
  owner_suggestions: string[];
  status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// Bug-to-Fix Agent (P5-3)
export type BugFixRunStatusDto = "discovered" | "analyzing" | "fixing" | "verifying" | "pr_created" | "merged" | "closed";

export interface BugFixRunDto {
  id: string;
  organization_id: string;
  repository_id: string;
  sentry_event_id: string;
  status: BugFixRunStatusDto;
  error_message: string;
  error_type: string;
  severity: string;
  affected_users: number;
  frequency: number;
  agent_task_id: string | null;
  patch_ref: string | null;
  draft_pr_url: string | null;
  verification_result: unknown;
  related_pr_number: number | null;
  stack_frames_summary: string | null;
  repository_full_name: string;
  created_at: string;
  updated_at: string;
}
