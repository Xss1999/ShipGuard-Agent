// ============================================================================
// Controlled Auto-Merge — 类型定义（@shipguard/shared）
// ============================================================================

import type { RiskLevel } from "./index";

// ---- 合入方法 ----
/** GitHub 支持的合入方式 */
export type MergeMethod = "merge" | "squash" | "rebase";

// ---- 自动合入状态 ----
/** 自动合入生命周期状态 */
export type AutoMergeStatus =
  | "pending"    // 等待合入窗口
  | "approved"   // 检查通过，可合入
  | "cancelled"  // 已取消
  | "merged"     // 已成功合入
  | "failed";    // 合入失败

// ---- 自动合入配置记录 ----
/**
 * 仓库级别的自动合入策略配置
 *
 * 安全设计：默认关闭（enabled=false），所有阈值采用保守默认值。
 * 仅当所有检查通过 + 等待窗口到期后才会执行自动合入。
 */
export interface AutoMergeConfigRecord {
  /** 配置唯一标识 */
  id: string;
  /** 所属组织 ID */
  orgId: string;
  /** 所属仓库 ID */
  repoId: string;
  /** 是否启用自动合入（默认关闭） */
  enabled: boolean;
  /** 最小风险等级阈值 — 只有风险等级在阈值及以下的 PR 才可以自动合入 */
  minRiskLevel: RiskLevel;
  /** 必须通过的 CI 检查名称列表（空数组表示不要求特定检查名称，但要求所有 CI 通过） */
  requiredCiChecks: string[];
  /** 人工等待时长（小时），在检查全部通过后额外等待此时间以确保人工审核窗口 */
  waitHours: number;
  /** 排除的路径前缀列表 — 变更中若包含这些路径，不允许自动合入 */
  excludedPaths: string[];
  /** 最大变更文件数 — 超过此值不允许自动合入（防大规模变更） */
  maxFilesChanged: number;
  /** 是否要求 PR 包含新增测试文件 */
  requireTests: boolean;
  /** 创建时间 */
  createdAt: Date;
  /** 最近更新时间 */
  updatedAt: Date;
}

// ---- 自动合入日志记录 ----
/**
 * 每次自动合入操作的审计日志
 */
export interface AutoMergeLogRecord {
  /** 日志唯一标识 */
  id: string;
  /** 关联的 PR ID */
  prId: string;
  /** 合入时用的配置快照（JSON 格式） */
  configSnapshot: Record<string, unknown>;
  /** 各项检查的结果快照（JSON 格式） */
  checksResult: Record<string, unknown>;
  /** 实际合入时间 */
  mergedAt: Date | null;
  /** 合入方式 */
  mergeMethod: MergeMethod;
  /** 当前状态 */
  status: AutoMergeStatus;
  /** 取消原因（仅 cancelled 状态） */
  cancelReason: string | null;
  /** 失败原因（仅 failed 状态） */
  failureReason: string | null;
  /** 创建时间 */
  createdAt: Date;
  /** 更新时间 */
  updatedAt: Date;
}

// ---- 单项检查结果 ----
/**
 * 自动合入评估中的单项检查结果
 */
export interface AutoMergeCheckResult {
  /** 检查名称（如 "risk_level", "ci_status", "file_paths"） */
  checkName: string;
  /** 是否通过 */
  passed: boolean;
  /** 详细信息（未通过时的原因） */
  details: string;
}

// ---- 自动合入评估结果 ----
/**
 * 一次完整的自动合入评估
 */
export interface AutoMergeEvaluation {
  /** 是否可以自动合入（所有检查全部通过） */
  canMerge: boolean;
  /** 各项检查的详细结果 */
  checks: AutoMergeCheckResult[];
  /** 最早允许合入的时间（等待窗口到期后） */
  waitUntil: Date | null;
  /** 当前 PR 的风险等级 */
  riskLevel: RiskLevel | null;
  /** 当前 PR 的 active findings 数量 */
  findingsCount: number;
  /** CI 状态摘要 */
  ciStatus: string;
}

// ---- 默认配置 ----
/**
 * 获取默认的自动合入配置（安全优先）
 */
export function getDefaultAutoMergeConfig(repoId: string): AutoMergeConfigRecord {
  return {
    id: "", // 由配置服务分配
    orgId: "", // 由配置服务填充
    repoId,
    enabled: false,                        // 默认关闭
    minRiskLevel: "low",                   // 默认仅允许低风险
    requiredCiChecks: [],                  // 默认不要求特定 CI 名称
    waitHours: 2,                          // 默认等待 2 小时
    excludedPaths: [],                     // 默认不排除任何路径
    maxFilesChanged: 50,                   // 默认最多 50 个文件
    requireTests: true,                    // 默认要求包含测试
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

// ---- 工具函数 ----
/** 风险等级权重映射 (数值越大风险越高) */
export const RISK_WEIGHT: Record<RiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

/**
 * 判断风险等级是否在阈值范围内
 * @param prRisk PR 的风险等级
 * @param threshold 配置的阈值
 * @returns 当 PR 风险等级 <= 阈值时返回 true
 */
export function isRiskWithinThreshold(prRisk: RiskLevel, threshold: RiskLevel): boolean {
  return RISK_WEIGHT[prRisk] <= RISK_WEIGHT[threshold];
}

/** 有效的合入方法列表 */
const VALID_MERGE_METHODS: MergeMethod[] = ["merge", "squash", "rebase"];

/**
 * 验证 mergeMethod 是否合法
 */
export function isValidMergeMethod(method: unknown): method is MergeMethod {
  if (typeof method !== "string") return false;
  return (VALID_MERGE_METHODS as string[]).includes(method);
}

/** 有效的自动合入状态列表 */
export const AUTO_MERGE_STATUSES: AutoMergeStatus[] = [
  "pending",
  "approved",
  "cancelled",
  "merged",
  "failed",
];

/**
 * 判断自动合入日志是否处于终态
 */
export function isTerminalAutoMergeStatus(status: AutoMergeStatus): boolean {
  return status === "merged" || status === "cancelled" || status === "failed";
}
