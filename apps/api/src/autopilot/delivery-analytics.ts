// =============================================================================
// 交付数据分析服务（Delivery Analytics）
// =============================================================================
// 分析组织级交付流水线的历史数据，提供指标汇总、步骤耗时分布、回滚率趋势
// 和瓶颈识别等功能，为策略优化器提供数据基础。
// =============================================================================

import { Injectable, Inject, Logger } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
} from "../persistence/shipguard-store.port";
import type { ShipGuardStore } from "../persistence/shipguard-store.port";
import type {
  DeliveryWorkflowRecord,
  WorkflowStepExecutionRecord,
} from "../persistence/shipguard-store.port";

// =============================================================================
// 数据模型
// =============================================================================

/** 交付指标汇总 */
export interface DeliveryMetrics {
  /** 工作流总数 */
  totalWorkflows: number;
  /** 已完成工作流数 */
  completedWorkflows: number;
  /** 失败工作流数 */
  failedWorkflows: number;
  /** 已回滚的工作流数 */
  rolledBackWorkflows: number;
  /** 平均交付时间（秒） */
  averageDeliveryTime: number;
  /** 步骤名 → 平均耗时（秒） */
  averageStepTime: Record<string, number>;
  /** 回滚率（百分比 0-100） */
  rollbackRate: number;
  /** Bug 引入率（百分比 0-100） */
  bugIntroductionRate: number;
  /** 自动合并成功率（百分比 0-100） */
  autoMergeSuccessRate: number;
}

/** 步骤耗时统计数据 */
export interface StepDurationStats {
  /** 步骤名称 */
  stepName: string;
  /** 平均耗时（秒） */
  avgDuration: number;
  /** P50 耗时（秒） */
  p50Duration: number;
  /** P95 耗时（秒） */
  p95Duration: number;
  /** 最大耗时（秒） */
  maxDuration: number;
  /** 样本数量 */
  count: number;
}

/** 趋势数据点 */
export interface TrendDataPoint {
  /** ISO 日期字符串 */
  date: string;
  /** 指标值 */
  value: number;
}

/** 瓶颈分析结果 */
export interface Bottleneck {
  /** 步骤名称 */
  stepName: string;
  /** 平均耗时（秒） */
  avgDuration: number;
  /** 影响评分（0-100，越高越需关注） */
  impactScore: number;
  /** 优化建议 */
  recommendation: string;
}

// =============================================================================
// 常量定义
// =============================================================================

/** 默认时间窗口（天数） */
const DEFAULT_WINDOW_DAYS = 30;

/** 默认趋势天数 */
const DEFAULT_TREND_DAYS = 30;

/** 10分钟（秒） */
const TEN_MINUTES_SEC = 600;

/** 5分钟（秒） */
const FIVE_MINUTES_SEC = 300;

/** 50% 阈值 */
const BLOCK_THRESHOLD = 0.5;

// =============================================================================
// 服务实现
// =============================================================================

