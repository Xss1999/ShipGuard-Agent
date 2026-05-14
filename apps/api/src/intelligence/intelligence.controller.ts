// =============================================================================
// 工程智能 REST API 控制器（Intelligence Controller）
// =============================================================================
// 为 CTO/VP Engineering 提供跨仓库的工程智能仪表盘 API。
//
// 所有端点需要 `report:read` 权限，支持日期范围过滤和分页。
//
// 端点列表：
//   GET /api/v1/orgs/:orgId/intelligence/risk-heatmap       → 模块风险热力图
//   GET /api/v1/orgs/:orgId/intelligence/ai-code-impact      → AI 代码影响指标
//   GET /api/v1/orgs/:orgId/intelligence/review-pressure     → Review 压力指标
//   GET /api/v1/orgs/:orgId/intelligence/risk-concentration   → 风险聚集区
//   GET /api/v1/orgs/:orgId/intelligence/health-score        → 工程健康评分
//   GET /api/v1/orgs/:orgId/intelligence/summary             → 综合摘要
// =============================================================================

import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Logger,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import { IntelligenceService } from "./intelligence.service";
import { IntelligenceTimeRange } from "./intelligence-models";

// =============================================================================
// 常量定义
// =============================================================================

/** 默认时间窗口天数 */
const DEFAULT_WINDOW_DAYS = 30;

/** 默认分页条目数 */
const DEFAULT_PAGE_SIZE = 20;

/** 最大分页条目数 */
const MAX_PAGE_SIZE = 100;

// =============================================================================
// 控制器实现
// =============================================================================

@Controller()
export class IntelligenceController {
  private readonly logger = new Logger(IntelligenceController.name);

  constructor(
    private readonly intelligenceService: IntelligenceService
  ) {}

  // ==========================================================================
  // 风险热力图
  // ==========================================================================

  /**
   * 获取组织下的模块风险热力图
   *
   * @example
   * GET /api/v1/orgs/org_123/intelligence/risk-heatmap?from=2025-01-01T00:00:00Z&to=2025-02-01T00:00:00Z&limit=50&cursor=module_abc
   */
  @Get("/api/v1/orgs/:orgId/intelligence/risk-heatmap")
  @RequirePermission("report:read")
  async getRiskHeatmap(
    @Param("orgId") orgId: string,
    @Query("from") fromStr?: string,
    @Query("to") toStr?: string,
    @Query("limit") limitStr?: string,
    @Query("cursor") cursor?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询风险热力图: org=${orgId}`);

    const timeRange = this.parseTimeRange(fromStr, toStr);
    const limit = this.parseLimit(limitStr);

    const heatmap = await this.intelligenceService.getRiskHeatmap(
      orgId,
      timeRange
    );

    // 客户端分页
    let startIndex = 0;
    if (cursor) {
      const cursorIndex = heatmap.items.findIndex(
        (item) => item.moduleName === cursor
      );
      if (cursorIndex >= 0) startIndex = cursorIndex + 1;
    }

    const page = heatmap.items.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < heatmap.items.length;

    return apiOk(
      {
        items: page,
        next_cursor: hasMore ? page[page.length - 1]?.moduleName ?? null : null,
        has_more: hasMore,
        generated_at: heatmap.generatedAt,
        org_id: heatmap.orgId,
      },
      request!
    );
  }

  // ==========================================================================
  // AI 代码影响指标
  // ==========================================================================

  /**
   * 获取 AI vs 人工 PR 对比指标
   *
   * @example
   * GET /api/v1/orgs/org_123/intelligence/ai-code-impact?from=2025-01-01T00:00:00Z&to=2025-02-01T00:00:00Z
   */
  @Get("/api/v1/orgs/:orgId/intelligence/ai-code-impact")
  @RequirePermission("report:read")
  async getAICodeImpact(
    @Param("orgId") orgId: string,
    @Query("from") fromStr?: string,
    @Query("to") toStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询 AI 代码影响: org=${orgId}`);

    const timeRange = this.parseTimeRange(fromStr, toStr);
    const metrics = await this.intelligenceService.getAICodeImpact(
      orgId,
      timeRange
    );

