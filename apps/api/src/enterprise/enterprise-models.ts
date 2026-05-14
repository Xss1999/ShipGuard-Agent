// ============================================================
// 企业级治理模块 - 类型定义
// ============================================================
// TODO: 将核心类型迁移至 @shipguard/shared 包

/** SSO 协议类型 */
export type SSOProvider = "saml" | "oidc";

/** SSO 配置 */
export interface SSOConfig {
  id: string;
  orgId: string;
  /** 协议类型：saml 或 oidc */
  provider: SSOProvider;
  /** 登录入口 URL（SAML）或授权端点（OIDC） */
  entryPoint: string;
  /** SAML 实体 ID 或 OIDC Client ID */
  issuer: string;
  /** SAML X.509 签名证书（PEM 格式）或 OIDC Client Secret */
  cert: string;
  /** SSO 回调地址 */
  callbackUrl: string;
  /** 是否启用 */
  enabled: boolean;
  /** 创建时间 */
  createdAt?: string;
  /** 更新时间 */
  updatedAt?: string;
}

/** SSO 回调验证结果 */
export interface SSOCallbackResult {
  userId: string;
  email: string;
  name: string;
  /** SSO 提供商 */
  provider: SSOProvider;
  /** 在 SSO 提供商中的用户唯一标识 */
  providerId: string;
}

/** SCIM 用户（符合 SCIM 2.0 RFC 7643） */
export interface SCIMUser {
  /** 外部系统（IdP）中的用户 ID */
  externalId: string;
  /** SCIM 用户名 */
  userName: string;
  /** 显示名称 */
  displayName: string;
  /** 邮箱列表 */
  emails: Array<{ value: string; primary: boolean; type: string }>;
  /** 是否活跃 */
  active: boolean;
  /** SCIM 内部 ID */
  id?: string;
  /** 额外属性 */
  [key: string]: unknown;
}

/** SCIM 用户创建请求 */
export interface SCIMCreateUserRequest {
  externalId: string;
  userName: string;
  displayName?: string;
  emails: Array<{ value: string; primary?: boolean; type?: string }>;
  active?: boolean;
}

/** SCIM 用户更新请求 */
export interface SCIMUpdateUserRequest {
  externalId?: string;
  userName?: string;
  displayName?: string;
  emails?: Array<{ value: string; primary?: boolean; type?: string }>;
  active?: boolean;
}

/** SCIM 列表响应 */
export interface SCIMListResponse<T> {
  schemas: string[];
  totalResults: number;
  startIndex: number;
  itemsPerPage: number;
  Resources: T[];
}

// ============================================================
// 细粒度权限（扩展现有权限系统）
// ============================================================

/** 细粒度权限字符串 — 扩展自 authz/permissions.ts 的 Permission 类型 */
export type FineGrainedPermission =
  // 仓库权限
  | "repo:read"
  | "repo:write"
  | "repo:manage"
  | "repo:rules"
  | "repo:admin"
  // 组织管理
  | "org:manage"
  | "org:members"
  | "member:invite"
  | "member:remove"
  | "member:role"
  // 策略管理
  | "policy:manage"
  | "policy:read"
  | "policy:write"
  // 安全策略
  | "security:manage"
  | "security:read"
  // 发布审批
  | "release:approve"
  | "release:manage"
  | "release:read"
  // 分析报告
  | "report:read"
  | "report:write"
  | "report:feedback"
  | "report:manage"
  // Agent 任务
  | "agent:read"
  | "agent:create"
  | "agent:approve"
  | "agent:reject"
  // 运维
  | "ops:read"
  | "ops:manage"
  // 审计
  | "audit:read"
  | "audit:export"
  | "audit:manage"
  // 企业功能
  | "sso:manage"
  | "sso:read"
  | "scim:manage"
  | "compliance:read"
  | "compliance:manage"
  | "llm:configure"
  | "llm:read"
  | "data:residency:manage"
  | "data:residency:read";

