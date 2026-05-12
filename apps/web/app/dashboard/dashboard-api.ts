interface ApiResponse<T> {
  data: T;
  meta?: { request_id?: string };
}

export class DashboardApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "DashboardApiError";
  }
}

function apiBaseUrl(): string {
  return (
    process.env.SHIPGUARD_API_INTERNAL_URL ??
    process.env.SHIPGUARD_API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001"
  ).replace(/\/+$/, "");
}

function internalHeaders(): Record<string, string> {
  const token = process.env.SHIPGUARD_INTERNAL_API_TOKEN;
  const value = token?.trim() ? token : process.env.NODE_ENV === "production" ? "" : "test_internal_token";
  return { "X-ShipGuard-Internal-Token": value };
}

function stableUserId(provider: string, providerUserId: string | number): string {
  const normalized = String(providerUserId)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `user_${provider}_${normalized || "unknown"}`;
}

function userHeaders(githubLogin: string, githubId?: number): Record<string, string> {
  const userId = githubId != null ? stableUserId("github", githubId) : githubLogin;
  return { ...internalHeaders(), "x-shipguard-user-id": userId };
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as ApiResponse<T> | { error?: { message?: string } } | null;
  if (!response.ok) {
    const msg = body && "error" in body && body.error?.message ? body.error.message : `API ${response.status}`;
    throw new DashboardApiError(response.status, msg);
  }
  if (!body || !("data" in body)) throw new DashboardApiError(502, "Invalid API response");
  return body.data;
}

export async function apiGet<T>(path: string, githubLogin?: string, githubId?: number): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    headers: githubLogin ? userHeaders(githubLogin, githubId) : internalHeaders(),
    cache: "no-store"
  });
  return readJson<T>(res);
}

export async function apiPost<T>(path: string, body: unknown, githubLogin?: string, githubId?: number): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method: "POST",
    headers: { ...(githubLogin ? userHeaders(githubLogin, githubId) : internalHeaders()), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store"
  });
  return readJson<T>(res);
}

export async function apiPatch<T>(path: string, body: unknown, githubLogin?: string, githubId?: number): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method: "PATCH",
    headers: { ...(githubLogin ? userHeaders(githubLogin, githubId) : internalHeaders()), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store"
  });
  return readJson<T>(res);
}

export interface OrgDto {
  id: string;
  name: string;
  slug: string;
  role: string;
}

export interface RepoDto {
  id: string;
  provider: string;
  owner: string;
  name: string;
  full_name: string;
  default_branch: string;
  is_active: boolean;
}

export interface PrListItemDto {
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

export interface Paginated<T> {
  items: T[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface RuleDto {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  rule_type: string;
  severity: string;
  enabled: boolean;
  source: string;
  auto_source: { candidateKey?: string; sourceFindings?: Array<{ reportId: string; findingIndex: number; title: string }>; findingCount?: number } | null;
  scope: Record<string, unknown>;
  current_version: number;
  latest_content: string;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface MemoryDto {
  id: string;
  organization_id: string;
  repo_id: string | null;
  scope: string | null;
  memory_type: string;
  content: string;
  source: string | null;
  confidence: number;
  status: string;
  current_version: number;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface RiskSummaryDto {
  risk_distribution: Record<string, number>;
  recommendation_distribution: Record<string, number>;
  total_reports: number;
  period_hours: number;
}

export interface FindingBreakdownDto {
  by_severity: Record<string, number>;
  by_category: Record<string, number>;
  top_files: Array<{ path: string; count: number }>;
  false_positive_rate: number;
}

export interface ValueReportDto {
  report_feedback_rate: number;
  high_risk_pr_trend: Array<{ date: string; count: number }>;
  rules_configured: number;
  memories_active: number;
  total_reports: number;
  total_prs_analyzed: number;
  open_rate: number;
  avg_session_duration_seconds: number;
  total_sessions: number;
}

export interface ReportListItemDto {
  id: string;
  organization_id: string;
  repository_id: string;
  pull_request_id: string;
  head_sha: string | null;
  risk_level: string;
  recommendation: string;
  summary: string;
  generated_at: string;
  pull_request_number: number | null;
  pull_request_title: string | null;
  pull_request_author: string | null;
  pull_request_state: string | null;
  repository_full_name: string | null;
  finding_count: number;
  has_feedback: boolean;
}

export interface ReportListResultDto {
  items: ReportListItemDto[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface MemberDto {
  id: string;
  user_id: string;
  role: string;
  email: string | null;
  name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogEntryDto {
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

/* 仓库设置相关类型 */

export interface RiskPathDto {
  id: string;
  name: string;
  patterns: string[];
  severity: string;
  enabled: boolean;
}

export interface RepositorySettingsDto {
  auto_analyze_pr: boolean;
  publish_pr_comment: boolean;
  fail_check_on_high_risk: boolean;
  ruleset_version: string;
  enabled_template_rules: Record<string, boolean>;
  risk_paths: RiskPathDto[];
}

/** 获取仓库设置 */
export async function fetchRepoSettings(repoId: string): Promise<RepositorySettingsDto> {
  return apiGet<RepositorySettingsDto>(`/api/v1/repositories/${repoId}/settings`);
}

/** 更新仓库设置 */
export async function updateRepoSettings(
  repoId: string,
  settings: Partial<RepositorySettingsDto>
): Promise<RepositorySettingsDto> {
  return apiPatch<RepositorySettingsDto>(
    `/api/v1/repositories/${repoId}/settings`,
    settings
  );
}

/* Admin 相关类型 */

export interface HealthDetailDto {
  status: string;
  api: string;
  db: string;
  redis: string;
  node_env: string;
  version: string;
  timestamp: string;
}

export interface NotificationConfigDto {
  slack_webhook_url: string;
  enabled_types: Record<string, boolean>;
}

/** 获取系统健康详情 */
export async function fetchHealthDetail(): Promise<HealthDetailDto> {
  return apiGet<HealthDetailDto>("/healthz/detail");
}

/** 获取通知配置 */
export async function fetchNotificationConfig(orgId: string): Promise<NotificationConfigDto> {
  return apiGet<NotificationConfigDto>(`/api/v1/orgs/${orgId}/notifications/config`);
}

/** 更新通知配置 */
export async function updateNotificationConfig(
  orgId: string,
  config: Partial<NotificationConfigDto>
): Promise<NotificationConfigDto> {
  return apiPatch<NotificationConfigDto>(
    `/api/v1/orgs/${orgId}/notifications/config`,
    config
  );
}

/**
 * 构建导出下载 URL（用于浏览器端下载）
 * 返回可直接用于 window.open / fetch 的完整 URL
 */
export function buildExportUrl(path: string, format: "json" | "csv"): string {
  const base = apiBaseUrl();
  const sep = path.includes("?") ? "&" : "?";
  return `${base}${path}${sep}format=${format}`;
}
