// ============================================================================
// Autonomous Delivery Workflow — 类型定义（已迁移至 @shipguard/shared）
// 本文件保留为兼容性重导出，所有类型实际定义在 @shipguard/shared 中
// ============================================================================

export {
  // 步骤名称
  type WorkflowStepName,
  ALL_WORKFLOW_STEPS,
  STEP_DISPLAY_NAMES,
  // 状态
  type WorkflowStatus,
  type StepStatus,
  type WorkflowSourceType,
  // 记录
  type DeliveryWorkflowRecord,
  type WorkflowStepExecutionRecord,
  type AuditLogEntry,
  // 定义
  type WorkflowStepDefinition,
  type WorkflowDefinition,
  // 输入/输出
  type StartWorkflowInput,
  type StepExecutionResult,
  type StepHandlerContext,
  // 过滤/分页
  type WorkflowFilters,
  type WorkflowPagination,
  type WorkflowListResult,
  // 状态机
  WORKFLOW_TRANSITIONS,
  STEP_TRANSITIONS,
  isValidWorkflowTransition,
  isValidStepTransition,
  isValidStepName,
  // DTO
  type WorkflowDto,
  type StepExecutionDto,
  type WorkflowDefinitionDto,
} from "@shipguard/shared";