    return apiOk(
      {
        ...metrics,
        org_id: orgId,
        time_range: {
          from: timeRange.from.toISOString(),
          to: timeRange.to.toISOString(),
        },
      },
      request!
    );
  }

  // ==========================================================================
  // Review 压力指标
  // ==========================================================================

  /**
   * 获取组织内 Reviewer 负荷分布和响应时间
   *
   * @example
   * GET /api/v1/orgs/org_123/intelligence/review-pressure?from=2025-01-01T00:00:00Z&to=2025-02-01T00:00:00Z&limit=20&cursor=user_abc
   */
  @Get("/api/v1/orgs/:orgId/intelligence/review-pressure")
  @RequirePermission("report:read")
  async getReviewPressure(
    @Param("orgId") orgId: string,
    @Query("from") fromStr?: string,
    @Query("to") toStr?: string,
    @Query("limit") limitStr?: string,
    @Query("cursor") cursor?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询 Review 压力: org=${orgId}`);

    const timeRange = this.parseTimeRange(fromStr, toStr);
    const limit = this.parseLimit(limitStr);

    const pressure = await this.intelligenceService.getReviewPressure(
      orgId,
      timeRange
    );

    // 客户端分页
    let startIndex = 0;
    if (cursor) {
      const cursorIndex = pressure.reviewers.findIndex(
        (r) => r.reviewerId === cursor
      );
      if (cursorIndex >= 0) startIndex = cursorIndex + 1;
    }

    const page = pressure.reviewers.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < pressure.reviewers.length;

    return apiOk(
      {
        reviewers: page,
        next_cursor: hasMore ? page[page.length - 1]?.reviewerId ?? null : null,
        has_more: hasMore,
        avg_review_response_hours: pressure.avgReviewResponseHours,
        pending_reviews: pressure.pendingReviews,
        review_distribution: pressure.reviewDistribution,
        org_id: orgId,
      },
      request!
    );
  }

  // ==========================================================================
  // 风险聚集区
  // ==========================================================================

  /**
   * 获取跨仓库的高风险聚集区
   *
   * @example
   * GET /api/v1/orgs/org_123/intelligence/risk-concentration?limit=10
   */
  @Get("/api/v1/orgs/:orgId/intelligence/risk-concentration")
  @RequirePermission("report:read")
  async getRiskConcentrationZones(
    @Param("orgId") orgId: string,
    @Query("limit") limitStr?: string,
    @Query("cursor") cursor?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询风险聚集区: org=${orgId}`);

    const limit = this.parseLimit(limitStr);

    const zones = await this.intelligenceService.getRiskConcentrationZones(
      orgId
    );

    // 客户端分页
    let startIndex = 0;
    if (cursor) {
      const cursorIndex = zones.findIndex((z) => z.path === cursor);
      if (cursorIndex >= 0) startIndex = cursorIndex + 1;
    }

    const page = zones.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < zones.length;

    return apiOk(
      {
        items: page,
        next_cursor: hasMore ? page[page.length - 1]?.path ?? null : null,
        has_more: hasMore,
        org_id: orgId,
      },
      request!
    );
  }

  // ==========================================================================
  // 工程健康评分
  // ==========================================================================

  /**
   * 获取组织整体工程健康评分 (0–100)
   *
   * @example
   * GET /api/v1/orgs/org_123/intelligence/health-score
   */
  @Get("/api/v1/orgs/:orgId/intelligence/health-score")
  @RequirePermission("report:read")
  async getHealthScore(
    @Param("orgId") orgId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询工程健康评分: org=${orgId}`);

    const healthScore =
      await this.intelligenceService.getEngineeringHealthScore(orgId);

    return apiOk(
      {
        ...healthScore,
        org_id: orgId,
        generated_at: new Date().toISOString(),
      },
      request!
    );
  }

  // ==========================================================================
  // 综合摘要
  // ==========================================================================

  /**
   * 获取工程智能综合摘要（含所有核心指标）
   *
   * @example
   * GET /api/v1/orgs/org_123/intelligence/summary?from=2025-01-01T00:00:00Z&to=2025-02-01T00:00:00Z
   */
  @Get("/api/v1/orgs/:orgId/intelligence/summary")
  @RequirePermission("report:read")
  async getSummary(
    @Param("orgId") orgId: string,
    @Query("from") fromStr?: string,
    @Query("to") toStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    this.logger.log(`查询综合摘要: org=${orgId}`);

    const timeRange = this.parseTimeRange(fromStr, toStr);

    const summary = await this.intelligenceService.getIntelligenceSummary(
      orgId,
      timeRange
    );

    return apiOk(summary, request!);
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
  ): IntelligenceTimeRange {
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
        throw new BadRequestException(
          "from 参数必须早于 to 参数"
        );
      }

      return { from, to };
    }

    // 默认：最近 30 天
    return {
      from: new Date(
        now.getTime() - DEFAULT_WINDOW_DAYS * 24 * 60 * 60 * 1000
      ),
      to: now,
    };
  }

  /**
   * 解析分页 limit 参数
   */
  private parseLimit(limitStr?: string): number {
    if (!limitStr) return DEFAULT_PAGE_SIZE;
    const limit = parseInt(limitStr, 10);
    if (isNaN(limit) || limit < 1) return DEFAULT_PAGE_SIZE;
    return Math.min(limit, MAX_PAGE_SIZE);
  }
}
