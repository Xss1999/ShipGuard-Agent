// =============================================================================
// 交付分析 REST API 控制器（Analytics API Controller）
// =============================================================================
// 为工程团队提供交付流水线的分析仪表盘 API，包括交付指标、瓶颈分析、
// 优化建议和趋势数据等。
//
// 所有端点需要 `autopilot:read` 权限。
//
// 端点列表：
//   GET /api/v1/orgs/:orgId/autopilot/analytics/metrics        → 交付指标
//   GET /api/v1/orgs/:orgId/autopilot/analytics/bottlenecks      → 瓶颈分析
//   GET /api/v1/orgs/:orgId/autopilot/analytics/recommendations   → 优化建议
//   GET /api/v1/orgs/:orgId/autopilot/analytics/weekly-report     → 周报数据
//   GET /api/v1/orgs/:orgId/autopilot/analytics/trends            → 趋势数据
// =============================================================================

import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Logger,
  BadRequestException,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import { DeliveryAnalytics } from "./delivery-analytics";
import { StrategyOptimizer } from "./strategy-optimizer";

// =============================================================================
// 常量定义
// =============================================================================

/** 默认时间窗口天数 */
const DEFAULT_WINDOW_DAYS = 30;

/** 默认趋势天数 */
const DEFAULT_TREND_DAYS = 30;

// =============================================================================
// 控制器实现
// =============================================================================

@Controller()
export class AnalyticsApiController {
  private readonly logger = new Logger(AnalyticsApiController.name);

  constructor(
    private readonly analytics: DeliveryAnalytics,
    private readonly optimizer: StrategyOptimizer
  ) {}

  // ==========================================================================
  // 交付指标
  // ==========================================================================

  /**
   * 获取组织交付指标汇总
   *
   * @example
   * GET /api/v1/orgs/org_123/autopilot/analytics/metrics?from=2025-01-01T00:00:00Z&to=2025-02-01T00:00:00Z
   */
  @Get("/api/v1/orgs/:orgId/autopilot/analytics/metrics")
  @RequirePermission("autopilot:read")
  async getMetrics(
    @Param("orgId") orgId: string,
    @Query("from") fromStr?: string,
    @Query("to") toStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询交付指标: org=${orgId}`);

    const timeRange = this.parseTimeRange(fromStr, toStr);
    const metrics = await this.analytics.getDeliveryMetrics(
      orgId,
      timeRange
    );

    return apiOk(
      {
        metrics,
        org_id: orgId,
        time_range: {
          from: timeRange.from.toISOString(),
          to: timeRange.to.toISOString(),
        },
        generated_at: new Date().toISOString(),
      },
      request!
    );
  }

  // ==========================================================================
  // 瓶颈分析
  // ==========================================================================

  /**
   * 获取交付流水线瓶颈分析
   *
   * @example
   * GET /api/v1/orgs/org_123/autopilot/analytics/bottlenecks
   */
  @Get("/api/v1/orgs/:orgId/autopilot/analytics/bottlenecks")
  @RequirePermission("autopilot:read")
  async getBottlenecks(
    @Param("orgId") orgId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询瓶颈分析: org=${orgId}`);

    const bottlenecks = await this.analytics.identifyBottlenecks(orgId);
    const stepDurations = await this.analytics.getStepDurationDistribution(
      orgId
    );

    return apiOk(
      {
        bottlenecks,
        step_durations: stepDurations,
        org_id: orgId,
        generated_at: new Date().toISOString(),
      },
      request!
    );
  }

  // ==========================================================================
  // 优化建议
  // ==========================================================================

  /**
   * 获取策略优化建议
   *
   * @example
   * GET /api/v1/orgs/org_123/autopilot/analytics/recommendations
   */
  @Get("/api/v1/orgs/:orgId/autopilot/analytics/recommendations")
  @RequirePermission("autopilot:read")
  async getRecommendations(
    @Param("orgId") orgId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询优化建议: org=${orgId}`);

    const recommendations = await this.optimizer.generateRecommendations(
      orgId
    );

    return apiOk(
      {
        recommendations,
        org_id: orgId,
        generated_at: new Date().toISOString(),
      },
      request!
    );
  }

  // ==========================================================================
  // 周报数据
  // ==========================================================================

  /**
   * 获取每周交付报告数据
   *
   * @example
   * GET /api/v1/orgs/org_123/autopilot/analytics/weekly-report
   */
  @Get("/api/v1/orgs/:orgId/autopilot/analytics/weekly-report")
  @RequirePermission("autopilot:read")
  async getWeeklyReport(
    @Param("orgId") orgId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询周报数据: org=${orgId}`);

    const report = await this.optimizer.getWeeklyReportData(orgId);

    return apiOk(
      {
        ...report,
        org_id: orgId,
        generated_at: new Date().toISOString(),
      },
      request!
    );
  }

  // ==========================================================================
  // 趋势数据
  // ==========================================================================

  /**
   * 获取交付趋势数据
   *
   * @example
   * GET /api/v1/orgs/org_123/autopilot/analytics/trends?days=30
   */
  @Get("/api/v1/orgs/:orgId/autopilot/analytics/trends")
  @RequirePermission("autopilot:read")
  async getTrends(
    @Param("orgId") orgId: string,
    @Query("days") daysStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询趋势数据: org=${orgId}, days=${daysStr}`);

    const days = this.parseDays(daysStr);

    // 并行获取各项趋势
    const [rollbackTrend, stepDurations] = await Promise.all([
      this.analytics.getRollbackRateTrend(orgId, days),
      this.analytics.getStepDurationDistribution(orgId),
    ]);

    return apiOk(
      {
        rollback_trend: rollbackTrend,
        step_durations: stepDurations,
        org_id: orgId,
        days,
        generated_at: new Date().toISOString(),
      },
      request!
    );
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 解析日期范围参数 `from` 和 `to`
   *
   * 如果未提供，使用默认窗口（当前日期向前推 DEFAULT_WINDOW_DAYS 天）。
   */
  private parseTimeRange(
    fromStr?: string,
    toStr?: string
  ): { from: Date; to: Date } {
    const now = new Date();

    if (fromStr && toStr) {
      const from = new Date(fromStr);
      const to = new Date(toStr);

      if (isNaN(from.getTime())) {
        throw new BadRequestException(
          `from 参数格式无效: "${fromStr}"，请使用 ISO 8601 格式`
        );
      }
      if (isNaN(to.getTime())) {
        throw new BadRequestException(
          `to 参数格式无效: "${toStr}"，请使用 ISO 8601 格式`
        );
      }
      if (from >= to) {
        throw new BadRequestException("from 参数必须早于 to 参数");
      }

      return { from, to };
    }

    // 默认：最近 30 天
    return {
      from: new Date(now.getTime() - DEFAULT_WINDOW_DAYS * 24 * 60 * 60 * 1000),
      to: now,
    };
  }

  /**
   * 解析趋势天数参数
   */
  private parseDays(daysStr?: string): number {
    if (!daysStr) return DEFAULT_TREND_DAYS;
    const days = parseInt(daysStr, 10);
    if (isNaN(days) || days < 1) return DEFAULT_TREND_DAYS;
    return Math.min(days, 365); // 最多 365 天
  }
}
