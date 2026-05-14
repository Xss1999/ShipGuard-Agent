// ============================================================================
// Policy-as-Code Engine — 类型定义（本地版本）
// TODO: 后续迁移到 @shipguard/shared 共享包
// ============================================================================

// ---- 条件操作符 ----
/** 策略条件支持的操作符 */
export type PolicyOperator =
  | "eq"     // 等于
  | "neq"    // 不等于
  | "gt"     // 大于
  | "gte"    // 大于等于
  | "lt"     // 小于
  | "lte"    // 小于等于
  | "contains"  // 包含（字符串/数组）
  | "matches"   // 正则匹配
  | "in";        // 属于集合

// ---- 策略动作 ----
/**
 * 策略命中后执行的动作类型：
 * - block: 阻断合入
 * - require_approval: 要求指定角色审批
 * - require_additional_review: 要求额外 reviewer 审查
 * - notify: 发送通知
 * - warn: 仅警告，不阻断
 */
export type PolicyAction =
  | "block"
  | "require_approval"
  | "require_additional_review"
  | "notify"
  | "warn";

// ---- 策略严重性 ----
/** 策略严重性级别 */
export type PolicySeverity =
  | "critical"
  | "high"
  | "medium"
  | "low";

/**
 * 严重性权重映射：critical > high > medium > low
 * 用于在多个策略冲突时取最严重的级别
 */
export const SEVERITY_WEIGHT: Record<PolicySeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

// ---- 策略条件 ----
/**
 * 单个策略条件
 * field 支持点分隔路径，如 "pr.changedFilesCount"、"findings.critical.count"
 */
export interface PolicyCondition {
  /** 评估上下文字段路径（dot-notation 访问） */
  field: string;
  /** 操作符 */
  operator: PolicyOperator;
  /** 比较值 */
  value: unknown;
}

// ---- 策略记录 ----
/**
 * 一条持久化的交付策略
 *
 * condition 数组之间为 AND 逻辑 — 所有条件都必须满足才触发动作。
 * 单个 condition 的语义由 operator 决定。
 */
export interface PolicyRecord {
  id: string;
  organizationId: string;
  /** 可读名称，如 "Auth Module 2-Reviewer Rule" */
  name: string;
  /** 策略说明文档 */
  description: string;
  /** 条件列表（AND 逻辑） */
  condition: PolicyCondition[];
  /** 命中后执行的动作 */
  action: PolicyAction;
  /** 严重性 */
  severity: PolicySeverity;
  /** 是否启用 */
  enabled: boolean;
  /** 策略版本号（每次修改 +1） */
  version: number;
  /** 创建时间 */
  createdAt: Date;
  /** 最近更新时间 */
  updatedAt: Date;
}

// ---- 策略评估上下文 ----
/**
 * 单次策略评估的完整上下文快照
 * 传递给 PolicyEvaluator 进行条件匹配
 */
export interface PolicyEvaluationContext {
  /** 所属组织 ID */
  organizationId: string;
  /** 仓库 ID */
  repositoryId?: string | null;
  /** Pull Request 数据 */
  pr: PrContext;
  /** 仓库元数据 */
  repo: RepoContext;
  /** 分析 findings */
  findings: FindingContext;
  /** CI 检查结果 */
  ciResults: CiContext;
  /** 部署策略信息 */
  deployment?: DeploymentContext | null;
  /** 额外自定义上下文（扩展字段） */
  extra?: Record<string, unknown>;
}

/** Pull Request 级别上下文 */
export interface PrContext {
  /** PR 标题 */
  title: string;
  /** PR 描述 */
  description?: string | null;
  /** 源分支 */
  headBranch: string;
  /** 目标分支 */
  baseBranch: string;
  /** 作者登录名 */
  authorLogin?: string | null;
  /** 变更文件数量 */
  changedFilesCount: number;
  /** 新增行数 */
  additions: number;
  /** 删除行数 */
  deletions: number;
  /** 变更文件路径列表 */
  changedFiles: string[];
  /** 已批准的 reviewer 数量 */
  approvedReviewersCount: number;
  /** 是否启用自动合入 */
  autoMergeEnabled: boolean;
}

/** 仓库级别上下文 */
export interface RepoContext {
  /** 仓库全名（owner/repo） */
  fullName: string;
  /** 默认分支 */
  defaultBranch: string;
  /** 主要语言 */
  primaryLanguage?: string | null;
}

/** 分析 finding 上下文 */
export interface FindingContext {
  /** finding 总数 */
  totalCount: number;
  /** 按严重性分组的计数 */
  bySeverity: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  /** 包含安全相关 finding */
  hasSecurityFindings: boolean;
  /** 安全 finding 中最高严重性 */
  maxSecuritySeverity?: PolicySeverity | null;
  /** finding 影响的文件路径列表 */
  affectedFiles: string[];
}

