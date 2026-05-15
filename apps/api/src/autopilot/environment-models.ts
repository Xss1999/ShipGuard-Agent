// ============================================================================
// F32 - Multi-Environment Promotion Engine — 环境与推进模型定义
// 定义部署环境、推进记录、测试结果等核心类型
// ============================================================================

/**
 * 部署环境类型
 * - development: 开发环境（PR merge 后自动部署）
 * - staging: 预发布/测试环境
 * - production: 生产环境
 */
export type EnvironmentType = "development" | "staging" | "production";

/**
 * 环境运行状态
 * - idle: 空闲（无活动部署）
 * - deploying: 正在部署中
 * - testing: 正在运行测试
 * - ready: 就绪（部署成功，测试通过）
 * - failed: 失败（部署或测试失败）
 */
export type EnvironmentStatus = "idle" | "deploying" | "testing" | "ready" | "failed";

/**
 * 推进状态
 * - pending: 等待推进
 * - in_progress: 推进进行中
 * - completed: 推进完成
 * - failed: 推进失败
 * - rolled_back: 已回滚
 */
export type PromotionStatus = "pending" | "in_progress" | "completed" | "failed" | "rolled_back";

/** 所有环境类型列表（按推进顺序） */
export const ENVIRONMENT_ORDER: EnvironmentType[] = ["development", "staging", "production"];

/**
 * 获取下一个环境类型
 * @param current 当前环境
 * @returns 下一个环境，若已是 production 则返回 null
 */
export function getNextEnvironment(current: EnvironmentType): EnvironmentType | null {
  const idx = ENVIRONMENT_ORDER.indexOf(current);
  if (idx < 0 || idx >= ENVIRONMENT_ORDER.length - 1) return null;
  return ENVIRONMENT_ORDER[idx + 1];
}

/**
 * 测试结果
 * 记录环境上运行的自动测试（Smoke Test / Integration Test）的执行情况
 */
export interface TestResult {
  /** 测试是否全部通过 */
  passed: boolean;
  /** 总测试数 */
  totalTests: number;
  /** 通过的测试数 */
  passedTests: number;
  /** 失败的测试数 */
  failedTests: number;
  /** 测试执行总耗时（秒） */
  duration: number;
  /** 测试输出日志 */
  output: string;
  /** 测试完成时间 */
  completedAt: Date;
}

/**
 * 环境配置
 * 每个环境可以有不同的自动化策略
 */
export interface EnvironmentConfig {
  /** 是否自动推进到下一个环境（全部测试通过后） */
  autoPromote: boolean;
  /** Smoke test 命令（开发环境用） */
  smokeTestCommand: string | null;
  /** Integration test 命令（预发布环境用） */
  integrationTestCommand: string | null;
  /** 是否需要人工审批才能推进到下一环境（生产环境通常为 true） */
  requireManualApproval: boolean;
}

/**
 * 部署环境记录
 * 每个组织默认有 3 个环境（development / staging / production）
 */
export interface DeploymentEnvironment {
  /** 环境唯一标识 */
  id: string;
  /** 所属组织 ID */
  orgId: string;
  /** 环境类型 */
  type: EnvironmentType;
  /** 环境名称（如 "开发环境"、"预发布环境"、"生产环境"） */
  name: string;
  /** 当前部署的版本号 */
  currentVersion: string | null;
  /** 当前关联的工作流 ID */
  currentWorkflowId: string | null;
  /** 环境当前状态 */
  status: EnvironmentStatus;
  /** 最近部署时间 */
  lastDeployedAt: Date | null;
  /** 最近一次测试结果 */
  lastTestResult: TestResult | null;
  /** 环境配置 */
  config: EnvironmentConfig;
}

/**
 * 推进记录
 * 记录从一个环境到另一个环境的版本推进过程
 */
export interface PromotionRecord {
  /** 推进记录唯一标识 */
  id: string;
  /** 关联的工作流 ID */
  workflowId: string;
  /** 所属组织 ID */
  orgId: string;
  /** 源环境 */
  fromEnvironment: EnvironmentType;
  /** 目标环境 */
  toEnvironment: EnvironmentType;
  /** 推进状态 */
  status: PromotionStatus;
  /** 推进的版本号 */
  version: string;
  /** 推进开始时间 */
  startedAt: Date;
  /** 推进完成时间 */
  completedAt: Date | null;
  /** 目标环境的测试结果 */
  testResult: TestResult | null;
  /** 错误信息（推进失败时） */
  error: string | null;
}

/**
 * 默认环境配置
 * - development: 自动推进到 staging
 * - staging: 自动推进到 production（取决于配置）
 * - production: 禁止自动推进，需要人工审批
 */
export const DEFAULT_ENV_CONFIGS: Record<EnvironmentType, EnvironmentConfig> = {
  development: {
    autoPromote: true,
    smokeTestCommand: null,
    integrationTestCommand: null,
    requireManualApproval: false,
  },
  staging: {
    autoPromote: true,
    smokeTestCommand: null,
    integrationTestCommand: null,
    requireManualApproval: false,
  },
  production: {
    autoPromote: false,
    smokeTestCommand: null,
    integrationTestCommand: null,
    requireManualApproval: true,
  },
};

/** 环境名称映射（中文） */
export const ENVIRONMENT_NAMES: Record<EnvironmentType, string> = {
  development: "开发环境",
  staging: "预发布环境",
  production: "生产环境",
};
