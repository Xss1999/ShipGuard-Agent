// ============================================================================
// T25 - Autonomous Delivery Workflow — 数据模型与类型定义
// 定义工作流引擎所需的全部 TypeScript 类型、接口和枚举
// ============================================================================

// ============================================================================
// TODO: 以下类型后续迁移到 @shipguard/shared 包中
// ============================================================================

// ============================================================================
// 步骤名称枚举
// ============================================================================

/** 工作流步骤名称 —— 涵盖从 Issue 到 Post-release 的 12 步完整流水线 */
export type WorkflowStepName =
  | "issue_parse"
  | "plan_generate"
  | "risk_assess"
  | "agent_implement"
  | "test_generate"
  | "pr_create"
  | "evidence_pack"
  | "human_review"
  | "merge"
  | "release_guard"
  | "observe"
  | "post_report";

/** 所有步骤名称的有序数组（按标准流水线顺序） */
export const ALL_WORKFLOW_STEPS: WorkflowStepName[] = [
  "issue_parse",
  "plan_generate",
  "risk_assess",
  "agent_implement",
  "test_generate",
  "pr_create",
  "evidence_pack",
  "human_review",
  "merge",
  "release_guard",
  "observe",
  "post_report",
];

/** 步骤名称的中文显示标签 */
export const STEP_DISPLAY_NAMES: Record<WorkflowStepName, string> = {
  issue_parse: "Issue 解析",
  plan_generate: "计划生成",
  risk_assess: "风险评估",
  agent_implement: "Agent 执行",
  test_generate: "测试生成",
  pr_create: "PR 创建",
  evidence_pack: "证据打包",
  human_review: "人工审核",
  merge: "合并",
  release_guard: "发布守卫",
  observe: "发布观察",
  post_report: "发布后报告",
};

// ============================================================================
// 状态枚举
// ============================================================================

/** 工作流整体状态 */
export type WorkflowStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "paused";

/** 单个步骤的执行状态 */
export type StepStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "waiting_approval";

/** 工作流触发来源类型 */
export type WorkflowSourceType = "issue" | "pr" | "manual";

// ============================================================================
// 记录结构
// ============================================================================

/** 工作流主记录 */
export interface DeliveryWorkflowRecord {
  /** 工作流唯一 ID */
  id: string;
  /** 组织 ID */
  orgId: string;
  /** 仓库 ID（可为 null，兼容跨仓库场景） */
  repoId: string | null;
  /** 使用的定义 ID（如 "standard_delivery"） */
  definitionId: string;
  /** 触发来源类型 */
  sourceType: WorkflowSourceType;
  /** 来源实体 ID（Issue/PR 编号或人工触发 reference） */
  sourceId: string;
  /** 工作流整体状态 */
  status: WorkflowStatus;
  /** 当前执行到的步骤名称 */
  currentStep: WorkflowStepName | null;
  /** 扩展元数据（如优先级、标签、上下文等） */
  metadata: Record<string, unknown>;
  /** 创建时间 */
  createdAt: Date;
  /** 更新时间 */
  updatedAt: Date;
}

/** 步骤执行记录 */
export interface WorkflowStepExecutionRecord {
  /** 执行记录唯一 ID */
  id: string;
  /** 所属工作流 ID */
  workflowId: string;
  /** 步骤名称 */
  stepName: WorkflowStepName;
  /** 步骤状态 */
  status: StepStatus;
  /** 步骤产出的证据数据（JSONB） */
  evidence: Record<string, unknown>;
  /** 该步骤的置信度评分 (0–100) */
  confidence: number;
  /** 审计日志（JSONB 数组） */
  auditLog: AuditLogEntry[];
  /** 审批人 ID（human_review 步骤） */
  approvedBy: string | null;
  /** 审批时间 */
  approvedAt: Date | null;
  /** 步骤开始时间 */
  startedAt: Date | null;
  /** 步骤完成时间 */
  completedAt: Date | null;
  /** 错误信息（失败时填充） */
  error: string | null;
}

/** 单条审计日志 */
export interface AuditLogEntry {
  timestamp: string;
  event: string;
  details: Record<string, unknown>;
}

// ============================================================================
// 工作流定义结构
// ============================================================================

/** 工作流中单个步骤的定义 */
export interface WorkflowStepDefinition {
  /** 步骤名称 */
  name: WorkflowStepName;
  /** 步骤序号（从 0 开始，用于排序） */
  order: number;
  /** 是否需要人工审批才能进入下一步 */
  requiredApproval: boolean;
  /** 自动推进条件（若无需审批，此条件决定是否自动前进） */
  autoAdvanceCondition?: string;
  /** 步骤超时（毫秒），0 表示无超时 */
  timeoutMs: number;
  /** 步骤描述 */
  description: string;
}

/** 完整的工作流定义 */
export interface WorkflowDefinition {
  /** 定义唯一标识（如 "standard_delivery"） */
  id: string;
  /** 定义名称（面向用户） */
  name: string;
  /** 定义描述 */
  description: string;
  /** 有序步骤列表 */
  steps: WorkflowStepDefinition[];
  /** 默认超时（毫秒），用于未单独指定超时的步骤 */
  defaultTimeoutMs: number;
  /** 适用场景标签 */
  tags: string[];
}