/** CI 检查上下文 */
export interface CiContext {
  /** 总检查数 */
  totalChecks: number;
  /** 成功检查数 */
  passedChecks: number;
  /** 失败检查数 */
  failedChecks: number;
  /** 是否有 dry-run 迁移检查通过 */
  dryRunMigrationPassed: boolean;
  /** 是否包含 canary 部署检查 */
  hasCanaryCheck: boolean;
  /** 是否有工程计划审批 */
  hasEngineeringPlanApproval: boolean;
}

/** 部署策略上下文 */
export interface DeploymentContext {
  /** 部署策略类型 */
  strategy: "rolling" | "canary" | "blue_green" | "all_at_once";
  /** 是否使用 canary */
  usesCanary: boolean;
}

// ---- 策略违规 ----
/**
 * 单条违规记录
 */
export interface PolicyViolation {
  /** 触发违规的策略 ID */
  policyId: string;
  /** 策略名称 */
  policyName: string;
  /** 违规描述 */
  description: string;
  /** 未通过的字段 */
  failedField: string;
  /** 期望值 */
  expectedValue: unknown;
  /** 实际值 */
  actualValue: unknown;
}

// ---- 策略评估结果 ----
/**
 * 单条策略的评估结果
 */
export interface PolicyEvaluationResult {
  /** 策略 ID */
  policyId: string;
  /** 策略名称 */
  policyName: string;
  /** 是否通过（所有条件满足 => 通过） */
  passed: boolean;
  /** 违规详情（未通过时填充） */
  violations: PolicyViolation[];
  /** 策略严重性 */
  severity: PolicySeverity;
  /** 策略动作 */
  action: PolicyAction;
  /** 人类可读的评估消息 */
  message: string;
}

// ---- 策略模板 ----
/**
 * 内置策略模板定义
 * 用户可以基于模板快速创建策略，并覆盖默认值
 */
export interface PolicyTemplate {
  /** 模板唯一名称（slug） */
  name: string;
  /** 模板可读名称 */
  displayName: string;
  /** 模板描述 */
  description: string;
  /** 默认条件 */
  defaultCondition: PolicyCondition[];
  /** 默认动作 */
  defaultAction: PolicyAction;
  /** 默认严重性 */
  defaultSeverity: PolicySeverity;
  /** 模板适用场景标签 */
  tags: string[];
}

// ---- 策略创建/更新输入 ----
/** 创建策略输入 */
export interface CreatePolicyInput {
  name: string;
  description: string;
  condition: PolicyCondition[];
  action: PolicyAction;
  severity: PolicySeverity;
  enabled?: boolean;
}

/** 更新策略输入（所有字段可选，仅更新传入字段） */
export interface UpdatePolicyInput {
  name?: string;
  description?: string;
  condition?: PolicyCondition[];
  action?: PolicyAction;
  severity?: PolicySeverity;
  enabled?: boolean;
}

// ---- 策略列表过滤/分页 ----
/** 策略列表过滤器 */
export interface PolicyFilters {
  /** 是否仅返回启用的策略 */
  enabled?: boolean;
  /** 按动作过滤 */
  action?: PolicyAction;
  /** 按严重性过滤 */
  severity?: PolicySeverity;
  /** 按名称模糊搜索 */
  search?: string;
}

/** 策略分页结果 */
export interface PolicyListResult {
  items: PolicyRecord[];
  next_cursor: string | null;
  has_more: boolean;
}

// ---- 工具函数 ----
/**
 * 验证 PolicyCondition 的结构合法性
 */
export function isValidCondition(cond: unknown): cond is PolicyCondition {
  if (!cond || typeof cond !== "object") return false;
  const c = cond as Record<string, unknown>;
  if (typeof c.field !== "string" || c.field.length === 0) return false;
  const validOps: PolicyOperator[] = [
    "eq", "neq", "gt", "gte", "lt", "lte",
    "contains", "matches", "in",
  ];
  if (!validOps.includes(c.operator as PolicyOperator)) return false;
  // value 可以是任意值，但 matches 要求是 string
  if (c.operator === "matches" && typeof c.value !== "string") return false;
  if (c.operator === "in" && !Array.isArray(c.value)) return false;
  return true;
}

/**
 * 验证 PolicyAction 是否合法
 */
export function isValidAction(action: unknown): action is PolicyAction {
  return (
    typeof action === "string" &&
    ["block", "require_approval", "require_additional_review", "notify", "warn"].includes(
      action
    )
  );
}

/**
 * 验证 PolicySeverity 是否合法
 */
export function isValidSeverity(severity: unknown): severity is PolicySeverity {
  return (
    typeof severity === "string" &&
    ["critical", "high", "medium", "low"].includes(severity)
  );
}