@Injectable()
export class DeliveryAnalytics {
  private readonly logger = new Logger(DeliveryAnalytics.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  // ==========================================================================
  // 交付指标汇总
  // ==========================================================================

  /**
   * 获取指定时间范围内的交付指标汇总
   *
   * 从工作流记录和步骤执行数据中计算整体交付健康度指标。
   *
   * @param orgId 组织 ID
   * @param timeRange 时间范围
   */
  async getDeliveryMetrics(
    orgId: string,
    timeRange: { from: Date; to: Date }
  ): Promise<DeliveryMetrics> {
    this.logger.log(
      `计算交付指标: org=${orgId}, from=${timeRange.from.toISOString()}, to=${timeRange.to.toISOString()}`
    );

    // 获取组织下所有工作流
    const allWorkflows = await this.store.listDeliveryWorkflows(orgId);

    // 按时间范围过滤
    const wfsInRange = allWorkflows.filter(
      (w) =>
        new Date(w.createdAt) >= timeRange.from &&
        new Date(w.createdAt) <= timeRange.to
    );

    // 基本计数
    const totalWorkflows = wfsInRange.length;
    const completedWorkflows = wfsInRange.filter(
      (w) => w.status === "completed"
    ).length;
    const failedWorkflows = wfsInRange.filter(
      (w) => w.status === "failed"
    ).length;

    // 回滚计数：检查 metadata 中是否有回滚标记
    const rolledBackWorkflows = wfsInRange.filter((w) => {
      const meta = w.metadata as Record<string, unknown> | undefined;
      return (
        meta?.rollback === true ||
        meta?.rolled_back === true ||
        meta?.rollback_reason !== undefined
      );
    }).length;

    // 平均交付时间：已完成工作流的 created → updated 时间差
    let averageDeliveryTime = 0;
    const completedWfs = wfsInRange.filter((w) => w.status === "completed");
    if (completedWfs.length > 0) {
      const totalDuration = completedWfs.reduce((sum, w) => {
        const created = new Date(w.createdAt).getTime();
        const updated = new Date(w.updatedAt).getTime();
        return sum + (updated - created) / 1000; // 转换为秒
      }, 0);
      averageDeliveryTime = Math.round(totalDuration / completedWfs.length);
    }

    // 平均步骤耗时：从所有已完成工作流的步骤执行记录中计算
    const averageStepTime = await this.computeAverageStepTimes(
      completedWfs.slice(0, 200) // 限制样本量防止内存压力
    );

    // 回滚率
    const rollbackRate =
      totalWorkflows > 0
        ? Math.round((rolledBackWorkflows / totalWorkflows) * 10000) / 100
        : 0;

    // Bug 引入率：从分析报告中获取 findings 密度
    const bugIntroductionRate = await this.estimateBugIntroductionRate(
      orgId,
      timeRange
    );

    // 自动合并成功率：从 auto-merge 日志中计算
    const autoMergeSuccessRate = await this.estimateAutoMergeSuccessRate(
      orgId,
      timeRange
    );

    return {
      totalWorkflows,
      completedWorkflows,
      failedWorkflows,
      rolledBackWorkflows,
      averageDeliveryTime,
      averageStepTime,
      rollbackRate,
      bugIntroductionRate,
      autoMergeSuccessRate,
    };
  }

  // ==========================================================================
  // 步骤耗时分布
  // ==========================================================================

  /**
   * 获取每个步骤的耗时分布统计
   *
   * 对已完成工作流的步骤执行记录进行分析，输出 P50/P95/最大/平均值。
   *
   * @param orgId 组织 ID
   */
  async getStepDurationDistribution(
    orgId: string
  ): Promise<StepDurationStats[]> {
    this.logger.log(`计算步骤耗时分布: org=${orgId}`);

    const allWorkflows = await this.store.listDeliveryWorkflows(orgId);
    const completedWfs = allWorkflows.filter(
      (w) => w.status === "completed"
    ).slice(0, 200);

    // 按步骤名聚合所有耗时样本
    const stepDurations = new Map<string, number[]>();

    for (const wf of completedWfs) {
      const steps = await this.getStepExecutionsSafe(wf.id);
      for (const step of steps) {
        if (
          step.stepName &&
          step.status === "completed" &&
          step.startedAt &&
          step.completedAt
        ) {
          const duration =
            (new Date(step.completedAt).getTime() -
              new Date(step.startedAt).getTime()) /
            1000;
          if (duration > 0) {
            const durations = stepDurations.get(step.stepName) ?? [];
            durations.push(duration);
            stepDurations.set(step.stepName, durations);
          }
        }
      }
    }

    // 计算每个步骤的统计数据
    const stats: StepDurationStats[] = [];
    for (const [stepName, durations] of stepDurations) {
      durations.sort((a, b) => a - b);
      const count = durations.length;
      const avgDuration = Math.round(
        durations.reduce((s, d) => s + d, 0) / count
      );
      const p50Duration = Math.round(this.percentile(durations, 0.5));
      const p95Duration = Math.round(this.percentile(durations, 0.95));
      const maxDuration = Math.round(durations[count - 1]!);

      stats.push({
        stepName,
        avgDuration,
        p50Duration,
        p95Duration,
        maxDuration,
        count,
      });
    }

    return stats.sort((a, b) => b.avgDuration - a.avgDuration);
  }

  // ==========================================================================
  // 回滚率趋势
  // ==========================================================================

  /**
   * 获取回滚率趋势数据
   *
   * 按天聚合回滚事件，输出最近 N 天的回滚率变化趋势。
   *
   * @param orgId 组织 ID
   * @param days 趋势天数（默认 30）
   */
  async getRollbackRateTrend(
    orgId: string,
    days: number = DEFAULT_TREND_DAYS
  ): Promise<TrendDataPoint[]> {
    this.logger.log(`计算回滚率趋势: org=${orgId}, days=${days}`);

    const allWorkflows = await this.store.listDeliveryWorkflows(orgId);
    const now = new Date();
    const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    // 按天聚合
    const dailyData = new Map<
      string,
      { total: number; rolledBack: number }
    >();

    // 初始化日期键
    for (let i = 0; i < days; i++) {
      const day = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = day.toISOString().slice(0, 10);
      dailyData.set(key, { total: 0, rolledBack: 0 });
    }

    for (const wf of allWorkflows) {
      const createdDate = new Date(wf.createdAt);
      if (createdDate < cutoff) continue;

      const key = createdDate.toISOString().slice(0, 10);
      const data = dailyData.get(key);
      if (!data) continue;

      data.total++;
      const meta = wf.metadata as Record<string, unknown> | undefined;
      if (
        meta?.rollback === true ||
        meta?.rolled_back === true ||
        meta?.rollback_reason !== undefined
      ) {
        data.rolledBack++;
      }
    }

    // 转换为趋势数据点
    const trend: TrendDataPoint[] = [];
    for (const [date, data] of dailyData) {
      trend.push({
        date,
        value:
          data.total > 0
            ? Math.round((data.rolledBack / data.total) * 10000) / 100
            : 0,
      });
    }

    return trend.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
  }

  // ==========================================================================
  // 瓶颈识别
  // ==========================================================================

  /**
   * 识别交付流水线中的瓶颈步骤
   *
   * 基于步骤耗时占比计算影响评分（0-100），并生成优化建议。
   *
   * @param orgId 组织 ID
   */
  async identifyBottlenecks(orgId: string): Promise<Bottleneck[]> {
    this.logger.log(`识别瓶颈: org=${orgId}`);

    const stepStats = await this.getStepDurationDistribution(orgId);

    if (stepStats.length === 0) {
      return [];
    }

    // 计算每个步骤的总体占比
    const totalAggTime = stepStats.reduce(
      (sum, s) => sum + s.avgDuration,
      0
    );

    const bottlenecks: Bottleneck[] = [];

    for (const stat of stepStats) {
      // 影响评分：基于耗时占比和 P95 离群程度
      const timeShare =
        totalAggTime > 0 ? stat.avgDuration / totalAggTime : 0;
      const outlierFactor =
        stat.avgDuration > 0 ? stat.p95Duration / stat.avgDuration : 1;

      // 耗时占比越大、P95 越离群，影响评分越高
      const impactScore = Math.min(
        Math.round((timeShare * 0.6 + Math.min(outlierFactor - 1, 1) * 0.4) * 100),
        100
      );

      // 只有当影响评分超过 5 分才视为瓶颈
      if (impactScore < 5 && stat.avgDuration < 60) continue;

      const recommendation = this.generateBottleneckRecommendation(
        stat.stepName,
        stat.avgDuration
      );

      bottlenecks.push({
        stepName: stat.stepName,
        avgDuration: stat.avgDuration,
        impactScore,
        recommendation,
      });
    }

    return bottlenecks.sort((a, b) => b.impactScore - a.impactScore);
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 计算已完成工作流中各步骤的平均耗时
   */
  private async computeAverageStepTimes(
    workflows: DeliveryWorkflowRecord[]
  ): Promise<Record<string, number>> {
    const stepTimeSums = new Map<string, number>();
    const stepTimeCounts = new Map<string, number>();

    for (const wf of workflows) {
      const steps = await this.getStepExecutionsSafe(wf.id);
      for (const step of steps) {
        if (
          step.stepName &&
          step.status === "completed" &&
          step.startedAt &&
          step.completedAt
        ) {
          const duration =
            (new Date(step.completedAt).getTime() -
              new Date(step.startedAt).getTime()) /
            1000;
          if (duration > 0) {
            stepTimeSums.set(
              step.stepName,
              (stepTimeSums.get(step.stepName) ?? 0) + duration
            );
            stepTimeCounts.set(
              step.stepName,
              (stepTimeCounts.get(step.stepName) ?? 0) + 1
            );
          }
        }
      }
    }

    const result: Record<string, number> = {};
    for (const [name, sum] of stepTimeSums) {
      const count = stepTimeCounts.get(name) ?? 1;
      result[name] = Math.round(sum / count);
    }

    return result;
  }

  /**
   * 估算 Bug 引入率
   *
   * 通过分析报告中的高严重度 finding 密度来估算 Bug 引入比例。
   */
  private async estimateBugIntroductionRate(
    orgId: string,
    timeRange: { from: Date; to: Date }
  ): Promise<number> {
    try {
      const { items: repos } = await this.store.listRepositoriesByOrganization(
        orgId,
        { limit: 50 }
      );

      let totalReports = 0;
      let bugReports = 0;

      for (const repo of repos) {
        if (!repo.isActive) continue;
        const result = await this.store.listAnalysisReports(orgId, {
          repositoryId: repo.id,
          from: timeRange.from,
          to: timeRange.to,
          limit: 100,
        });
        for (const report of result.items) {
          totalReports++;
          // 如果报告中有 high 或 critical 严重度的 finding，视为引入 Bug
          const hasBug = report.findings?.some(
            (f) =>
              (f as any).severity === "high" ||
              (f as any).severity === "critical"
          );
          if (hasBug) bugReports++;
        }
      }

      return totalReports > 0
        ? Math.round((bugReports / totalReports) * 10000) / 100
        : 0;
    } catch (err) {
      this.logger.debug(`Bug 引入率估算失败: ${err}`);
      return 0;
    }
  }

  /**
   * 估算自动合并成功率
   *
   * 通过 auto-merge 日志中已完成 vs 失败的比率计算。
   */
  private async estimateAutoMergeSuccessRate(
    orgId: string,
    timeRange: { from: Date; to: Date }
  ): Promise<number> {
    try {
      // 获取组织下所有 PR
      const { items: repos } = await this.store.listRepositoriesByOrganization(
        orgId,
        { limit: 50 }
      );

      let totalMergeLogs = 0;
      let successMerges = 0;

      for (const repo of repos) {
        if (!repo.isActive) continue;
        const { items: prs } = await this.store.listPullRequestsByRepository(
          repo.id,
          { limit: 50 }
        );

        for (const pr of prs) {
          try {
            const logs = await this.store.listAutoMergeLogs(pr.id);
            for (const log of logs) {
              const logCreated = (log as any).createdAt
                ? new Date((log as any).createdAt)
                : null;
              if (
                logCreated &&
                logCreated >= timeRange.from &&
                logCreated <= timeRange.to
              ) {
                totalMergeLogs++;
                if ((log as any).status === "merged") {
                  successMerges++;
                }
              }
            }
          } catch {
            // 部分 PR 可能没有 auto-merge 日志，跳过
          }
        }
      }

      return totalMergeLogs > 0
        ? Math.round((successMerges / totalMergeLogs) * 10000) / 100
        : 100; // 无数据时默认 100%
    } catch (err) {
      this.logger.debug(`自动合并成功率估算失败: ${err}`);
      return 100;
    }
  }

  /**
   * 安全地获取工作流步骤执行记录
   */
  private async getStepExecutionsSafe(
    workflowId: string
  ): Promise<WorkflowStepExecutionRecord[]> {
    try {
      const steps = await this.store.getWorkflowStepExecutions(workflowId);
      return steps;
    } catch (err) {
      this.logger.debug(`获取步骤执行记录失败: ${workflowId} - ${err}`);
      return [];
    }
  }

  /**
   * 计算百分位数
   */
  private percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const index = Math.ceil(p * sorted.length) - 1;
    return sorted[Math.max(0, Math.min(index, sorted.length - 1))]!;
  }

  /**
   * 生成瓶颈优化建议
   */
  private generateBottleneckRecommendation(
    stepName: string,
    avgDuration: number
  ): string {
    const minutes = Math.round(avgDuration / 60);

    switch (stepName) {
      case "agent_implement":
        return `Agent 实现步骤平均耗时 ${minutes} 分钟，建议优化 Agent prompt 模板，提升代码生成效率`;
      case "test_generate":
        return `测试生成步骤平均耗时 ${minutes} 分钟，推荐并行化测试生成或启用测试缓存`;
      case "human_review":
        return `人工审核步骤平均耗时 ${minutes} 分钟，建议调整自动合并阈值，减少需人工审核的场景`;
      case "evidence_pack":
        return `证据打包步骤平均耗时 ${minutes} 分钟，推荐缓存历史证据包以加速构建`;
      case "plan_generate":
        return `计划生成步骤平均耗时 ${minutes} 分钟，建议优化需求解析逻辑`;
      case "risk_assess":
        return `风险评估步骤平均耗时 ${minutes} 分钟，可考虑预计算风险模型`;
      case "pr_create":
        return `PR 创建步骤平均耗时 ${minutes} 分钟，建议优化 PR 模板生成`;
      case "release_guard":
        return `发布守卫步骤平均耗时 ${minutes} 分钟，推荐并行化检查项`;
      case "observe":
        return `发布观察步骤平均耗时 ${minutes} 分钟，建议缩短观测窗口`;
      default:
        return `步骤 ${stepName} 平均耗时 ${minutes} 分钟，建议检查是否可并行化或优化`;
    }
  }
}