// ============================================================================
// 输入/输出结构
// ============================================================================

/** 启动工作流输入 */
export interface StartWorkflowInput {
  /** 组织 ID */
  orgId: string;
  /** 仓库 ID */
  repoId: string;
  /** 工作流定义 ID（默认 "standard_delivery"） */
  definitionId?: string;
  /** 触发来源类型 */
  sourceType: WorkflowSourceType;
  /** 来源实体 ID */
  sourceId: string;
  /** 扩展元数据 */
  metadata?: Record<string, unknown>;
}

/** 步骤执行结果 */
export interface StepExecutionResult {
  /** 是否执行成功 */
  success: boolean;
  /** 步骤产出的证据 */
  evidence: Record<string, unknown>;
  /** 置信度 (0–100) */
  confidence: number;
  /** 审计日志条目 */
  auditLog: AuditLogEntry[];
  /** 若失败，可选的错误信息 */
  error?: string;
}

// ============================================================================
// 步骤上下文（传递给每个步骤 handler）
// ============================================================================

/** 步骤执行上下文 —— 包含工作流当前状态及所有历史步骤数据 */
export interface StepHandlerContext {
  /** 工作流记录 */
  workflow: DeliveryWorkflowRecord;
  /** 当前步骤名称 */
  stepName: WorkflowStepName;
  /** 所有已完成步骤的执行记录（按顺序） */
  completedSteps: WorkflowStepExecutionRecord[];
  /** 组织 ID */
  orgId: string;
  /** 仓库 ID */
  repoId: string | null;
}

// ============================================================================
// 过滤与分页
// ============================================================================

/** 工作流列表过滤条件 */
export interface WorkflowFilters {
  /** 按工作流状态过滤 */
  status?: WorkflowStatus;
  /** 按定义 ID 过滤 */
  definitionId?: string;
  /** 按来源类型过滤 */
  sourceType?: WorkflowSourceType;
  /** 全文搜索（metadata 内容） */
  search?: string;
}

/** 工作流分页参数 */
export interface WorkflowPagination {
  /** 游标（上一页最后一条记录的 ID） */
  cursor?: string;
  /** 每页大小（默认 20，最大 100） */
  limit?: number;
}

/** 工作流列表结果 */
export interface WorkflowListResult {
  items: DeliveryWorkflowRecord[];
  next_cursor: string | null;
  has_more: boolean;
}

// ============================================================================
// 状态机转换规则
// ============================================================================

/** 工作流允许的状态转换映射 */
export const WORKFLOW_TRANSITIONS: Record<WorkflowStatus, WorkflowStatus[]> = {
  pending: ["running", "cancelled"],
  running: ["completed", "failed", "paused", "cancelled"],
  paused: ["running", "cancelled"],
  completed: [],   // 终态
  failed: [],      // 终态
  cancelled: [],   // 终态
};

/** 步骤允许的状态转换映射 */
export const STEP_TRANSITIONS: Record<StepStatus, StepStatus[]> = {
  pending: ["running", "skipped"],
  running: ["completed", "failed", "waiting_approval"],
  waiting_approval: ["completed", "failed"],
  completed: [],   // 终态
  failed: [],      // 终态
  skipped: [],     // 终态
};

// ============================================================================
// 合法性校验
// ============================================================================

/** 校验工作流状态转换是否合法 */
export function isValidWorkflowTransition(
  from: WorkflowStatus,
  to: WorkflowStatus
): boolean {
  const allowed = WORKFLOW_TRANSITIONS[from];
  return allowed !== undefined && allowed.includes(to);
}

/** 校验步骤状态转换是否合法 */
export function isValidStepTransition(
  from: StepStatus,
  to: StepStatus
): boolean {
  const allowed = STEP_TRANSITIONS[from];
  return allowed !== undefined && allowed.includes(to);
}

/** 校验步骤名称是否合法 */
export function isValidStepName(name: string): name is WorkflowStepName {
  return (ALL_WORKFLOW_STEPS as string[]).includes(name);
}

// ============================================================================
// DTO（API 响应转换用）
// ============================================================================

/** 工作流记录 API 响应 DTO */
export interface WorkflowDto {
  id: string;
  org_id: string;
  repo_id: string | null;
  definition_id: string;
  source_type: WorkflowSourceType;
  source_id: string;
  status: WorkflowStatus;
  current_step: WorkflowStepName | null;
  metadata: Record<string, unknown>;
  steps: StepExecutionDto[];
  created_at: string;
  updated_at: string;
}

/** 步骤执行记录 API 响应 DTO */
export interface StepExecutionDto {
  id: string;
  step_name: WorkflowStepName;
  status: StepStatus;
  evidence: Record<string, unknown>;
  confidence: number;
  audit_log: AuditLogEntry[];
  approved_by: string | null;
  approved_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  error: string | null;
}

/** 工作流定义 API 响应 DTO */
export interface WorkflowDefinitionDto {
  id: string;
  name: string;
  description: string;
  step_names: WorkflowStepName[];
  tags: string[];
}
