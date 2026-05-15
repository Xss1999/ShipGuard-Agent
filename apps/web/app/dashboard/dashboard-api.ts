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

export async function apiPut<T>(path: string, body: unknown, githubLogin?: string, githubId?: number): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method: "PUT",
    headers: { ...(githubLogin ? userHeaders(githubLogin, githubId) : internalHeaders()), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store"
  });
  return readJson<T>(res);
}

export async function apiDelete<T>(path: string, githubLogin?: string, githubId?: number): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method: "DELETE",
    headers: githubLogin ? userHeaders(githubLogin, githubId) : internalHeaders(),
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

/* Policy Engine 相关类型 */

export interface PolicyConditionDto {
  field: string;
  operator: string;
  value: string;
}

export interface PolicyActionDto {
  type: string;
  config: Record<string, unknown>;
}

export interface PolicyDto {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  type: "blocking" | "advisory" | "override";
  enabled: boolean;
  severity: "low" | "medium" | "high" | "critical";
  conditions: PolicyConditionDto[];
  actions: PolicyActionDto[];
  created_at: string;
  updated_at: string;
}

export interface PolicyTemplateDto {
  name: string;
  description: string;
  type: string;
  severity: string;
  conditions: PolicyConditionDto[];
  actions: PolicyActionDto[];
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

// =============================================================================
// 工程智能 (Intelligence) — 跨仓库工程健康度指标
// =============================================================================

/** 风险热力图模块项 */
export interface RiskHeatmapItemDto {
  module_name: string;
  repo_id: string;
  repo_name: string;
  risk_score: number;
  risk_trend: string;
  findings_count: number;
  last_incident_at: string | null;
}

/** 风险热力图响应 */
export interface RiskHeatmapDto {
  items: RiskHeatmapItemDto[];
  next_cursor: string | null;
  has_more: boolean;
  generated_at: string;
  org_id: string;
}

/** AI 代码影响指标 */
export interface AICodeImpactDto {
  total_prs: number;
  ai_generated_prs: number;
  human_prs: number;
  ai_avg_finding_density: number;
  human_avg_finding_density: number;
  ai_avg_merge_time_hours: number;
  human_avg_merge_time_hours: number;
  ai_avg_review_cycles: number;
  human_avg_review_cycles: number;
  org_id: string;
  time_range: { from: string; to: string };
}

/** Review 负荷项 */
export interface ReviewerLoadDto {
  reviewer_id: string;
  reviewer_name: string;
  active_reviews: number;
  completed_reviews_7d: number;
  avg_response_hours: number;
  load_score: number;
}

/** Review 压力指标 */
export interface ReviewPressureDto {
  reviewers: ReviewerLoadDto[];
  next_cursor: string | null;
  has_more: boolean;
  avg_review_response_hours: number;
  pending_reviews: number;
  review_distribution: { low: number; medium: number; high: number };
  org_id: string;
}

/** 风险聚集区项 */
export interface RiskConcentrationItemDto {
  path: string;
  risk_score: number;
  finding_count: number;
  incident_count: number;
  affected_repos: string[];
}

/** 风险聚集区响应 */
export interface RiskConcentrationDto {
  items: RiskConcentrationItemDto[];
  next_cursor: string | null;
  has_more: boolean;
  org_id: string;
}

/** 工程健康评分 */
export interface HealthScoreDto {
  overall: number;
  risk_score: number;
  review_health: number;
  ai_adoption: number;
  incident_rate: number;
  org_id: string;
  generated_at: string;
}

/** 工程智能综合摘要 */
export interface IntelligenceSummaryDto {
  org_id: string;
  generated_at: string;
  health_score: HealthScoreDto;
  top_risk_modules: RiskHeatmapItemDto[];
  top_risk_zones: RiskConcentrationItemDto[];
  review_pressure: {
    avg_review_response_hours: number;
    pending_reviews: number;
    review_distribution: { low: number; medium: number; high: number };
  };
  ai_impact_key_figures: {
    ai_generated_prs: number;
    total_prs: number;
    ai_avg_finding_density: number;
    human_avg_finding_density: number;
  };
  active_repo_count: number;
  total_reviews: number;
}

/** 获取风险热力图 */
export async function fetchRiskHeatmap(orgId: string): Promise<RiskHeatmapDto> {
  return apiGet<RiskHeatmapDto>(`/api/v1/orgs/${orgId}/intelligence/risk-heatmap`);
}

/** 获取 AI 代码影响指标 */
export async function fetchAICodeImpact(orgId: string): Promise<AICodeImpactDto> {
  return apiGet<AICodeImpactDto>(`/api/v1/orgs/${orgId}/intelligence/ai-code-impact`);
}

/** 获取 Review 压力指标 */
export async function fetchReviewPressure(orgId: string): Promise<ReviewPressureDto> {
  return apiGet<ReviewPressureDto>(`/api/v1/orgs/${orgId}/intelligence/review-pressure`);
}

/** 获取风险聚集区 */
export async function fetchRiskConcentration(orgId: string): Promise<RiskConcentrationDto> {
  return apiGet<RiskConcentrationDto>(`/api/v1/orgs/${orgId}/intelligence/risk-concentration`);
}

/** 获取工程健康评分 */
export async function fetchHealthScore(orgId: string): Promise<HealthScoreDto> {
  return apiGet<HealthScoreDto>(`/api/v1/orgs/${orgId}/intelligence/health-score`);
}

/** 获取工程智能综合摘要 */
export async function fetchIntelligenceSummary(orgId: string): Promise<IntelligenceSummaryDto> {
  return apiGet<IntelligenceSummaryDto>(`/api/v1/orgs/${orgId}/intelligence/summary`);
}

// =============================================================================
// 策略引擎 (Policy Engine) — Policy-as-Code 策略 CRUD 与评估
// =============================================================================

/** 策略引擎策略 DTO（Policy-as-Code Engine） */
export interface PolicyEngineDto {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  condition: unknown[];
  action: string;
  severity: string;
  enabled: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

/** 策略列表响应 */
export interface PolicyListDto {
  items: PolicyEngineDto[];
  next_cursor: string | null;
  has_more: boolean;
}

/** 策略引擎模板 DTO */
export interface PolicyEngineTemplateDto {
  name: string;
  display_name: string;
  description: string;
  default_condition: unknown[];
  default_action: string;
  default_severity: string;
  tags: string[];
}

/** 策略模板列表响应 */
export interface PolicyTemplateListDto {
  items: PolicyEngineTemplateDto[];
}

/** 策略评估单项结果 */
export interface PolicyEvaluationResultItemDto {
  policy_id: string;
  policy_name: string;
  passed: boolean;
  severity: string;
  action: string;
  message: string;
  violations: Array<{
    failed_field: string;
    expected_value: unknown;
    actual_value: unknown;
    description: string;
  }>;
}

/** 策略评估汇总 */
export interface PolicyEvaluationDto {
  organization_id: string;
  passed_count: number;
  failed_count: number;
  all_passed: boolean;
  effective_action: string;
  effective_severity: string;
  results: PolicyEvaluationResultItemDto[];
}

/** 列出组织策略 */
export async function fetchPolicies(orgId: string): Promise<PolicyListDto> {
  return apiGet<PolicyListDto>(`/api/v1/orgs/${orgId}/policies`);
}

/** 获取单条策略 */
export async function fetchPolicy(policyId: string): Promise<PolicyEngineDto> {
  return apiGet<PolicyEngineDto>(`/api/v1/policies/${policyId}`);
}

/** 创建策略 */
export async function createPolicy(
  orgId: string,
  body: { name: string; description: string; condition: unknown[]; action: string; severity: string; enabled?: boolean }
): Promise<PolicyEngineDto> {
  return apiPost<PolicyEngineDto>(`/api/v1/orgs/${orgId}/policies`, body);
}

/** 更新策略 */
export async function updatePolicy(
  policyId: string,
  body: { name?: string; description?: string; condition?: unknown[]; action?: string; severity?: string; enabled?: boolean }
): Promise<PolicyEngineDto> {
  return apiPut<PolicyEngineDto>(`/api/v1/policies/${policyId}`, body);
}

/** 删除策略 */
export async function deletePolicy(policyId: string): Promise<{ deleted: boolean }> {
  return apiDelete<{ deleted: boolean }>(`/api/v1/policies/${policyId}`);
}

/** 评估策略 */
export async function evaluatePolicies(
  orgId: string,
  body: { context: Record<string, unknown> }
): Promise<PolicyEvaluationDto> {
  return apiPost<PolicyEvaluationDto>(`/api/v1/orgs/${orgId}/policies/evaluate`, body);
}

/** 获取策略模板列表 */
export async function fetchPolicyTemplates(orgId: string): Promise<PolicyTemplateListDto> {
  return apiGet<PolicyTemplateListDto>(`/api/v1/orgs/${orgId}/policies/templates`);
}

/** 从模板创建策略 */
export async function createPolicyFromTemplate(
  orgId: string,
  templateName: string,
  body: { name?: string; description?: string; action?: string; severity?: string; enabled?: boolean }
): Promise<PolicyEngineDto> {
  return apiPost<PolicyEngineDto>(`/api/v1/orgs/${orgId}/policies/from-template/${templateName}`, body);
}

// =============================================================================
// 企业 SSO (Enterprise SSO)
// =============================================================================

/** SSO 配置 DTO（前端安全脱敏版本） */
export interface SSOConfigDto {
  id: string;
  org_id: string;
  provider: string;
  entry_point: string;
  issuer: string;
  cert: string;
  callback_url: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

/** 获取 SSO 配置 */
export async function fetchSSOConfig(orgId: string): Promise<SSOConfigDto> {
  return apiGet<SSOConfigDto>(`/api/v1/orgs/${orgId}/sso/config`);
}

/** 更新 SSO 配置 */
export async function updateSSOConfig(
  orgId: string,
  body: { provider: string; entry_point: string; issuer: string; cert: string; callback_url: string; enabled?: boolean }
): Promise<SSOConfigDto> {
  return apiPost<SSOConfigDto>(`/api/v1/orgs/${orgId}/sso/config`, body);
}

// =============================================================================
// 企业 RBAC (Enterprise Custom Roles)
// =============================================================================

/** 自定义角色 DTO */
export interface CustomRoleDto {
  id: string;
  org_id: string;
  name: string;
  description: string;
  permissions: string[];
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

/** 可用权限列表 DTO */
export interface PermissionListDto {
  permissions: string[];
  groups: Record<string, string[]>;
}

/** 获取自定义角色列表 */
export async function fetchCustomRoles(orgId: string): Promise<CustomRoleDto[]> {
  return apiGet<CustomRoleDto[]>(`/api/v1/orgs/${orgId}/custom-roles`);
}

/** 创建自定义角色 */
export async function createCustomRole(
  orgId: string,
  body: { name: string; description: string; permissions: string[]; is_default?: boolean }
): Promise<CustomRoleDto> {
  return apiPost<CustomRoleDto>(`/api/v1/orgs/${orgId}/custom-roles`, body);
}

/** 更新自定义角色 */
export async function updateCustomRole(
  roleId: string,
  body: { name?: string; description?: string; permissions?: string[]; is_default?: boolean }
): Promise<CustomRoleDto> {
  return apiPut<CustomRoleDto>(`/api/v1/custom-roles/${roleId}`, body);
}

/** 删除自定义角色 */
export async function deleteCustomRole(roleId: string): Promise<{ deleted: boolean }> {
  return apiDelete<{ deleted: boolean }>(`/api/v1/custom-roles/${roleId}`);
}

/** 获取可用权限列表 */
export async function fetchPermissions(orgId: string): Promise<PermissionListDto> {
  return apiGet<PermissionListDto>(`/api/v1/orgs/${orgId}/permissions`);
}

// =============================================================================
// LLM 配置 (Enterprise LLM Config / BYO Model)
// =============================================================================

/** LLM 提供商信息 */
export interface LLMProviderInfoDto {
  provider_name: string;
  display_name: string;
  default_base_url: string;
  default_models: string[];
  description: string;
}

/** LLM 配置项 */
export interface LLMConfigItemDto {
  id: string;
  org_id: string;
  provider_name: string;
  api_key: string;
  base_url: string;
  model_name: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

/** LLM 配置响应 */
export interface LLMConfigDto {
  configured: boolean;
  config?: LLMConfigItemDto;
  available_providers?: LLMProviderInfoDto[];
}

/** 测试 LLM 连接结果 */
export interface LLMConnectionTestDto {
  success: boolean;
  latency_ms: number;
  model_name: string;
  error?: string;
}

/** 获取 LLM 配置 */
export async function fetchLLMConfig(orgId: string): Promise<LLMConfigDto> {
  return apiGet<LLMConfigDto>(`/api/v1/orgs/${orgId}/llm-config`);
}

/** 保存 LLM 配置 */
export async function saveLLMConfig(
  orgId: string,
  body: { provider_name: string; api_key: string; base_url: string; model_name: string; enabled?: boolean }
): Promise<LLMConfigItemDto> {
  return apiPost<LLMConfigItemDto>(`/api/v1/orgs/${orgId}/llm-config`, body);
}

/** 更新 LLM 配置 */
export async function updateLLMConfig(
  configId: string,
  body: { provider_name?: string; api_key?: string; base_url?: string; model_name?: string; enabled?: boolean }
): Promise<LLMConfigItemDto> {
  return apiPut<LLMConfigItemDto>(`/api/v1/llm-config/${configId}`, body);
}

/** 获取 LLM 提供商列表 */
export async function fetchLLMProviders(): Promise<LLMProviderInfoDto[]> {
  return apiGet<LLMProviderInfoDto[]>("/api/v1/llm/providers");
}

/** 测试 LLM 连接 */
export async function testLLMConnection(
  body: { provider_name: string; api_key: string; base_url: string; model_name: string }
): Promise<LLMConnectionTestDto> {
  return apiPost<LLMConnectionTestDto>("/api/v1/llm/test-connection", body);
}

// =============================================================================
// 合规报告 (Compliance)
// =============================================================================

/** 合规评分 */
export interface ComplianceScoreDto {
  overall: number;
  by_category: Record<string, number>;
  total_controls: number;
  passed_controls: number;
  failed_controls: number;
  warning_controls: number;
}

/** 合规报告 */
export interface ComplianceReportDto {
  id: string;
  report_type: string;
  status: string;
  generated_at: string;
  score: ComplianceScoreDto;
  findings: string[];
  valid_until: string;
  total_controls: number;
}

/** 获取合规报告 */
export async function fetchComplianceReport(
  orgId: string,
  reportType: string
): Promise<ComplianceReportDto> {
  return apiGet<ComplianceReportDto>(`/api/v1/orgs/${orgId}/compliance/${reportType}`);
}

/** 生成合规报告 */
export async function generateComplianceReport(
  orgId: string,
  body: { report_type: string }
): Promise<ComplianceReportDto> {
  return apiPost<ComplianceReportDto>(`/api/v1/orgs/${orgId}/compliance/generate`, body);
}

/** 获取合规评分 */
export async function fetchComplianceScore(orgId: string): Promise<ComplianceScoreDto> {
  return apiGet<ComplianceScoreDto>(`/api/v1/orgs/${orgId}/compliance/score`);
}

// =============================================================================
// 交付图 (Delivery Graph)
// =============================================================================

/** 交付图节点 */
export interface DeliveryNodeDto {
  id: string;
  organization_id: string;
  repository_id: string | null;
  type: string;
  name: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/** 交付图边 */
export interface DeliveryEdgeDto {
  id: string;
  organization_id: string;
  source_node_id: string;
  target_node_id: string;
  relation_type: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

/** 节点详情（含下游依赖） */
export interface DeliveryNodeDetailDto {
  node: DeliveryNodeDto;
  downstream_dependencies: Array<{
    edge_id: string;
    relation_type: string;
    target_node_id: string;
    target_node_name: string;
    target_node_type: string;
  }>;
}

/** 影响分析响应 */
export interface ImpactAnalysisDto {
  from_node_id: string;
  direction: string;
  max_depth: number;
  affected_nodes_count: number;
  affected_edges_count: number;
  critical_path: string[];
  blast_radius: {
    direct_count: number;
    transitive_count: number;
    total_count: number;
    by_type: Record<string, number>;
    risk_score: number;
  };
  affected_nodes: Array<{
    node_id: string;
    node_name: string;
    node_type: string;
    depth: number;
    direction: string;
  }>;
  affected_edges: Array<{
    edge_id: string;
    source_node_id: string;
    target_node_id: string;
    relation_type: string;
    depth: number;
  }>;
}

/** 关键路径响应 */
export interface CriticalPathDto {
  from_node_id: string;
  to_node_id: string;
  exists: boolean;
  path_length: number;
  path: string[];
  edges: Array<{
    edge_id: string;
    source_node_id: string;
    target_node_id: string;
    relation_type: string;
  }>;
}

/** 爆炸半径响应 */
export interface BlastRadiusDto {
  node_id: string;
  blast_radius: {
    direct_count: number;
    transitive_count: number;
    total_count: number;
    by_type: Record<string, number>;
    risk_score: number;
  };
}

/** 图重建响应 */
export interface RebuildGraphDto {
  repository_id: string;
  node_count: number;
  edge_count: number;
  status: string;
}

/** 获取交付图节点列表 */
export async function fetchDeliveryNodes(
  orgId: string,
  query?: { type?: string; limit?: string; cursor?: string }
): Promise<{ items: DeliveryNodeDto[]; next_cursor: string | null; has_more: boolean }> {
  const params = new URLSearchParams();
  if (query?.type) params.set("type", query.type);
  if (query?.limit) params.set("limit", query.limit);
  if (query?.cursor) params.set("cursor", query.cursor);
  const qs = params.toString();
  return apiGet(`/api/v1/orgs/${orgId}/delivery-graph/nodes${qs ? `?${qs}` : ""}`);
}

/** 获取单个交付图节点详情 */
export async function fetchDeliveryNode(
  orgId: string,
  nodeId: string
): Promise<DeliveryNodeDetailDto> {
  return apiGet<DeliveryNodeDetailDto>(`/api/v1/orgs/${orgId}/delivery-graph/nodes/${nodeId}`);
}

/** 获取交付图边列表 */
export async function fetchDeliveryEdges(
  orgId: string,
  query?: { type?: string; node_id?: string; limit?: string; cursor?: string }
): Promise<{ items: DeliveryEdgeDto[]; next_cursor: string | null; has_more: boolean }> {
  const params = new URLSearchParams();
  if (query?.type) params.set("type", query.type);
  if (query?.node_id) params.set("node_id", query.node_id);
  if (query?.limit) params.set("limit", query.limit);
  if (query?.cursor) params.set("cursor", query.cursor);
  const qs = params.toString();
  return apiGet(`/api/v1/orgs/${orgId}/delivery-graph/edges${qs ? `?${qs}` : ""}`);
}

/** 获取影响分析 */
export async function fetchImpactAnalysis(
  orgId: string,
  query: { from: string; direction: string; max_depth?: string }
): Promise<ImpactAnalysisDto> {
  const params = new URLSearchParams();
  params.set("from", query.from);
  params.set("direction", query.direction);
  if (query.max_depth) params.set("maxDepth", query.max_depth);
  return apiGet<ImpactAnalysisDto>(`/api/v1/orgs/${orgId}/delivery-graph/impact-analysis?${params.toString()}`);
}

/** 触发交付图重建 */
export async function rebuildDeliveryGraph(
  orgId: string,
  body: { repository_id: string; cwd?: string }
): Promise<RebuildGraphDto> {
  return apiPost<RebuildGraphDto>(`/api/v1/orgs/${orgId}/delivery-graph/rebuild`, body);
}

/** 获取两个节点间的关键路径 */
export async function fetchCriticalPath(
  orgId: string,
  query?: { from: string; to: string }
): Promise<CriticalPathDto> {
  if (!query?.from || !query?.to) {
    throw new Error("from and to query params are required for critical path");
  }
  const params = new URLSearchParams();
  params.set("from", query.from);
  params.set("to", query.to);
  return apiGet<CriticalPathDto>(`/api/v1/orgs/${orgId}/delivery-graph/critical-path?${params.toString()}`);
}

/** 获取节点的爆炸半径 */
export async function fetchBlastRadius(
  orgId: string,
  query: { node_id: string }
): Promise<BlastRadiusDto> {
  const params = new URLSearchParams();
  params.set("node_id", query.node_id);
  return apiGet<BlastRadiusDto>(`/api/v1/orgs/${orgId}/delivery-graph/blast-radius?${params.toString()}`);
}

// =============================================================================
// 交付工作流 (Delivery Workflows)
// =============================================================================

/** 工作流步骤执行记录 */
export interface StepExecutionDto {
  id: string;
  step_name: string;
  status: string;
  evidence: Record<string, unknown>;
  confidence: number;
  audit_log: Array<{ timestamp: string; event: string; details: Record<string, unknown> }>;
  approved_by: string | null;
  approved_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  error: string | null;
}

/** 交付工作流 DTO */
export interface DeliveryWorkflowDto {
  id: string;
  org_id: string;
  repo_id: string | null;
  definition_id: string;
  source_type: string;
  source_id: string;
  status: string;
  current_step: string | null;
  metadata: Record<string, unknown>;
  steps: StepExecutionDto[];
  created_at: string;
  updated_at: string;
}

/** 工作流定义 DTO */
export interface WorkflowDefinitionDto {
  id: string;
  name: string;
  description: string;
  step_names: string[];
  tags: string[];
}

/** 启动交付工作流 */
export async function startDeliveryWorkflow(
  orgId: string,
  repoId: string,
  body: { definition_id?: string; source_type: string; source_id: string; metadata?: Record<string, unknown> }
): Promise<DeliveryWorkflowDto> {
  return apiPost<DeliveryWorkflowDto>(`/api/v1/orgs/${orgId}/repos/${repoId}/delivery-workflows`, body);
}

/** 获取交付工作流详情 */
export async function fetchDeliveryWorkflow(workflowId: string): Promise<DeliveryWorkflowDto> {
  return apiGet<DeliveryWorkflowDto>(`/api/v1/delivery-workflows/${workflowId}`);
}

/** 列出组织交付工作流 */
export async function fetchDeliveryWorkflows(orgId: string): Promise<{
  items: Array<{
    id: string;
    org_id: string;
    repo_id: string | null;
    definition_id: string;
    source_type: string;
    source_id: string;
    status: string;
    current_step: string | null;
    metadata: Record<string, unknown>;
    created_at: string;
    updated_at: string;
    step_count: number;
  }>;
  next_cursor: string | null;
  has_more: boolean;
}> {
  return apiGet(`/api/v1/orgs/${orgId}/delivery-workflows`);
}

/** 审批工作流步骤 */
export async function approveWorkflowStep(
  workflowId: string,
  step: string,
  body: { approved: boolean; approver_id?: string }
): Promise<StepExecutionDto> {
  return apiPost<StepExecutionDto>(`/api/v1/delivery-workflows/${workflowId}/approve/${step}`, body);
}

/** 取消交付工作流 */
export async function cancelDeliveryWorkflow(
  workflowId: string,
  body?: { reason?: string }
): Promise<{ workflow: DeliveryWorkflowDto; cancelled: boolean }> {
  return apiPost(`/api/v1/delivery-workflows/${workflowId}/cancel`, body ?? {});
}

/** 恢复交付工作流 */
export async function resumeDeliveryWorkflow(workflowId: string): Promise<DeliveryWorkflowDto> {
  return apiPost<DeliveryWorkflowDto>(`/api/v1/delivery-workflows/${workflowId}/resume`, {});
}

/** 获取工作流定义列表 */
export async function fetchWorkflowDefinitions(orgId: string): Promise<{ items: WorkflowDefinitionDto[] }> {
  return apiGet(`/api/v1/orgs/${orgId}/delivery-workflows/definitions`);
}

// =============================================================================
// 自动合入 (Auto-Merge)
// =============================================================================

/** 自动合入配置 DTO */
export interface AutoMergeConfigDto {
  id: string;
  repo_id: string;
  enabled: boolean;
  min_risk_level: string;
  required_ci_checks: string[];
  wait_hours: number;
  excluded_paths: string[];
  max_files_changed: number;
  require_tests: boolean;
  created_at: string;
  updated_at: string;
}

/** 自动合入检查项 */
export interface AutoMergeCheckResultDto {
  check_name: string;
  passed: boolean;
  details: string;
}

/** 自动合入评估 DTO */
export interface AutoMergeEvaluationDto {
  can_merge: boolean;
  checks: AutoMergeCheckResultDto[];
  wait_until: string | null;
  risk_level: string | null;
  findings_count: number;
  ci_status: string;
}

/** 自动合入日志 DTO */
export interface AutoMergeLogDto {
  id: string;
  pr_id: string;
  merge_method: string;
  status: string;
  cancel_reason: string | null;
  failure_reason: string | null;
  merged_at: string | null;
  created_at: string;
  updated_at: string;
}

/** 自动合入状态 DTO */
export interface AutoMergeStatusDto {
  pr_id: string;
  status: string;
  can_merge: boolean | null;
  wait_until: string | null;
  evaluation: AutoMergeEvaluationDto | null;
  log: AutoMergeLogDto | null;
}

/** 获取仓库自动合入配置 */
export async function fetchAutoMergeConfig(repoId: string): Promise<AutoMergeConfigDto> {
  return apiGet<AutoMergeConfigDto>(`/api/v1/repositories/${repoId}/auto-merge-config`);
}

/** 保存仓库自动合入配置 */
export async function saveAutoMergeConfig(
  repoId: string,
  body: {
    enabled?: boolean;
    min_risk_level?: string;
    required_ci_checks?: string[];
    wait_hours?: number;
    excluded_paths?: string[];
    max_files_changed?: number;
    require_tests?: boolean;
  }
): Promise<AutoMergeConfigDto> {
  return apiPut<AutoMergeConfigDto>(`/api/v1/repositories/${repoId}/auto-merge-config`, body);
}

/** 请求对 PR 执行自动合入 */
export async function enableAutoMerge(
  prId: string,
  body?: { merge_method?: string }
): Promise<{ requested: boolean; reason?: string; log_id?: string; status?: string; wait_until?: string | null; evaluation?: AutoMergeEvaluationDto }> {
  return apiPost(`/api/v1/pull-requests/${prId}/auto-merge`, body ?? {});
}

/** 取消 PR 的自动合入 */
export async function disableAutoMerge(
  prId: string,
  body?: { reason?: string }
): Promise<{ cancelled: boolean; log_id?: string; reason?: string | null }> {
  return apiDelete(`/api/v1/pull-requests/${prId}/auto-merge`);
}

/** 获取 PR 的自动合入状态 */
export async function fetchAutoMergeStatus(prId: string): Promise<AutoMergeStatusDto> {
  return apiGet<AutoMergeStatusDto>(`/api/v1/pull-requests/${prId}/auto-merge-status`);
}

/** 获取仓库的自动合入日志 */
export async function fetchAutoMergeLogs(repoId: string): Promise<{ items: AutoMergeLogDto[]; total: number }> {
  return apiGet(`/api/v1/repositories/${repoId}/auto-merge-logs`);
}

// =============================================================================
// Agent 任务 (Agent Tasks)
// =============================================================================

/** Agent 补丁 DTO */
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

/** Agent 沙箱验证 DTO */
export interface SandboxRunDto {
  id: string;
  status: string;
  policy: Record<string, unknown>;
  steps: Array<{ name: string; status: string; message: string | null }>;
  created_at: string | null;
}

/** Agent 任务 DTO */
export interface AgentTaskDto {
  id: string;
  provider: string;
  status: string;
  task_type: string;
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

/** 创建 Agent 任务 */
export async function createAgentTask(
  body: { report_id: string; task_type: string; source: Record<string, unknown>; instructions?: string; provider?: string }
): Promise<AgentTaskDto> {
  return apiPost<AgentTaskDto>("/api/v1/agent-tasks", body);
}

/** 获取 Agent 任务详情 */
export async function fetchAgentTask(taskId: string): Promise<AgentTaskDto> {
  return apiGet<AgentTaskDto>(`/api/v1/agent-tasks/${taskId}`);
}

/** 列出组织的 Agent 任务 */
export async function fetchOrgAgentTasks(
  orgId: string,
  query?: { cursor?: string; limit?: string }
): Promise<{ items: AgentTaskDto[]; next_cursor: string | null; has_more: boolean }> {
  const params = new URLSearchParams();
  if (query?.cursor) params.set("cursor", query.cursor);
  if (query?.limit) params.set("limit", query.limit);
  const qs = params.toString();
  return apiGet(`/api/v1/orgs/${orgId}/agent-tasks${qs ? `?${qs}` : ""}`);
}

/** 列出报告关联的 Agent 任务 */
export async function fetchReportAgentTasks(
  reportId: string,
  query?: { cursor?: string; limit?: string }
): Promise<{ items: AgentTaskDto[]; next_cursor: string | null; has_more: boolean }> {
  const params = new URLSearchParams();
  if (query?.cursor) params.set("cursor", query.cursor);
  if (query?.limit) params.set("limit", query.limit);
  const qs = params.toString();
  return apiGet(`/api/v1/reports/${reportId}/agent-tasks${qs ? `?${qs}` : ""}`);
}

/** 取消 Agent 任务 */
export async function cancelAgentTask(taskId: string): Promise<AgentTaskDto> {
  return apiPost<AgentTaskDto>(`/api/v1/agent-tasks/${taskId}/cancel`, {});
}

/** 仲裁 Agent 任务（多 provider 对比） */
export async function arbitrateAgentTask(
  taskId: string,
  body: { providers?: string[] }
): Promise<{
  arbitration_group_id: string;
  parent_task_id: string;
  providers: string[];
  child_task_ids: string[];
  status: string;
}> {
  return apiPost(`/api/v1/agent-tasks/${taskId}/arbitrate`, body);
}

/** 审批 Agent 任务 */
export async function approveAgentTask(taskId: string): Promise<AgentTaskDto> {
  return apiPost<AgentTaskDto>(`/api/v1/agent-tasks/${taskId}/approve`, {});
}

/** 拒绝 Agent 任务 */
export async function rejectAgentTask(taskId: string): Promise<AgentTaskDto> {
  return apiPost<AgentTaskDto>(`/api/v1/agent-tasks/${taskId}/reject`, {});
}

/** 从已审批的 Agent 任务创建草稿 PR */
export async function createDraftPR(taskId: string): Promise<{
  task_id: string;
  draft_pr: { pr_number: number; pr_url: string; branch_name: string };
}> {
  return apiPost(`/api/v1/agent-tasks/${taskId}/draft-pr`, {});
}

// =============================================================================
// 发布管理 (Releases)
// =============================================================================

/** 发布 DTO */
export interface ReleaseDto {
  id: string;
  organization_id: string;
  repository_id: string;
  version_tag: string;
  target_branch: string;
  head_sha: string;
  status: string;
  release_type: string;
  included_pr_ids: string[];
  release_recommendation: string | null;
  risk_summary: Record<string, unknown> | null;
  created_by: string | null;
  released_at: string | null;
  rolled_back_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** 发布分析报告 DTO */
export interface ReleaseReportDto {
  id: string;
  organization_id: string;
  repository_id: string;
  release_id: string;
  risk_level: string;
  release_recommendation: string;
  included_prs: unknown[];
  migration_risks: unknown[];
  feature_flag_recommendations: unknown[];
  monitoring_plan: unknown[];
  risk_justification: string | null;
  source_refs: unknown[];
  generated_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** 部署计划 DTO */
export interface RolloutPlanDto {
  id: string;
  organization_id: string;
  repository_id: string;
  release_id: string;
  rollout_strategy: string;
  rollout_steps: unknown[];
  rollback_steps: unknown[];
  approval_requirements: unknown[];
  rollback_triggers: unknown[];
  estimated_duration_minutes: number | null;
  uncertainty_notes: unknown[];
  created_at: string | null;
  updated_at: string | null;
}

/** 回滚计划 DTO */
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
  created_at: string | null;
  updated_at: string | null;
}

/** 发布门禁状态 DTO */
export interface ReleaseGateStatusDto {
  release_id: string;
  allowed: boolean;
  recommendation: string;
  blockers: Array<{ id: string; severity: string; title: string; category: string }>;
  required_approvals: Array<{ role: string; min_count: number; approved_count: number; satisfied: boolean }>;
  checked_at: string;
}

/** 创建发布 */
export async function createRelease(
  orgId: string,
  body: {
    repository_id: string;
    version_tag: string;
    target_branch?: string;
    head_sha?: string;
    release_type?: string;
    included_pr_ids?: string[];
  }
): Promise<ReleaseDto> {
  return apiPost<ReleaseDto>(`/api/v1/orgs/${orgId}/releases`, body);
}

/** 列出组织发布 */
export async function fetchReleases(
  orgId: string,
  query?: { repository_id?: string; status?: string; cursor?: string; limit?: string }
): Promise<{ items: ReleaseDto[]; next_cursor: string | null; has_more: boolean }> {
  const params = new URLSearchParams();
  if (query?.repository_id) params.set("repository_id", query.repository_id);
  if (query?.status) params.set("status", query.status);
  if (query?.cursor) params.set("cursor", query.cursor);
  if (query?.limit) params.set("limit", query.limit);
  const qs = params.toString();
  return apiGet(`/api/v1/orgs/${orgId}/releases${qs ? `?${qs}` : ""}`);
}

/** 获取发布详情 */
export async function fetchRelease(releaseId: string): Promise<ReleaseDto> {
  return apiGet<ReleaseDto>(`/api/v1/releases/${releaseId}`);
}

/** 分析发布 */
export async function analyzeRelease(
  releaseId: string
): Promise<{ report: ReleaseReportDto; rollout_plan: RolloutPlanDto }> {
  return apiPost(`/api/v1/releases/${releaseId}/analyze`, {});
}

/** 获取发布报告 */
export async function fetchReleaseReport(releaseId: string): Promise<ReleaseReportDto> {
  return apiGet<ReleaseReportDto>(`/api/v1/releases/${releaseId}/report`);
}

/** 获取部署计划 */
export async function fetchRolloutPlan(releaseId: string): Promise<RolloutPlanDto> {
  return apiGet<RolloutPlanDto>(`/api/v1/releases/${releaseId}/rollout-plan`);
}

/** 获取回滚计划 */
export async function fetchRollbackPlan(releaseId: string): Promise<RollbackPlanDto> {
  return apiGet<RollbackPlanDto>(`/api/v1/releases/${releaseId}/rollback-plan`);
}

/** 获取发布门禁状态 */
export async function fetchReleaseGateStatus(releaseId: string): Promise<ReleaseGateStatusDto> {
  return apiGet<ReleaseGateStatusDto>(`/api/v1/releases/${releaseId}/release-gate-status`);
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

// =============================================================================
// Autopilot 自动驾驶 (P7)
// =============================================================================

/** Gate 审批 DTO */
export interface AutopilotGateDto {
  gate_type: string;
  workflow_id: string;
  step_name: string;
  status: string;
  requested_at: string;
  responded_at: string | null;
  responded_by: string | null;
  reason: string | null;
}

/** Gate 列表响应 */
export interface AutopilotGatesResponse {
  items: AutopilotGateDto[];
  total: number;
}

/** Autopilot 配置 DTO */
export interface AutopilotConfigDto {
  org_id: string;
  gate_strategy: {
    release_gate_enabled: boolean;
    release_gate_steps: string[];
    high_risk_gate_enabled: boolean;
    high_risk_keywords: string[];
    gate_timeout_hours: number;
    gate_expiry_hours: number;
  };
  version: number;
  created_at: string;
  updated_at: string;
}

/** 回滚事件 DTO */
export interface RollbackEventDto {
  id: string;
  workflow_id: string;
  pr_id: string;
  reason: string;
  severity: string;
  result: string;
  created_at: string;
}

/** 异常项 DTO */
export interface AnomalyDto {
  type: string;
  current_value: number;
  baseline_value: number;
  threshold: number;
  message: string;
}

/** 回滚结果 DTO */
export interface RollbackResultDto {
  success: boolean;
  revert_pr_url: string | null;
  revert_commit_sha: string | null;
  incident_report_id: string;
  rolled_back_at: string;
}

/** 事件时间线项 */
export interface TimelineItemDto {
  timestamp: string;
  event: string;
  details: string;
}

/** 回滚详情 DTO（含事件报告） */
export interface RollbackDetailDto extends RollbackEventDto {
  incident_report?: {
    id: string;
    workflow_id: string;
    pr_id: string;
    org_id: string;
    anomalies: AnomalyDto[];
    rollback_result: RollbackResultDto;
    timeline: TimelineItemDto[];
    generated_at: string;
  };
}

/** 环境测试结果 DTO */
export interface EnvTestResultDto {
  passed: boolean;
  total_tests: number;
  passed_tests: number;
  failed_tests: number;
  duration: number;
  output: string;
  completed_at: string;
}

/** 环境配置 DTO */
export interface EnvConfigDto {
  auto_promote: boolean;
  smoke_test_command: string | null;
  integration_test_command: string | null;
  require_manual_approval: boolean;
}

/** 环境 DTO */
export interface EnvironmentDto {
  id: string;
  org_id: string;
  type: string;
  name: string;
  current_version: string | null;
  current_workflow_id: string | null;
  status: string;
  last_deployed_at: string | null;
  last_test_result: EnvTestResultDto | null;
  config: EnvConfigDto;
}

/** 推进记录 DTO */
export interface PromotionDto {
  id: string;
  workflow_id: string;
  org_id: string;
  from_environment: string;
  to_environment: string;
  status: string;
  version: string;
  started_at: string;
  completed_at: string | null;
  test_result: EnvTestResultDto | null;
  error: string | null;
}

/** 推进历史响应 */
export interface PromotionHistoryDto {
  items: PromotionDto[];
  total: number;
}

/** 交付指标 DTO */
export interface DeliveryMetricsDto {
  metrics: Record<string, unknown>;
  org_id: string;
  time_range: { from: string; to: string };
  generated_at: string;
}

/** 瓶颈分析 DTO */
export interface BottleneckAnalysisDto {
  bottlenecks: Array<{ step_name: string; avg_duration_hours: number; frequency: number; recommendation: string }>;
  step_durations: Array<{ step_name: string; avg_hours: number; p50_hours: number; p95_hours: number; count: number }>;
  org_id: string;
  generated_at: string;
}

/** 优化建议 DTO */
export interface RecommendationDto {
  type: string;
  priority: string;
  title: string;
  description: string;
  current_value: string;
  suggested_value: string;
  impact: string;
}

/** 优化建议响应 */
export interface RecommendationsResponseDto {
  recommendations: RecommendationDto[];
  org_id: string;
  generated_at: string;
}

/** 周报 DTO */
export interface WeeklyReportDto {
  summary: Record<string, unknown>;
  metrics: Record<string, unknown>;
  recommendations: RecommendationDto[];
  org_id: string;
  generated_at: string;
}

/** 趋势 DTO */
export interface TrendsDto {
  rollback_trend: Array<{ date: string; count: number }>;
  step_durations: Array<{ step_name: string; avg_hours: number; p50_hours: number; p95_hours: number; count: number }>;
  org_id: string;
  days: number;
  generated_at: string;
}

/** 获取待审批 Gate 列表 */
export async function fetchAutopilotGates(orgId: string): Promise<AutopilotGatesResponse> {
  return apiGet<AutopilotGatesResponse>(`/api/v1/orgs/${orgId}/autopilot/gates`);
}

/** 批准 Gate */
export async function approveAutopilotGate(
  orgId: string,
  body: { workflow_id: string; step_name: string; reason?: string }
): Promise<{ approved: boolean; workflow_id: string; step_name: string }> {
  return apiPost(`/api/v1/orgs/${orgId}/autopilot/gates/approve`, body);
}

/** 拒绝 Gate */
export async function rejectAutopilotGate(
  orgId: string,
  body: { workflow_id: string; step_name: string; reason: string }
): Promise<{ rejected: boolean; workflow_id: string; step_name: string }> {
  return apiPost(`/api/v1/orgs/${orgId}/autopilot/gates/reject`, body);
}

/** 获取 Autopilot 配置 */
export async function fetchAutopilotConfig(orgId: string): Promise<AutopilotConfigDto> {
  return apiGet<AutopilotConfigDto>(`/api/v1/orgs/${orgId}/autopilot/config`);
}

/** 更新 Autopilot 配置 */
export async function updateAutopilotConfig(
  orgId: string,
  body: {
    gate_strategy: {
      release_gate_enabled?: boolean;
      release_gate_steps?: string[];
      high_risk_gate_enabled?: boolean;
      high_risk_keywords?: string[];
      gate_timeout_hours?: number;
      gate_expiry_hours?: number;
    };
  }
): Promise<AutopilotConfigDto> {
  return apiPut<AutopilotConfigDto>(`/api/v1/orgs/${orgId}/autopilot/config`, body);
}

/** 获取回滚事件列表 */
export async function fetchRollbacks(
  orgId: string,
  limit?: number
): Promise<{ items: RollbackEventDto[] }> {
  const qs = limit ? `?limit=${limit}` : "";
  return apiGet(`/api/v1/orgs/${orgId}/autopilot/rollbacks${qs}`);
}

/** 获取回滚详情 */
export async function fetchRollbackDetail(
  orgId: string,
  rollbackId: string
): Promise<RollbackDetailDto> {
  return apiGet<RollbackDetailDto>(`/api/v1/orgs/${orgId}/autopilot/rollbacks/${rollbackId}`);
}

/** 手动触发回滚 */
export async function triggerManualRollback(
  orgId: string,
  body: { workflowId: string; reason?: string }
): Promise<{ workflow_id: string; org_id: string; success: boolean; incident_report_id: string; rolled_back_at: string }> {
  return apiPost(`/api/v1/orgs/${orgId}/autopilot/rollbacks`, body);
}

/** 获取环境列表 */
export async function fetchEnvironments(orgId: string): Promise<EnvironmentDto[]> {
  return apiGet<EnvironmentDto[]>(`/api/v1/orgs/${orgId}/autopilot/environments`);
}

/** 获取环境详情 */
export async function fetchEnvironment(orgId: string, type: string): Promise<EnvironmentDto> {
  return apiGet<EnvironmentDto>(`/api/v1/orgs/${orgId}/autopilot/environments/${type}`);
}

/** 触发推进 */
export async function triggerPromotion(
  orgId: string,
  body: { from: string; to?: string; workflow_id?: string }
): Promise<PromotionDto> {
  return apiPost<PromotionDto>(`/api/v1/orgs/${orgId}/autopilot/promotions`, body);
}

/** 获取推进历史 */
export async function fetchPromotionHistory(
  orgId: string,
  limit?: number
): Promise<PromotionHistoryDto> {
  const qs = limit ? `?limit=${limit}` : "";
  return apiGet<PromotionHistoryDto>(`/api/v1/orgs/${orgId}/autopilot/promotions${qs}`);
}

/** 获取交付指标 */
export async function fetchDeliveryMetrics(
  orgId: string,
  from?: string,
  to?: string
): Promise<DeliveryMetricsDto> {
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const qs = params.toString();
  return apiGet<DeliveryMetricsDto>(`/api/v1/orgs/${orgId}/autopilot/analytics/metrics${qs ? `?${qs}` : ""}`);
}

/** 获取瓶颈分析 */
export async function fetchBottlenecks(orgId: string): Promise<BottleneckAnalysisDto> {
  return apiGet<BottleneckAnalysisDto>(`/api/v1/orgs/${orgId}/autopilot/analytics/bottlenecks`);
}

/** 获取优化建议 */
export async function fetchRecommendations(orgId: string): Promise<RecommendationsResponseDto> {
  return apiGet<RecommendationsResponseDto>(`/api/v1/orgs/${orgId}/autopilot/analytics/recommendations`);
}

/** 获取周报数据 */
export async function fetchWeeklyReport(orgId: string): Promise<WeeklyReportDto> {
  return apiGet<WeeklyReportDto>(`/api/v1/orgs/${orgId}/autopilot/analytics/weekly-report`);
}

/** 获取趋势数据 */
export async function fetchTrends(
  orgId: string,
  days?: number
): Promise<TrendsDto> {
  const qs = days ? `?days=${days}` : "";
  return apiGet<TrendsDto>(`/api/v1/orgs/${orgId}/autopilot/analytics/trends${qs}`);
}
