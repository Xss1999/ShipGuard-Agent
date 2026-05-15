// ============================================================================
// F31 - Autopilot Auto-Rollback — 回滚相关数据模型
// 定义回滚决策、异常检测、事件报告等核心接口
// ============================================================================

// ============================================================================
// 异常检测模型
// ============================================================================

/** 部署前基线快照 —— 捕获部署前关键指标作为对比基准 */
export interface DeploymentBaseline {
  /** 基线错误率（百分比 0-100） */
  errorRate: number;
  /** 基线 P99 延迟（秒） */
  latencyP99: number;
  /** 基线请求量 */
  requestCount: number;
  /** Sentry 已捕获错误计数快照 */
  sentryErrorCount: number;
  /** 快照时间 */
  capturedAt: Date;
}

/** 单条异常记录 */
export interface Anomaly {
  /** 异常类型 */
  type: "error_rate_spike" | "latency_spike" | "error_count_threshold";
  /** 当前指标值 */
  currentValue: number;
  /** 基线指标值 */
  baselineValue: number;
  /** 触发阈值（倍数或绝对数） */
  threshold: number;
  /** 异常描述消息 */
  message: string;
}

/** 异常检测结果 */
export interface AnomalyDetectionResult {
  /** 是否应触发回滚 */
  shouldRollback: boolean;
  /** 检测到的异常列表 */
  anomalies: Anomaly[];
  /** 最高严重级别 */
  severity: "low" | "medium" | "high" | "critical";
}

// ============================================================================
// 回滚决策与执行
// ============================================================================

/** 自动回滚决策 */
export interface RollbackDecision {
  /** 工作流 ID */
  workflowId: string;
  /** PR ID */
  prId: string;
  /** 组织 ID */
  orgId: string;
  /** 回滚原因摘要 */
  reason: string;
  /** 触发回滚的异常列表 */
  anomalies: Anomaly[];
  /** 检测时间 */
  detectedAt: Date;
  /** 严重级别 */
  severity: "low" | "medium" | "high" | "critical";
}

/** 回滚执行结果 */
export interface RollbackResult {
  /** 是否执行成功 */
  success: boolean;
  /** 回滚 PR URL（如创建了 revert PR） */
  revertPrUrl?: string;
  /** 回滚 commit SHA */
  revertCommitSha?: string;
  /** 关联的 Incident Report ID */
  incidentReportId: string;
  /** 回滚执行时间 */
  rolledBackAt: Date;
}

// ============================================================================
// 事件报告模型
// ============================================================================

/** 事件时间线条目 */
export interface IncidentTimelineEntry {
  /** 事件时间 */
  timestamp: Date;
  /** 事件名称 */
  event: string;
  /** 事件详情 */
  details: string;
}

/** 事件报告（Incident Report） */
export interface IncidentReport {
  /** 报告唯一 ID */
  id: string;
  /** 工作流 ID */
  workflowId: string;
  /** PR ID */
  prId: string;
  /** 组织 ID */
  orgId: string;
  /** 触发异常列表 */
  anomalies: Anomaly[];
  /** 回滚执行结果 */
  rollbackResult: RollbackResult;
  /** 事件时间线 */
  timeline: IncidentTimelineEntry[];
  /** 报告生成时间 */
  generatedAt: Date;
}

// ============================================================================
// 回滚事件记录
// ============================================================================

/** 回滚事件摘要记录（供列表查询） */
export interface RollbackEvent {
  /** 事件唯一 ID */
  id: string;
  /** 工作流 ID */
  workflowId: string;
  /** PR ID */
  prId: string;
  /** 回滚原因 */
  reason: string;
  /** 严重级别 */
  severity: string;
  /** 执行结果 */
  result: "success" | "failed";
  /** 创建时间 */
  createdAt: Date;
}

// ============================================================================
// 内部运行时模型
// ============================================================================

/** 观察窗口 —— 部署后的监控时间窗口（运行时存储在内存 Map 中） */
export interface ObservationWindow {
  /** 工作流 ID */
  workflowId: string;
  /** PR ID */
  prId: string;
  /** 组织 ID */
  orgId: string;
  /** 部署前基线 */
  baseline: DeploymentBaseline;
  /** 窗口开始时间 */
  startedAt: Date;
  /** 观察窗口时长（毫秒），默认 15 分钟 */
  observationDurationMs: number;
  /** 是否已触发回滚 */
  rollbackTriggered: boolean;
}

// ============================================================================
// 可配置阈值（通过环境变量覆盖）
// ============================================================================

/** 异常检测可配置阈值 */
export interface AnomalyThresholds {
  /** 错误率倍数阈值（当前/基线），默认 5x */
  errorRateMultiplier: number;
  /** P99 延迟倍数阈值（当前/基线），默认 2x */
  latencyMultiplier: number;
  /** Sentry 新增错误数阈值，默认 10 */
  sentryNewErrorThreshold: number;
  /** 观察窗口时长（分钟），默认 15 */
  observationWindowMinutes: number;
  /** 异常检查间隔（毫秒），默认 60 秒 */
  checkIntervalMs: number;
}

/** 默认阈值 */
export const DEFAULT_THRESHOLDS: AnomalyThresholds = {
  errorRateMultiplier: 5,
  latencyMultiplier: 2,
  sentryNewErrorThreshold: 10,
  observationWindowMinutes: 15,
  checkIntervalMs: 60_000,
};
