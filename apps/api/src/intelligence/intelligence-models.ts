// =============================================================================
// P6 工程智能（Organization-wide Engineering Intelligence）— 数据模型
// =============================================================================
// 为 CTO/VP Engineering 提供跨仓库的工程健康度、风险热力图、AI 代码质量影响、
// Review 压力指标、风险聚集区等聚合指标的 TypeScript 类型定义。
//
// 所有模型均为纯接口，供 intelligence.service 和 intelligence.controller 使用。
// =============================================================================

// =============================================================================
// 风险热力图（Risk Heatmap）
// =============================================================================

/** 单个模块（按文件路径聚类）的风险热力项 */
export interface RiskHeatmapItem {
  /** 模块名称（基于路径聚类，如 "src/auth", "packages/payment"） */
  moduleName: string;
  /** 关联仓库 ID */
  repoId: string;
  /** 关联仓库名称 */
  repoName: string;
  /** 综合风险评分 (0–100) */
  riskScore: number;
  /** 风险趋势：上升/下降/稳定 */
  riskTrend: "up" | "down" | "stable";
  /** 检出问题数量（当前时间窗口） */
  findingsCount: number;
  /** 最近一次安全/事故时间（可为 null） */
  lastIncidentAt: string | null;
}

/** 风险热力图整体响应 */
export interface RiskHeatmapResponse {
  /** 热力项列表 */
  items: RiskHeatmapItem[];
  /** 生成时间（ISO 8601） */
  generatedAt: string;
  /** 组织 ID */
  orgId: string;
}

// =============================================================================
// AI 代码影响指标（AI Code Impact Metrics）
// =============================================================================

/** AI vs 人工 PR 对比指标 */
export interface AICodeImpactMetrics {
  /** 总 PR 数量 */
  totalPRs: number;
  /** AI 参与的 PR 数量 */
  aiGeneratedPRs: number;
  /** 纯人工 PR 数量 */
  humanPRs: number;
  /** AI PR 的平均问题密度（findings / PR） */
  aiAvgFindingDensity: number;
  /** 人工 PR 的平均问题密度 */
  humanAvgFindingDensity: number;
  /** AI PR 平均合并时间（小时） */
  aiAvgMergeTimeHours: number;
  /** 人工 PR 平均合并时间（小时） */
  humanAvgMergeTimeHours: number;
  /** AI PR 平均审核轮次 */
  aiAvgReviewCycles: number;
  /** 人工 PR 平均审核轮次 */
  humanAvgReviewCycles: number;
}

// =============================================================================
// Review 压力指标（Review Pressure Metrics）
// =============================================================================

/** 单个 Reviewer 的负荷信息 */
export interface ReviewerLoad {
  /** Reviewer 用户 ID */
  reviewerId: string;
  /** Reviewer 显示名称 */
  reviewerName: string;
  /** 当前活跃 Review 数量 */
  activeReviews: number;
  /** 最近 7 天完成的 Review 数量 */
  completedReviews7d: number;
  /** 平均响应时间（小时） */
  avgResponseHours: number;
  /** 负荷评分 (0–100，越高越忙) */
  loadScore: number;
}

/** Review 压力综合指标 */
export interface ReviewPressureMetrics {
  /** 各 Reviewer 负荷列表 */
  reviewers: ReviewerLoad[];
  /** 平均 Review 响应时间（小时） */
  avgReviewResponseHours: number;
  /** 待处理 Review 总数 */
  pendingReviews: number;
  /** Review 分布（按负荷区间分组的人数） */
  reviewDistribution: {
    /** 低负荷(< 30)人数 */
    low: number;
    /** 中负荷(30-60)人数 */
    medium: number;
    /** 高负荷(> 60)人数 */
    high: number;
  };
}

// =============================================================================
// 风险聚集区（Risk Concentration Zones）
// =============================================================================

/** 跨仓库高风险路径统计 — 风险聚集区 */
export interface RiskConcentrationZone {
  /** 高风险路径（文件夹/模块路径） */
  path: string;
  /** 综合风险评分 (0–100) */
  riskScore: number;
  /** 该路径发现问题总次数 */
  findingCount: number;
  /** 关联的安全事故次数 */
  incidentCount: number;
  /** 受影响仓库 ID 列表 */
  affectedRepos: string[];
}

// =============================================================================
// 工程健康评分（Engineering Health Score）
// =============================================================================

/** 整体工程健康评分 */
export interface EngineeringHealthScore {
  /** 综合健康分 (0–100) */
  overall: number;
  /** 风险子项评分 (0–100) */
  riskScore: number;
  /** Review 健康度子评分 (0–100) */
  reviewHealth: number;
  /** AI 采纳程度子评分 (0–100) */
  aiAdoption: number;
  /** 事故率子评分 (0–100) */
  incidentRate: number;
}

// =============================================================================
// 时间范围工具类型
// =============================================================================

/** 情报查询时间范围 */
export interface IntelligenceTimeRange {
  /** 起始时间 */
  from: Date;
  /** 结束时间 */
  to: Date;
}

// =============================================================================
// 综合摘要（Combined Summary）
// =============================================================================

/** 跨模块综合摘要 —— 一次查询返回所有核心指标 */
export interface IntelligenceSummary {
  /** 组织 ID */
  orgId: string;
  /** 生成时间（ISO 8601） */
  generatedAt: string;
  /** 工程健康评分 */
  healthScore: EngineeringHealthScore;
  /** 风险热力图概览（Top 5 高风险模块） */
  topRiskModules: RiskHeatmapItem[];
  /** 风险聚集区概览（Top 5） */
  topRiskZones: RiskConcentrationZone[];
  /** Review 压力摘要 */
  reviewPressure: Omit<ReviewPressureMetrics, "reviewers">;
  /** AI 代码影响关键数字 */
  aiImpactKeyFigures: Pick<
    AICodeImpactMetrics,
    "aiGeneratedPRs" | "totalPRs" | "aiAvgFindingDensity" | "humanAvgFindingDensity"
  >;
  /** 活跃仓库数量 */
  activeRepoCount: number;
  /** 总 Review 数量（时间窗口内） */
  totalReviews: number;
}
