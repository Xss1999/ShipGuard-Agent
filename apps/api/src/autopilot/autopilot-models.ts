// ============================================================================
// F30 - Autopilot Auto-Progression Engine — 数据模型与类型定义
// 定义自动推进引擎所需的 Gate 策略、决策和审批类型
// ============================================================================

import type { WorkflowStepName } from "@shipguard/shared";

// ============================================================================
// 风险路径等级
// ============================================================================

/**
 * 风险路径等级
 * - low: 全自动推进 — 策略全部通过、无安全发现、CI 绿色、变更文件少
 * - medium: Merge 前暂停 — 策略有 warn/notify 或 中等风险
 * - high: Plan 后 + Merge 前双重暂停 — 策略触发 block/require_approval 或安全发现
 */
export type RiskPathLevel = "low" | "medium" | "high";

// ============================================================================
// Gate 类型与状态
// ============================================================================

/**
 * Gate 类型
 * - release_gate: 生产发布前必须人工批准（merge、release_guard 步骤前）
 * - high_risk_gate: 安全/支付/认证变更时暂停（plan_generate 后、merge 前）
 * - auto_proceed: 无需人工干预，自动推进
 */
export type GateType = "release_gate" | "high_risk_gate" | "auto_proceed";

/** Gate 审批状态 */
export type GateStatus = "pending" | "approved" | "rejected" | "expired";

// ============================================================================
// Gate 审批记录
// ============================================================================

/** Gate 审批记录 —— 存储在工作流 step execution 的 evidence 中 */
export interface GateApproval {
  /** Gate 类型 */
  gateType: GateType;
  /** 所属工作流 ID */
  workflowId: string;
  /** Gate 保护的目标步骤名称 */
  stepName: string;
  /** Gate 审批状态 */
  status: GateStatus;
  /** Gate 创建时间（请求审批的时间） */
  requestedAt: Date;
  /** 审批响应时间 */
  respondedAt?: Date;
  /** 审批人 ID */
  respondedBy?: string;
  /** 审批原因/备注 */
  reason?: string;
}

// ============================================================================
// 自动推进决策
// ============================================================================

/** 自动推进决策 —— onStepCompleted 的返回结果 */
export interface AutoProgressionDecision {
  /** 所属工作流 ID */
  workflowId: string;
  /** 当前已完成的步骤 */
  currentStep: string;
  /** 下一个待执行的步骤 */
  nextStep: string;
  /** 评估的风险路径等级 */
  riskPath: RiskPathLevel;
  /** 判定的 Gate 类型 */
  gateType: GateType;
  /** 是否允许自动推进（gateType === "auto_proceed" 时为 true） */
  shouldAutoProceed: boolean;
  /** 决策原因（人类可读） */
  reason: string;
}

// ============================================================================
// Gate 策略配置
// ============================================================================

/** Gate 策略可配置项 */
export interface GateStrategyConfig {
  /** Release Gate — 生产发布前必须人工批准 */
  releaseGateEnabled: boolean;
  /** 触发 Release Gate 的步骤列表 */
  releaseGateSteps: string[];
  /** High-Risk Gate — 安全/支付/认证变更时暂停 */
  highRiskGateEnabled: boolean;
  /** 触发 High-Risk Gate 的关键词（匹配文件路径或模块名） */
  highRiskKeywords: string[];
  /** Gate 超时告警时间（小时）—— 超时后发送通知 */
  gateTimeoutHours: number;
  /** Gate 过期时间（小时）—— 超时后自动取消 Gate */
  gateExpiryHours: number;
}

/** Gate 超时检查结果 */
export type GateExpiryStatus = "active" | "timeout_warn" | "expired";

// ============================================================================
// 步骤上下文（供风险路径计算使用）
// ============================================================================

/** 风险路径判定所需的步骤上下文 */
export interface StepContext {
  /** 步骤名称 */
  stepName: WorkflowStepName;
  /** 变更文件列表（来自 agent_implement 步骤） */
  changedFiles: string[];
  /** 变更文件数量 */
  changedFilesCount: number;
  /** 风险等级（来自 risk_assess 步骤） */
  riskLevel?: string;
  /** 风险评分（来自 risk_assess 步骤） */
  riskScore?: number;
  /** 是否有安全发现 */
  hasSecurityFindings: boolean;
  /** CI 是否全部通过 */
  ciPassed: boolean;
  /** PR 上下文（来自 pr_create 步骤） */
  prNumber?: number;
  /** PR URL */
  prUrl?: string;
}

// ============================================================================
// Autopilot 组织级配置（API 读写）
// ============================================================================

/** Autopilot 组织级配置（支持 API 读写） */
export interface AutopilotConfig {
  /** 组织 ID */
  orgId: string;
  /** Gate 策略配置 */
  gateStrategy: GateStrategyConfig;
  /** 配置版本号（每次更新 +1） */
  version: number;
  /** 创建时间 */
  createdAt: Date;
  /** 更新时间 */
  updatedAt: Date;
}

/** Autopilot 配置更新 DTO */
export interface AutopilotConfigUpdate {
  gateStrategy?: Partial<GateStrategyConfig>;
}

/** Autopilot 配置 API 响应 DTO */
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

/** Gate 审批 API 响应 DTO */
export interface GateApprovalDto {
  gate_type: GateType;
  workflow_id: string;
  step_name: string;
  status: GateStatus;
  requested_at: string;
  responded_at: string | null;
  responded_by: string | null;
  reason: string | null;
}

// ============================================================================
// 默认配置
// ============================================================================

/** 获取默认 Gate 策略配置 */
export function getDefaultGateStrategyConfig(): GateStrategyConfig {
  return {
    releaseGateEnabled: true,
    releaseGateSteps: ["merge", "release_guard"],
    highRiskGateEnabled: true,
    highRiskKeywords: [
      "auth",
      "payment",
      "security",
      "credential",
      "encryption",
      "token",
      "password",
      "secret",
      "oauth",
      "jwt",
    ],
    gateTimeoutHours: 24,
    gateExpiryHours: 72,
  };
}