/** 所有细粒度权限的完整列表 */
export const ALL_FINE_GRAINED_PERMISSIONS: FineGrainedPermission[] = [
  "repo:read",
  "repo:write",
  "repo:manage",
  "repo:rules",
  "repo:admin",
  "org:manage",
  "org:members",
  "member:invite",
  "member:remove",
  "member:role",
  "policy:manage",
  "policy:read",
  "policy:write",
  "security:manage",
  "security:read",
  "release:approve",
  "release:manage",
  "release:read",
  "report:read",
  "report:write",
  "report:feedback",
  "report:manage",
  "agent:read",
  "agent:create",
  "agent:approve",
  "agent:reject",
  "ops:read",
  "ops:manage",
  "audit:read",
  "audit:export",
  "audit:manage",
  "sso:manage",
  "sso:read",
  "scim:manage",
  "compliance:read",
  "compliance:manage",
  "llm:configure",
  "llm:read",
  "data:residency:manage",
  "data:residency:read"
];

/** 权限分组定义（用于 UI 展示） */
export const PERMISSION_GROUPS: Record<string, FineGrainedPermission[]> = {
  "仓库管理": ["repo:read", "repo:write", "repo:manage", "repo:rules", "repo:admin"],
  "组织管理": ["org:manage", "org:members", "member:invite", "member:remove", "member:role"],
  "策略管理": ["policy:manage", "policy:read", "policy:write", "security:manage", "security:read"],
  "发布管理": ["release:approve", "release:manage", "release:read"],
  "分析报告": ["report:read", "report:write", "report:feedback", "report:manage"],
  "Agent 任务": ["agent:read", "agent:create", "agent:approve", "agent:reject"],
  "运维": ["ops:read", "ops:manage"],
  "审计": ["audit:read", "audit:export", "audit:manage"],
  "SSO/SCIM": ["sso:manage", "sso:read", "scim:manage"],
  "合规": ["compliance:read", "compliance:manage"],
  "LLM 配置": ["llm:configure", "llm:read"],
  "数据驻留": ["data:residency:manage", "data:residency:read"]
};

// ============================================================
// 自定义角色
// ============================================================

