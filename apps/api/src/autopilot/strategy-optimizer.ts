// =============================================================================
// 策略优化器（Strategy Optimizer）
// =============================================================================
// 基于交付分析数据，使用规则引擎生成可操作的优化建议。
// 评估策略变更前后的影响，并提供每周交付报告数据。
//
// 优化逻辑为规则驱动（非 ML），基于以下启发式规则：
//  1. agent_implement 平均 > 10分钟 → 建议优化 Agent prompt
//  2. test_generate 平均 > 5分钟 → 建议并行化测试生成
//  3. 回滚率 > 10% → 建议加强高风险变更的 Gate 规则
//  4. human_review 阻塞 > 50% 总时间 → 建议调整自动合并阈值
//  5. evidence_pack 耗时较长 → 建议缓存历史证据
// =============================================================================

import { Injectable, Inject, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import {
  SHIPGUARD_STORE,
} from "../persistence/shipguard-store.port";
import type { ShipGuardStore } from "../persistence/shipguard-store.port";
import {
  DeliveryAnalytics,
  type DeliveryMetrics,
  type Bottleneck,
  type StepDurationStats,
  type TrendDataPoint,
} from "./delivery-analytics";

// =============================================================================
// 数据模型
// =============================================================================

/** 推荐类型 */
export type RecommendationType =
  | "parallelize"
  | "automate"
  | "enhance_gate"
  | "optimize_prompt"
  | "adjust_threshold";

/** 影响/投入程度 */
export type ImpactLevel = "low" | "medium" | "high";

/** 策略优化建议 */
export interface StrategyRecommendation {
  /** 建议唯一 ID */
  id: string;
  /** 建议类型 */
  type: RecommendationType;
  /** 建议标题 */
  title: string;
  /** 建议描述 */
  description: string;
  /** 预计影响程度 */
  impact: ImpactLevel;
  /** 预计投入程度 */
  effort: ImpactLevel;
  /** 受影响的步骤 */
  affectedSteps: string[];
  /** 预计提升效果描述 */
  estimatedImprovement: string;
}

/** 策略影响评估 */
export interface StrategyImpact {
  /** 指标名称 */
  metric: string;
  /** 变更前的值 */
  beforeValue: number;
  /** 变更后的值 */
  afterValue: number;
  /** 变化百分比 */
  changePercent: number;
  /** 是否改善 */
  improved: boolean;
}

/** 每周交付报告 */
export interface WeeklyDeliveryReport {
  /** 报告周期 */
  period: { from: string; to: string };
  /** 交付指标 */
  metrics: DeliveryMetrics;
  /** 瓶颈列表 */
  bottlenecks: Bottleneck[];
  /** 优化建议 */
  recommendations: StrategyRecommendation[];
  /** 趋势数据 */
  trends: {
    deliveryTime: TrendDataPoint[];
    rollbackRate: TrendDataPoint[];
    successRate: TrendDataPoint[];
  };
}

// =============================================================================
// 常量定义
// =============================================================================

/** 10分钟（秒） */
const TEN_MINUTES_SEC = 600;

/** 5分钟（秒） */
const FIVE_MINUTES_SEC = 300;

/** 回滚率阈值 (%) */
const ROLLBACK_RATE_THRESHOLD = 10;

/** 阻塞时间占比阈值 */
const BLOCK_THRESHOLD = 0.5;

/** 证据打包耗时阈值（秒） */
const EVIDENCE_PACK_THRESHOLD_SEC = 180;

// =============================================================================
// 服务实现
// =============================================================================

@Injectable()
export class StrategyOptimizer {
  private readonly logger = new Logger(StrategyOptimizer.name);

  constructor(
    private readonly analytics: DeliveryAnalytics,
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  // ==========================================================================
  // 生成优化建议
  // ==========================================================================

  /**
   * 基于交付数据分析，生成一组优化建议
   *
   * 使用规则引擎（非 ML）对当前交付数据进行分析，按启发式规则生成排序的优化建议列表。
   *
   * @param orgId 组织 ID
   */
  async generateRecommendations(
    orgId: string
  ): Promise<StrategyRecommendation[]> {
    this.logger.log(`生成优化建议: org=${orgId}`);

    const recommendations: StrategyRecommendation[] = [];

    // 获取当前交付指标
    const timeRange = this.defaultTimeRange();
    const metrics = await this.analytics.getDeliveryMetrics(orgId, timeRange);

    // 获取步骤耗时分布
    const stepDurations = await this.analytics.getStepDurationDistribution(
      orgId
    );

    // 获取瓶颈分析
    const bottlenecks = await this.analytics.identifyBottlenecks(orgId);

    // 构建步骤耗时映射
    const stepDurationMap = new Map<string, StepDurationStats>();
    for (const stat of stepDurations) {
      stepDurationMap.set(stat.stepName, stat);
    }

    // 获取回滚率趋势做额外验证
    let rollbackRate = metrics.rollbackRate;
    try {
      const trend = await this.analytics.getRollbackRateTrend(orgId, 7);
      if (trend.length > 0) {
        rollbackRate = trend.reduce((s, t) => s + t.value, 0) / trend.length;
      }
    } catch {
      // 回退到指标中的值
    }

    // ---- 规则 1: agent_implement 平均 > 10分钟 → 优化 Agent prompt ----
    const agentStat = stepDurationMap.get("agent_implement");
    if (agentStat && agentStat.avgDuration > TEN_MINUTES_SEC) {
      recommendations.push(this.createRecommendation({
        type: "optimize_prompt",
        title: "优化 Agent 实现 Prompt",
        impact: "high",
        effort: "medium",
        affectedSteps: ["agent_implement"],
        estimatedImprovement:
          `Agent 实现步骤平均耗时 ${Math.round(agentStat.avgDuration / 60)} 分钟，优化 prompt 模板预计可将交付时间缩短约 20-30%`,
        description:
          `当前 Agent 实现步骤的平均耗时为 ${Math.round(agentStat.avgDuration / 60)} 分钟（P95: ${Math.round(agentStat.p95Duration / 60)} 分钟），超出推荐阈值。建议：\n` +
          `1. 精简 prompt 中的上下文信息，减少 token 消耗\n` +
          `2. 为常见变更类型（依赖更新、配置修改等）创建专用 prompt 模板\n` +
          `3. 启用 prompt 缓存以减少重复计算`,
      }));
    }

    // ---- 规则 2: test_generate 平均 > 5分钟 → 并行化测试生成 ----
    const testStat = stepDurationMap.get("test_generate");
    if (testStat && testStat.avgDuration > FIVE_MINUTES_SEC) {
      recommendations.push(this.createRecommendation({
        type: "parallelize",
        title: "并行化测试生成",
        impact: "high",
        effort: "medium",
        affectedSteps: ["test_generate"],
        estimatedImprovement:
          `测试生成步骤平均耗时 ${Math.round(testStat.avgDuration / 60)} 分钟，并行化预计可将测试阶段时间缩短约 40-60%`,
        description:
          `当前测试生成步骤的平均耗时为 ${Math.round(testStat.avgDuration / 60)} 分钟（P95: ${Math.round(testStat.p95Duration / 60)} 分钟），超出推荐阈值。建议：\n` +
          `1. 将单元测试、集成测试和端到端测试拆分为并行任务\n` +
          `2. 使用测试选择（Test Selection）仅运行受影响的测试\n` +
          `3. 为不同测试类型配置独立的 Agent runner`,
      }));
    }

    // ---- 规则 3: 回滚率 > 10% → 加强 Gate 规则 ----
    if (rollbackRate > ROLLBACK_RATE_THRESHOLD) {
      recommendations.push(this.createRecommendation({
        type: "enhance_gate",
        title: "加强高风险变更的 Gate 规则",
        impact: "high",
        effort: "low",
        affectedSteps: ["risk_assess", "release_guard", "human_review"],
        estimatedImprovement:
          `当前回滚率为 ${Math.round(rollbackRate)}%，为高风险变更增设门禁规则预计可将回滚率降低至 5% 以下`,
        description:
          `当前回滚率为 ${Math.round(rollbackRate)}%，超出 10% 安全阈值。建议：\n` +
          `1. 对涉及 auth、payment、migration 的变更强制要求双人 review\n` +
          `2. 在 release_guard 步骤增加 canary 部署检查\n` +
          `3. 对高风险模块启用强制预发布环境验证`,
      }));
    }

    // ---- 规则 4: human_review 阻塞 > 50% 总时间 → 调整自动合并阈值 ----
    const humanReviewStat = stepDurationMap.get("human_review");
    if (humanReviewStat && stepDurations.length > 0) {
      const totalAvgTime = stepDurations.reduce(
        (sum, s) => sum + s.avgDuration,
        0
      );
      const humanShare =
        totalAvgTime > 0 ? humanReviewStat.avgDuration / totalAvgTime : 0;

      if (humanShare > BLOCK_THRESHOLD) {
        recommendations.push(this.createRecommendation({
          type: "adjust_threshold",
          title: "调整自动合并阈值以减少人工审核等待",
          impact: "high",
          effort: "low",
          affectedSteps: ["human_review", "merge"],
          estimatedImprovement:
            `人工审核占总交付时间 ${Math.round(humanShare * 100)}%，调整阈值预计可减少约 30-40% 的等待时间`,
          description:
            `人工审核步骤占用了总交付时间的 ${Math.round(humanShare * 100)}%，远超 50% 推荐值。建议：\n` +
            `1. 降低 automatic merge 的风险等级要求（如：medium 风险以下自动合并）\n` +
            `2. 对纯文档/配置/格式化变更免除人工审核\n` +
            `3. 设置自动合并等待窗口（如：审核请求发出 2 小时后无人响应则自动批准）`,
        }));
      }
    }

    // ---- 规则 5: evidence_pack 耗时较长 → 缓存历史证据 ----
    const evidenceStat = stepDurationMap.get("evidence_pack");
    if (
      evidenceStat &&
      evidenceStat.avgDuration > EVIDENCE_PACK_THRESHOLD_SEC
    ) {
      recommendations.push(this.createRecommendation({
        type: "automate",
        title: "缓存历史证据包以加速构建",
        impact: "medium",
        effort: "medium",
        affectedSteps: ["evidence_pack"],
        estimatedImprovement:
          `证据打包步骤平均耗时 ${Math.round(evidenceStat.avgDuration / 60)} 分钟，启用缓存后预计可减少约 50-70% 的构建时间`,
        description:
          `证据打包步骤的平均耗时为 ${Math.round(evidenceStat.avgDuration / 60)} 分钟，超出预期。建议：\n` +
          `1. 对同一 repo 的未变更文件复用之前生成的 evidence\n` +
          `2. 使用增量构建：仅 rebuild 变更影响范围内的证据\n` +
          `3. 预计算常用规则匹配结果并缓存`,
      }));
    }

    // 如果有来自瓶颈分析的额外建议，合并进去（去重）
    for (const bottleneck of bottlenecks) {
      const alreadyCovered = recommendations.some((r) =>
        r.affectedSteps.includes(bottleneck.stepName)
      );
      if (!alreadyCovered && bottleneck.impactScore > 30) {
        recommendations.push(this.createRecommendation({
          type: "automate",
          title: `优化瓶颈步骤: ${bottleneck.stepName}`,
          impact: bottleneck.impactScore > 60 ? "high" : "medium",
          effort: "medium",
          affectedSteps: [bottleneck.stepName],
          estimatedImprovement: bottleneck.recommendation,
          description: bottleneck.recommendation,
        }));
      }
    }

    // 按影响优先级排序
    const impactOrder: Record<ImpactLevel, number> = {
      high: 0,
      medium: 1,
      low: 2,
    };
    recommendations.sort(
      (a, b) => impactOrder[a.impact] - impactOrder[b.impact]
    );

    this.logger.log(`生成了 ${recommendations.length} 条优化建议`);
    return recommendations;
  }

  // ==========================================================================
  // 策略影响评估
  // ==========================================================================

  /**
   * 评估策略变更前后对交付指标的影响
   *
   * 对比两个时间段的交付指标，计算各维度的变化百分比和改善方向。
   *
   * @param orgId 组织 ID
   * @param beforeDate 策略变更前的时间点
   * @param afterDate 策略变更后的时间点
   */
  async evaluateStrategyImpact(
    orgId: string,
    beforeDate: Date,
    afterDate: Date
  ): Promise<StrategyImpact[]> {
    this.logger.log(
      `评估策略影响: org=${orgId}, before=${beforeDate.toISOString()}, after=${afterDate.toISOString()}`
    );

    const now = new Date();

    // 前一阶段：beforeDate 到 afterDate
    const beforeRange = { from: beforeDate, to: afterDate };

    // 后一阶段：afterDate 到 now
    const afterRange = { from: afterDate, to: now };

    const [beforeMetrics, afterMetrics] = await Promise.all([
      this.analytics.getDeliveryMetrics(orgId, beforeRange),
      this.analytics.getDeliveryMetrics(orgId, afterRange),
    ]);

    const impacts: StrategyImpact[] = [];

    // 对比每个可量化指标
    const metricPairs: Array<{
      metric: string;
      beforeValue: number;
      afterValue: number;
      higherIsBetter: boolean;
    }> = [
      {
        metric: "平均交付时间（秒）",
        beforeValue: beforeMetrics.averageDeliveryTime,
        afterValue: afterMetrics.averageDeliveryTime,
        higherIsBetter: false, // 越低越好
      },
      {
        metric: "回滚率（%）",
        beforeValue: beforeMetrics.rollbackRate,
        afterValue: afterMetrics.rollbackRate,
        higherIsBetter: false,
      },
      {
        metric: "Bug 引入率（%）",
        beforeValue: beforeMetrics.bugIntroductionRate,
        afterValue: afterMetrics.bugIntroductionRate,
        higherIsBetter: false,
      },
      {
        metric: "自动合并成功率（%）",
        beforeValue: beforeMetrics.autoMergeSuccessRate,
        afterValue: afterMetrics.autoMergeSuccessRate,
        higherIsBetter: true,
      },
      {
        metric: "交付成功率（%）",
        beforeValue:
          beforeMetrics.totalWorkflows > 0
            ? (beforeMetrics.completedWorkflows / beforeMetrics.totalWorkflows) * 100
            : 100,
        afterValue:
          afterMetrics.totalWorkflows > 0
            ? (afterMetrics.completedWorkflows / afterMetrics.totalWorkflows) * 100
            : 100,
        higherIsBetter: true,
      },
    ];

    for (const pair of metricPairs) {
      const changePercent =
        pair.beforeValue !== 0
          ? Math.round(
              ((pair.afterValue - pair.beforeValue) / pair.beforeValue) * 10000
            ) / 100
          : pair.afterValue > 0
            ? 100
            : 0;

      const improved = pair.higherIsBetter
        ? pair.afterValue > pair.beforeValue
        : pair.afterValue < pair.beforeValue;

      impacts.push({
        metric: pair.metric,
        beforeValue: pair.beforeValue,
        afterValue: pair.afterValue,
        changePercent,
        improved,
      });
    }

    return impacts;
  }

  // ==========================================================================
  // 每周交付报告
  // ==========================================================================

  /**
   * 生成每周交付报告数据
   *
   * 综合交付指标、瓶颈分析、优化建议和趋势数据，
   * 生成一份完整的周度交付健康报告。
   *
   * @param orgId 组织 ID
   */
  async getWeeklyReportData(
    orgId: string
  ): Promise<WeeklyDeliveryReport> {
    this.logger.log(`生成周报数据: org=${orgId}`);

    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const timeRange = { from: weekAgo, to: now };

    // 并行获取各项数据
    const [metrics, bottlenecks, recommendations, rollbackTrend] =
      await Promise.all([
        this.analytics.getDeliveryMetrics(orgId, timeRange),
        this.analytics.identifyBottlenecks(orgId),
        this.generateRecommendations(orgId),
        this.analytics.getRollbackRateTrend(orgId, 7),
      ]);

    // 生成交付时间趋势（基于每天的工作流完成时间）
    const deliveryTimeTrend = await this.computeDeliveryTimeTrend(
      orgId,
      7
    );

    // 生成成功率趋势
    const successRateTrend = await this.computeSuccessRateTrend(orgId, 7);

    return {
      period: {
        from: weekAgo.toISOString().slice(0, 10),
        to: now.toISOString().slice(0, 10),
      },
      metrics,
      bottlenecks,
      recommendations,
      trends: {
        deliveryTime: deliveryTimeTrend,
        rollbackRate: rollbackTrend,
        successRate: successRateTrend,
      },
    };
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 创建优化建议的工厂方法
   */
  private createRecommendation(params: {
    type: RecommendationType;
    title: string;
    impact: ImpactLevel;
    effort: ImpactLevel;
    affectedSteps: string[];
    estimatedImprovement: string;
    description: string;
  }): StrategyRecommendation {
    return {
      id: stableId("rec", randomUUID()),
      type: params.type,
      title: params.title,
      description: params.description,
      impact: params.impact,
      effort: params.effort,
      affectedSteps: params.affectedSteps,
      estimatedImprovement: params.estimatedImprovement,
    };
  }

  /**
   * 获取默认时间范围（最近 30 天）
   */
  private defaultTimeRange(): { from: Date; to: Date } {
    const now = new Date();
    return {
      from: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
      to: now,
    };
  }

  /**
   * 计算每日交付时间趋势
   */
  private async computeDeliveryTimeTrend(
    orgId: string,
    days: number
  ): Promise<TrendDataPoint[]> {
    const allWorkflows = await this.store.listDeliveryWorkflows(orgId);
    const now = new Date();
    const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const dailyData = new Map<string, number[]>();

    for (const wf of allWorkflows) {
      const createdDate = new Date(wf.createdAt);
      if (createdDate < cutoff || wf.status !== "completed") continue;

      const key = createdDate.toISOString().slice(0, 10);
      const duration =
        (new Date(wf.updatedAt).getTime() - createdDate.getTime()) / 1000;

      const durations = dailyData.get(key) ?? [];
      durations.push(duration);
      dailyData.set(key, durations);
    }

    const trend: TrendDataPoint[] = [];
    for (let i = 0; i < days; i++) {
      const day = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = day.toISOString().slice(0, 10);
      const durations = dailyData.get(key) ?? [];
      const avg =
        durations.length > 0
          ? Math.round(
              durations.reduce((s, d) => s + d, 0) / durations.length
            )
          : 0;
      trend.push({ date: key, value: avg });
    }

    return trend.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
  }

  /**
   * 计算每日成功率趋势
   */
  private async computeSuccessRateTrend(
    orgId: string,
    days: number
  ): Promise<TrendDataPoint[]> {
    const allWorkflows = await this.store.listDeliveryWorkflows(orgId);
    const now = new Date();
    const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const dailyData = new Map<
      string,
      { total: number; completed: number }
    >();

    for (const wf of allWorkflows) {
      const createdDate = new Date(wf.createdAt);
      if (createdDate < cutoff) continue;

      const key = createdDate.toISOString().slice(0, 10);
      const data = dailyData.get(key) ?? { total: 0, completed: 0 };
      data.total++;
      if (wf.status === "completed") {
        data.completed++;
      }
      dailyData.set(key, data);
    }

    const trend: TrendDataPoint[] = [];
    for (let i = 0; i < days; i++) {
      const day = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = day.toISOString().slice(0, 10);
      const data = dailyData.get(key) ?? { total: 0, completed: 0 };
      trend.push({
        date: key,
        value:
          data.total > 0
            ? Math.round((data.completed / data.total) * 10000) / 100
            : 100,
      });
    }

    return trend.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
  }
}