/** 自定义角色 */
export interface CustomRole {
  id: string;
  orgId: string;
  /** 角色名称（组织内唯一） */
  name: string;
  /** 角色描述 */
  description: string;
  /** 分配的权限列表 */
  permissions: FineGrainedPermission[];
  /** 是否为组织默认角色 */
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 创建自定义角色请求 */
export interface CreateCustomRoleRequest {
  name: string;
  description: string;
  permissions: FineGrainedPermission[];
  isDefault?: boolean;
}

/** 更新自定义角色请求 */
export interface UpdateCustomRoleRequest {
  name?: string;
  description?: string;
  permissions?: FineGrainedPermission[];
  isDefault?: boolean;
}

/** 角色分配 */
export interface RoleAssignment {
  userId: string;
  roleId: string;
  assignedAt: string;
  assignedBy: string;
}

// ============================================================
// 内置角色定义
// ============================================================

/** 内置角色及其默认权限 */ // TODO: Move to @shipguard/shared
export interface BuiltInRoleDefinition {
  name: string;
  description: string;
  permissions: FineGrainedPermission[];
  isSystem: true;
}

/** 所有内置角色的完整权限定义 */
export const BUILT_IN_ROLES: Record<string, BuiltInRoleDefinition> = {
  owner: {
    name: "所有者",
    description: "组织最高权限，拥有所有功能的完全控制权",
    permissions: ALL_FINE_GRAINED_PERMISSIONS,
    isSystem: true
  },
  admin: {
    name: "管理员",
    description: "组织管理员，除所有者权限外的几乎所有权限",
    permissions: [
      "repo:read", "repo:write", "repo:manage", "repo:rules",
      "org:manage", "org:members", "member:invite", "member:remove", "member:role",
      "policy:manage", "policy:read", "policy:write",
      "release:read", "release:manage", "release:approve",
      "report:read", "report:write", "report:feedback", "report:manage",
      "agent:read", "agent:create", "agent:approve", "agent:reject",
      "ops:read", "ops:manage",
      "audit:read", "audit:export",
      "sso:manage", "sso:read", "scim:manage",
      "compliance:read", "compliance:manage",
      "llm:configure", "llm:read",
      "data:residency:manage", "data:residency:read"
    ],
    isSystem: true
  },
  maintainer: {
    name: "维护者",
    description: "仓库维护者，可管理仓库、规则和发布",
    permissions: [
      "repo:read", "repo:write", "repo:manage", "repo:rules",
      "report:read", "report:write", "report:feedback",
      "agent:read", "agent:create", "agent:approve", "agent:reject",
      "release:read", "release:manage",
      "policy:read", "policy:write",
      "ops:read",
      "audit:read"
    ],
    isSystem: true
  },
  reviewer: {
    name: "审查者",
    description: "代码审查者，可查看仓库、报告和审批 Agent 任务",
    permissions: [
      "repo:read",
      "report:read", "report:write", "report:feedback",
      "agent:read", "agent:approve", "agent:reject",
      "release:read",
      "policy:read",
      "ops:read"
    ],
    isSystem: true
  },
  viewer: {
    name: "观察者",
    description: "只读权限，可查看公开报告和分析结果",
    permissions: [
      "repo:read",
      "report:read",
      "agent:read",
      "release:read",
      "ops:read"
    ],
    isSystem: true
  }
};

// ============================================================
// LLM 配置（BYO 模型）
// ============================================================

/** LLM 提供商配置 */
export interface LLMProviderConfig {
  id: string;
  orgId: string;
  /** 提供商名称：openai | anthropic | deepseek | custom */
  providerName: string;
  /** API Key（存储时加密） */
  apiKey: string;
  /** API 基础 URL */
  baseUrl: string;
  /** 模型名称 */
  modelName: string;
  /** 是否启用 */
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 创建 LLM 配置请求 */
export interface CreateLLMConfigRequest {
  providerName: string;
  apiKey: string;
  baseUrl: string;
  modelName: string;
  enabled?: boolean;
}

/** LLM 提供商信息（前端展示用） */
export interface LLMProviderInfo {
  providerName: string;
  displayName: string;
  defaultBaseUrl: string;
  defaultModels: string[];
  description: string;
}

/** 支持的 LLM 提供商列表 */
export const LLM_PROVIDERS: LLMProviderInfo[] = [
  {
    providerName: "openai",
    displayName: "OpenAI",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModels: ["gpt-4o", "gpt-4-turbo", "gpt-3.5-turbo"],
    description: "OpenAI GPT 系列模型"
  },
  {
    providerName: "anthropic",
    displayName: "Anthropic",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultModels: ["claude-sonnet-4-20250514", "claude-opus-4-20250514", "claude-haiku-3-5"],
    description: "Anthropic Claude 系列模型"
  },
  {
    providerName: "deepseek",
    displayName: "DeepSeek",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultModels: ["deepseek-chat", "deepseek-reasoner"],
    description: "DeepSeek 系列模型"
  },
  {
    providerName: "custom",
    displayName: "自定义",
    defaultBaseUrl: "",
    defaultModels: [],
    description: "兼容 OpenAI API 的自定义模型提供商"
  }
];

// ============================================================
// 数据驻留配置
// ============================================================

/** 数据驻留区域 */
export type DataRegion = "us" | "eu" | "cn";

/** 数据驻留配置 */
export interface DataResidencyConfig {
  orgId: string;
  /** 数据存储区域 */
  region: DataRegion;
  /** 是否强制实施数据驻留策略 */
  enforced: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 更新数据驻留请求 */
export interface UpdateDataResidencyRequest {
  region: DataRegion;
  enforced?: boolean;
}

// ============================================================
// 合规报告
// ============================================================

/** 合规报告类型 */
export type ComplianceReportType = "soc2" | "iso27001";

/** 合规控制评估结果 */
export type ControlAssessment = "pass" | "fail" | "warning" | "not_applicable";

/** 控制评估项 */
export interface ControlEvaluation {
  /** 控制编号（如 SOC2-CC1.1, ISO-A.5.1.1） */
  controlId: string;
  /** 控制领域 */
  category: string;
  /** 控制描述 */
  description: string;
  /** 评估结果 */
  assessment: ControlAssessment;
  /** 评估详情 */
  details: string;
  /** 证据/备注 */
  evidence: string;
}

/** 合规评分 */
export interface ComplianceScore {
  overall: number;        // 0-100
  byCategory: Record<string, number>;
  totalControls: number;
  passedControls: number;
  failedControls: number;
  warningControls: number;
}

/** 合规报告 */
export interface ComplianceReport {
  id: string;
  orgId: string;
  /** 报告类型 */
  reportType: ComplianceReportType;
  /** 生成状态 */
  status: "generating" | "completed" | "failed";
  /** 生成时间 */
  generatedAt: string;
  /** 控制评估结果 */
  controls: ControlEvaluation[];
  /** 合规评分 */
  score: ComplianceScore;
  /** 发现项（不安全或不完整的控制项摘要） */
  findings: string[];
  /** 错误信息（当 status === 'failed' 时） */
  error?: string;
  /** 报告有效截止日期 */
  validUntil: string;
}

/** 生成合规报告请求 */
export interface GenerateComplianceReportRequest {
  reportType: ComplianceReportType;
}

// ============================================================
// 审计导出
// ============================================================

/** 审计导出格式 */
export type AuditExportFormat = "json" | "csv";

/** 审计导出过滤条件 */
export interface AuditExportFilters {
  orgId: string;
  format: AuditExportFormat;
  /** 起始时间（ISO 8601） */
  from?: string;
  /** 截止时间（ISO 8601） */
  to?: string;
  /** 过滤操作类型（如 "rule.created", "member.invited"） */
  action?: string;
  /** 过滤资源类型（如 "repository", "member"） */
  resourceType?: string;
  /** 过滤操作用户 ID */
  userId?: string;
  /** 分页限制（默认 5000） */
  limit?: number;
}

/** 审计统计摘要 */
export interface AuditStats {
  totalEvents: number;
  periodStart: string;
  periodEnd: string;
  /** 按操作类型分组计数 */
  byAction: Record<string, number>;
  /** 按资源类型分组计数 */
  byResourceType: Record<string, number>;
  /** 按用户分组计数 */
  byUser: Record<string, number>;
  /** 每日事件趋势 */
  dailyTrend: Array<{ date: string; count: number }>;
}

/** 审计日志条目（用于导出） */
export interface AuditLogExportEntry {
  id: string;
  createdAt: string;
  actorType: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata?: Record<string, unknown>;
}

// ============================================================
// SSO 登录请求/响应 DTO
// ============================================================

/** SSO 配置 DTO */
export interface ConfigureSSORequest {
  provider: SSOProvider;
  entryPoint: string;
  issuer: string;
  cert: string;
  callbackUrl: string;
  enabled?: boolean;
}

/** SSO 登录初始化响应 */
export interface SSOLoginResponse {
  /** SSO 提供商登录重定向 URL */
  redirectUrl: string;
  /** 状态令牌（用于防 CSRF） */
  state: string;
}

// ============================================================
// SCIM 响应 Schema
// ============================================================

/** SCIM 标准 Schema URN */
export const SCIM_SCHEMAS = {
  USER: "urn:ietf:params:scim:schemas:core:2.0:User",
  LIST_RESPONSE: "urn:ietf:params:scim:schemas:core:2.0:ListResponse",
  ERROR: "urn:ietf:params:scim:api:messages:2.0:Error"
} as const;

/** SCIM 错误响应 */
export interface SCIMErrorResponse {
  schemas: string[];
  detail: string;
  status: number;
  scimType?: string;
}
