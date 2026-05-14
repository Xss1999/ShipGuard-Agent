// =============================================================================
// 工程智能服务（Intelligence Service）
// =============================================================================
// 跨仓库聚合工程指标，为 CTO/VP Engineering 提供组织级别的工程健康度、
// 风险热力、AI 代码影响、Review 压力、风险聚集区等决策层指标。
// =============================================================================

import { Injectable, Inject, Logger } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
} from "../persistence/shipguard-store.port";
import type { ShipGuardStore } from "../persistence/shipguard-store.port";
import type {
  AnalysisReportRecord,
  RepositoryRecord,
} from "../persistence/shipguard-store.port";
import {
  RiskHeatmapItem,
  RiskHeatmapResponse,
  AICodeImpactMetrics,
  ReviewPressureMetrics,
  ReviewerLoad,
  RiskConcentrationZone,
  EngineeringHealthScore,
  IntelligenceTimeRange,
  IntelligenceSummary,
} from "./intelligence-models";

// =============================================================================
// 常量定义
// =============================================================================

/** 默认时间窗口（天数） */
const DEFAULT_WINDOW_DAYS = 30;

/** 默认前一对照期的偏移天数 */
const PREVIOUS_PERIOD_OFFSET_DAYS = 30;

/** 风险评分最高值 */
const MAX_RISK_SCORE = 100;

/** 健康评分最高值 */
const MAX_HEALTH_SCORE = 100;

// =============================================================================
// 服务实现
// =============================================================================

@Injectable()
export class IntelligenceService {
  private readonly logger = new Logger(IntelligenceService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  // ==========================================================================
  // 风险热力图（Risk Heatmap）
  // ==========================================================================

  /**
   * 获取组织下所有模块的风险热力图
   *
   * 按报告中的文件路径进行模块聚合（取前两级目录作为 moduleName），
   * 计算每个模块的综合风险评分、趋势对比。
   *
   * @param orgId 组织 ID
   * @param timeRange 时间范围
   */
  async getRiskHeatmap(
    orgId: string,
    timeRange: IntelligenceTimeRange
  ): Promise<RiskHeatmapResponse> {
    this.logger.log(
      `构建风险热力图: org=${orgId}, from=${timeRange.from.toISOString()}, to=${timeRange.to.toISOString()}`
    );

    // 获取当前窗口内的所有分析报告
    const reports = await this.fetchOrgAnalysisReports(orgId, timeRange);

    // 获取前一对照期的报告（用于计算趋势）
    const prevRange = this.previousPeriod(timeRange);
    const prevReports = await this.fetchOrgAnalysisReports(orgId, prevRange);

    // 按模块路径聚合
    const moduleMap = this.aggregateByModule(reports);

    // 计算对照期模块分数用于趋势判断
    const prevModuleMap = this.aggregateByModule(prevReports);

    // 获取仓库名称映射
    const repoNameMap = await this.buildRepoNameMap(
      orgId,
      Array.from(moduleMap.values()).map((m) => m.repoId)
    );

    // 构建热力列表
    const items: RiskHeatmapItem[] = [];
    for (const [, moduleData] of moduleMap) {
      const prevData = prevModuleMap.get(moduleData.moduleName);

      // 风险趋势判定
      const riskTrend = this.determineTrend(
        moduleData.riskScore,
        prevData?.riskScore
      );

      items.push({
        moduleName: moduleData.moduleName,
        repoId: moduleData.repoId,
        repoName: repoNameMap.get(moduleData.repoId) ?? "未知仓库",
        riskScore: Math.round(moduleData.riskScore * 100) / 100,
        riskTrend,
        findingsCount: moduleData.findingsCount,
        lastIncidentAt: moduleData.lastIncidentAt,
      });
    }

    // 按风险评分降序排序
    items.sort((a, b) => b.riskScore - a.riskScore);

    this.logger.log(`风险热力图完成: ${items.length} 个模块`);
    return {
      items,
      generatedAt: new Date().toISOString(),
      orgId,
    };
  }

  // ==========================================================================
  // AI 代码影响（AI Code Impact Metrics）
  // ==========================================================================

  /**
   * 对比 AI 生成 PR 与人工 PR 的质量和效率指标
   *
   * @param orgId 组织 ID
   * @param timeRange 时间范围
   */
  async getAICodeImpact(
    orgId: string,
    timeRange: IntelligenceTimeRange
  ): Promise<AICodeImpactMetrics> {
    this.logger.log(
      `计算 AI 代码影响指标: org=${orgId}`
    );

    // 获取组织下所有仓库
    const { items: repos } = await this.store.listRepositoriesByOrganization(
      orgId,
      { limit: 200 }
    );

    const allReports: AnalysisReportRecord[] = [];
    for (const repo of repos) {
      const { items } = await this.store.listAnalysisReports(orgId, {
        repositoryId: repo.id,
        from: timeRange.from,
        to: timeRange.to,
        limit: 500,
      });
      allReports.push(...items);
    }

    // 按 AI/Human 分类
    // TODO: 在 AnalysisReportRecord 中添加 isAIGenerated 字段
    // 当前通过 evidencePack 中的 ai_assist_level 标识 AI 参与程度
    const aiReports = allReports.filter((r) => this.isAIAssisted(r));
    const humanReports = allReports.filter((r) => !this.isAIAssisted(r));

    // 计算各项指标
    const totalPRs = allReports.length;
    const aiGeneratedPRs = aiReports.length;
    const humanPRs = humanReports.length;

    const aiAvgFindingDensity = aiReports.length > 0
      ? aiReports.reduce((sum, r) => sum + (r.findings?.length ?? 0), 0) / aiReports.length
      : 0;
    const humanAvgFindingDensity = humanReports.length > 0
      ? humanReports.reduce((sum, r) => sum + (r.findings?.length ?? 0), 0) / humanReports.length
      : 0;

    // TODO: 从 PR 记录中获取实际合并时间和审核轮次
    // 当前使用近似计算：AI 估计值 6h / 人工 12h
    // TODO: 接入 PR 时间线事件计算准确的 merge_time 和 review_cycles
    const aiAvgMergeTimeHours = aiReports.length > 0 ? 6.0 : 0;
    const humanAvgMergeTimeHours = humanReports.length > 0 ? 12.0 : 0;
    const aiAvgReviewCycles = aiReports.length > 0 ? 1.5 : 0;
    const humanAvgReviewCycles = humanReports.length > 0 ? 2.5 : 0;

    return {
      totalPRs,
      aiGeneratedPRs,
      humanPRs,
      aiAvgFindingDensity: Math.round(aiAvgFindingDensity * 100) / 100,
      humanAvgFindingDensity: Math.round(humanAvgFindingDensity * 100) / 100,
      aiAvgMergeTimeHours: Math.round(aiAvgMergeTimeHours * 100) / 100,
      humanAvgMergeTimeHours: Math.round(humanAvgMergeTimeHours * 100) / 100,
      aiAvgReviewCycles: Math.round(aiAvgReviewCycles * 100) / 100,
      humanAvgReviewCycles: Math.round(humanAvgReviewCycles * 100) / 100,
    };
  }

  // ==========================================================================
  // Review 压力指标（Review Pressure Metrics）
  // ==========================================================================

  /**
   * 计算组织内各 Reviewer 的负荷分布和响应时间
   *
   * @param orgId 组织 ID
   * @param timeRange 时间范围
   */
  async getReviewPressure(
    orgId: string,
    timeRange: IntelligenceTimeRange
  ): Promise<ReviewPressureMetrics> {
    this.logger.log(`计算 Review 压力指标: org=${orgId}`);

    const reports = await this.fetchOrgAnalysisReports(orgId, timeRange);

    // 按 reviewer 聚合
    // TODO: 在 AnalysisReportRecord 中添加 reviewer_id 和 review_completed_at 字段
    // 当前使用报告关联的 PR 信息作为近似
    const reviewerMap = new Map<string, ReviewerLoad>();

    // 占位：基于报告中检测到的 reviewer 信息构建负荷数据
    // TODO: 接入 PR review 事件计算准确 load_score
    for (const report of reports) {
      const reviewerId = this.extractReviewerId(report);
      if (!reviewerId) continue;

      let load = reviewerMap.get(reviewerId);
      if (!load) {
        load = {
          reviewerId,
          reviewerName: reviewerId, // TODO: 从用户表获取真实名称
          activeReviews: 0,
          completedReviews7d: 0,
          avgResponseHours: 0,
          loadScore: 0,
        };
        reviewerMap.set(reviewerId, load);
      }

      load.activeReviews++;
    }

    const reviewers = Array.from(reviewerMap.values());

    // 计算负荷评分
    for (const reviewer of reviewers) {
      // 活跃数越多，负荷越高（0-60分段）
      const activeScore = Math.min(reviewer.activeReviews * 10, 60);
      // 响应时间越慢，扣分越多（40分封顶）
      const responsePenalty = Math.min(
        reviewer.avgResponseHours > 0 ? Math.log2(reviewer.avgResponseHours + 1) * 5 : 0,
        40
      );
      reviewer.loadScore = Math.round(activeScore + responsePenalty);
    }

    // 分布计算
    const reviewDistribution = {
      low: reviewers.filter((r) => r.loadScore < 30).length,
      medium: reviewers.filter((r) => r.loadScore >= 30 && r.loadScore <= 60).length,
      high: reviewers.filter((r) => r.loadScore > 60).length,
    };

    const avgReviewResponseHours =
      reviewers.length > 0
        ? reviewers.reduce((sum, r) => sum + r.avgResponseHours, 0) / reviewers.length
        : 0;

    const pendingReviews = reviewers.reduce((sum, r) => sum + r.activeReviews, 0);

    return {
      reviewers: reviewers.sort((a, b) => b.loadScore - a.loadScore),
      avgReviewResponseHours: Math.round(avgReviewResponseHours * 100) / 100,
      pendingReviews,
      reviewDistribution,
    };
  }

  // ==========================================================================
  // 风险聚集区（Risk Concentration Zones）
  // ==========================================================================

  /**
   * 识别跨仓库的高风险路径聚集区
   *
   * 按文件路径前缀聚合分析报告中的 findings，
   * 找出风险密集的路径区域。
   *
   * @param orgId 组织 ID
   */
  async getRiskConcentrationZones(
    orgId: string
  ): Promise<RiskConcentrationZone[]> {
    this.logger.log(`计算风险聚集区: org=${orgId}`);

    // 获取最近 90 天的报告数据
    const timeRange: IntelligenceTimeRange = {
      from: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000),
      to: new Date(),
    };

    const reports = await this.fetchOrgAnalysisReports(orgId, timeRange);

    // 按路径前缀聚合（取前两级目录）
    const zoneMap = new Map<string, {
      riskScore: number;
      findingCount: number;
      incidentCount: number;
      affectedRepos: Set<string>;
    }>();

    for (const report of reports) {
      if (!report.findings || report.findings.length === 0) continue;

      for (const finding of report.findings) {
        // TODO: finding 对象的 filePath 字段确认
        const filePath = (finding as any).filePath as string | undefined;
        if (!filePath) continue;

        // 提取路径前缀（取前两级目录作为 zone）
        const pathPrefix = this.extractPathPrefix(filePath);

        let zone = zoneMap.get(pathPrefix);
        if (!zone) {
          zone = {
            riskScore: 0,
            findingCount: 0,
            incidentCount: 0,
            affectedRepos: new Set(),
          };
          zoneMap.set(pathPrefix, zone);
        }

        // 按严重度加权计分
        const severityScore = this.severityWeight(
          (finding as any).severity ?? "low"
        );
        zone.riskScore += severityScore;
        zone.findingCount++;
        zone.affectedRepos.add(report.repositoryId);

        // TODO: 从 finding 或 report 中判断是否为安全事故
        // 如果有 incident 标记，增加 incidentCount
        if ((finding as any).isIncident) {
          zone.incidentCount++;
        }
      }
    }

    // 归一化风险评分并排序
    const zones: RiskConcentrationZone[] = [];
    for (const [path, zoneData] of zoneMap) {
      const normalizedScore = Math.min(
        Math.round((zoneData.riskScore / Math.max(1, zoneData.findingCount)) * 10),
        MAX_RISK_SCORE
      );

      zones.push({
        path,
        riskScore: normalizedScore,
        findingCount: zoneData.findingCount,
        incidentCount: zoneData.incidentCount,
        affectedRepos: Array.from(zoneData.affectedRepos),
      });
    }

    zones.sort((a, b) => b.riskScore - a.riskScore);

    this.logger.log(`风险聚集区计算完成: ${zones.length} 个区域`);
    return zones;
  }

  // ==========================================================================
  // 工程健康评分（Engineering Health Score）
  // ==========================================================================

  /**
   * 计算整体工程健康评分 (0–100)
   *
   * 综合风险评分、Review 健康度、AI 采纳度、事故率四个维度。
   *
   * @param orgId 组织 ID
   */
  async getEngineeringHealthScore(
    orgId: string
  ): Promise<EngineeringHealthScore> {
    this.logger.log(`计算工程健康评分: org=${orgId}`);

    const timeRange: IntelligenceTimeRange = {
      from: new Date(Date.now() - DEFAULT_WINDOW_DAYS * 24 * 60 * 60 * 1000),
      to: new Date(),
    };

    // 从现有 store 方法获取基础数据
    const since = timeRange.from;

    let riskScore = 50; // 默认中等
    let incidentRate = 70; // 默认良好
    let reviewHealth = 60; // 默认中等
    let aiAdoption = 50; // 默认中等

    // 尝试获取风险摘要
    try {
      const riskSummary = await this.store.getRiskSummary(orgId, since);
      // 根据风险分布计算风险健康分
      const dist = (riskSummary as any).risk_distribution ?? {};
      const highCount = (dist.high ?? 0) + (dist.critical ?? 0);
      const totalCount = Object.values(dist).reduce(
        (sum: number, v: unknown) => sum + (v as number),
        0
      ) as number;

      if (totalCount > 0) {
        riskScore = Math.max(0, 100 - (highCount / totalCount) * MAX_HEALTH_SCORE);
      }
    } catch (err) {
      this.logger.debug(`风险摘要获取失败，使用默认风险分: ${err}`);
    }

    // 尝试获取 Review 压力数据
    try {
      const pressure = await this.getReviewPressure(orgId, timeRange);
      // 负荷越高，健康分越低
      const highLoadCount = pressure.reviewDistribution.high;
      const totalReviewers = pressure.reviewers.length;
      if (totalReviewers > 0) {
        reviewHealth = Math.max(
          0,
          100 - (highLoadCount / totalReviewers) * MAX_HEALTH_SCORE
        );
      }
    } catch (err) {
      this.logger.debug(`Review 压力获取失败，使用默认分: ${err}`);
    }

    // 尝试获取 AI 影响数据
    try {
      const aiImpact = await this.getAICodeImpact(orgId, timeRange);
      if (aiImpact.totalPRs > 0) {
        const aiRatio = aiImpact.aiGeneratedPRs / aiImpact.totalPRs;
        // AI 采纳率高且质量不低于人工时，评分高
        const qualityRatio =
          aiImpact.humanAvgFindingDensity > 0
            ? aiImpact.aiAvgFindingDensity / aiImpact.humanAvgFindingDensity
            : 1;
        const qualityBonus = Math.min(qualityRatio <= 1 ? 30 : 0, 30);
        aiAdoption = Math.min(
          Math.round(aiRatio * 70 + qualityBonus),
          MAX_HEALTH_SCORE
        );
      }
    } catch (err) {
      this.logger.debug(`AI 影响数据获取失败，使用默认分: ${err}`);
    }

    // 事故率：基于风险聚集区中标记的事故数
    try {
      const zones = await this.getRiskConcentrationZones(orgId);
      const totalIncidents = zones.reduce((sum, z) => sum + z.incidentCount, 0);
      // 每发生一次事故扣 5 分，最低 10 分
      incidentRate = Math.max(10, 80 - totalIncidents * 5);
    } catch (err) {
      this.logger.debug(`风险聚集区获取失败，使用默认事故分: ${err}`);
    }

    // 综合评分：四个维度加权平均
    const overall = Math.round(
      riskScore * 0.35 +
      reviewHealth * 0.25 +
      aiAdoption * 0.15 +
      incidentRate * 0.25
    );

    return {
      overall: Math.min(overall, MAX_HEALTH_SCORE),
      riskScore: Math.round(riskScore),
      reviewHealth: Math.round(reviewHealth),
      aiAdoption: Math.round(aiAdoption),
      incidentRate: Math.round(incidentRate),
    };
  }

  // ==========================================================================
  // 模块风险评分
  // ==========================================================================

  /**
   * 获取指定模块的详细风险评分
   *
   * @param orgId 组织 ID
   * @param moduleName 模块名称（路径前缀）
   */
  async getModuleRiskScore(
    orgId: string,
    moduleName: string
  ): Promise<RiskHeatmapItem | null> {
    const timeRange: IntelligenceTimeRange = {
      from: new Date(Date.now() - DEFAULT_WINDOW_DAYS * 24 * 60 * 60 * 1000),
      to: new Date(),
    };

    const heatmap = await this.getRiskHeatmap(orgId, timeRange);
    return heatmap.items.find(
      (item) => item.moduleName === moduleName
    ) ?? null;
  }

  // ==========================================================================
  // 综合摘要（Intelligence Summary）
  // ==========================================================================

  /**
   * 一次查询返回所有核心工程智能指标
   *
   * @param orgId 组织 ID
   * @param timeRange 时间范围
   */
  async getIntelligenceSummary(
    orgId: string,
    timeRange: IntelligenceTimeRange
  ): Promise<IntelligenceSummary> {
    this.logger.log(`生成工程智能综合摘要: org=${orgId}`);

    // 并行获取各项指标
    const [healthScore, heatmap, pressure, zones, aiImpact] =
      await Promise.all([
        this.getEngineeringHealthScore(orgId),
        this.getRiskHeatmap(orgId, timeRange),
        this.getReviewPressure(orgId, timeRange),
        this.getRiskConcentrationZones(orgId),
        this.getAICodeImpact(orgId, timeRange),
      ]);

    // 获取活跃仓库数量
    const { items: repos } = await this.store.listRepositoriesByOrganization(
      orgId,
      { limit: 200 }
    );
    const activeRepoCount = repos.filter((r) => r.isActive).length;

    return {
      orgId,
      generatedAt: new Date().toISOString(),
      healthScore,
      topRiskModules: heatmap.items.slice(0, 5),
      topRiskZones: zones.slice(0, 5),
      reviewPressure: {
        avgReviewResponseHours: pressure.avgReviewResponseHours,
        pendingReviews: pressure.pendingReviews,
        reviewDistribution: pressure.reviewDistribution,
      },
      aiImpactKeyFigures: {
        aiGeneratedPRs: aiImpact.aiGeneratedPRs,
        totalPRs: aiImpact.totalPRs,
        aiAvgFindingDensity: aiImpact.aiAvgFindingDensity,
        humanAvgFindingDensity: aiImpact.humanAvgFindingDensity,
      },
      activeRepoCount,
      totalReviews: pressure.pendingReviews + pressure.reviewers.reduce(
        (sum, r) => sum + r.completedReviews7d, 0
      ),
    };
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 获取组织下所有仓库在指定时间范围内的分析报告
   *
   * @param orgId 组织 ID
   * @param timeRange 时间范围
   */
  private async fetchOrgAnalysisReports(
    orgId: string,
    timeRange: IntelligenceTimeRange
  ): Promise<AnalysisReportRecord[]> {
    const reports: AnalysisReportRecord[] = [];

    // 获取所有活跃仓库
    const { items: repos } = await this.store.listRepositoriesByOrganization(
      orgId,
      { limit: 200 }
    );

    for (const repo of repos) {
      if (!repo.isActive) continue;

      let hasMore = true;
      let cursor: string | undefined;

      while (hasMore) {
        const result = await this.store.listAnalysisReports(orgId, {
          repositoryId: repo.id,
          from: timeRange.from,
          to: timeRange.to,
          cursor,
          limit: 200,
        });

        reports.push(...result.items);
        hasMore = result.has_more;
        cursor = result.next_cursor ?? undefined;
      }
    }

    return reports;
  }

  /**
   * 按模块路径聚合报告数据
   *
   * 提取报告中的 finding 文件路径前缀作为模块名称。
   */
  private aggregateByModule(
    reports: AnalysisReportRecord[]
  ): Map<string, {
    moduleName: string;
    repoId: string;
    riskScore: number;
    findingsCount: number;
    lastIncidentAt: string | null;
  }> {
    const moduleMap = new Map<
      string,
      {
        moduleName: string;
        repoId: string;
        riskScore: number;
        findingsCount: number;
        lastIncidentAt: string | null;
      }
    >();

    for (const report of reports) {
      const findings = report.findings ?? [];
      if (findings.length === 0) continue;

      // 按路径前缀聚合每个 finding
      for (const finding of findings) {
        const filePath = (finding as any).filePath as string | undefined;
        const pathPrefix = this.extractPathPrefix(filePath ?? "未知路径");

        let module = moduleMap.get(pathPrefix);
        if (!module) {
          module = {
            moduleName: pathPrefix,
            repoId: report.repositoryId,
            riskScore: 0,
            findingsCount: 0,
            lastIncidentAt: null,
          };
          moduleMap.set(pathPrefix, module);
        }

        // 加权计分
        const severityScore = this.severityWeight(
          (finding as any).severity ?? "low"
        );
        module.riskScore += severityScore;
        module.findingsCount++;

        // 更新最新事故时间
        if ((finding as any).isIncident) {
          const reportTime =
            (report as any).generatedAt?.toISOString?.() ??
            report.generatedAt?.toString?.() ??
            null;
          if (
            reportTime &&
            (!module.lastIncidentAt || reportTime > module.lastIncidentAt)
          ) {
            module.lastIncidentAt = reportTime;
          }
        }
      }
    }

    // 归一化风险评分
    for (const [, module] of moduleMap) {
      module.riskScore = Math.min(
        Math.round(module.riskScore * 10) / 10,
        MAX_RISK_SCORE
      );
    }

    return moduleMap;
  }

  /**
   * 构建仓库 ID → 仓库名称映射
   */
  private async buildRepoNameMap(
    orgId: string,
    repoIds: string[]
  ): Promise<Map<string, string>> {
    const nameMap = new Map<string, string>();
    const uniqueIds = new Set(repoIds);

    const { items: repos } = await this.store.listRepositoriesByOrganization(
      orgId,
      { limit: 200 }
    );

    for (const repo of repos) {
      if (uniqueIds.has(repo.id)) {
        nameMap.set(repo.id, repo.fullName);
      }
    }

    return nameMap;
  }

  /**
   * 判断分析报告是否为 AI 辅助生成
   *
   * TODO: 在 AnalysisReportRecord 中添加 isAIGenerated 字段
   * 目前通过 model_info 中的 provider/prompt 信息近似判断
   */
  private isAIAssisted(report: AnalysisReportRecord): boolean {
    const modelInfo = (report as any).modelInfo ?? (report as any).model_info ?? {};
    const promptVersions = (report as any).promptVersions ?? (report as any).prompt_versions ?? {};

    // 如果有 AI 模型信息，判定为 AI 辅助
    const hasModel = !!(
      modelInfo.model ||
      modelInfo.provider ||
      Object.keys(modelInfo).length > 0
    );

    // 如果有 AI prompt 版本信息，判定为 AI 辅助
    const hasPrompt = !!(
      promptVersions.analysis ||
      promptVersions.review ||
      Object.keys(promptVersions).length > 0
    );

    return hasModel || hasPrompt;
  }

  /**
   * 从报告中提取 reviewer ID
   *
   * TODO: 在 AnalysisReportRecord 中添加 reviewer_id 字段
   */
  private extractReviewerId(report: AnalysisReportRecord): string | null {
    // 尝试从报告关联信息中提取
    const meta = (report as any).metadata ?? {};
    if (meta.reviewerId) return meta.reviewerId as string;

    // 回退：通过 evidencePack 中 reviewer 信息提取
    const evidencePack = report.evidencePack as Record<string, unknown> | undefined;
    if (evidencePack?.reviewer_github_login) {
      return evidencePack.reviewer_github_login as string;
    }

    return null;
  }

  /**
   * 从文件路径提取路径前缀（前两级目录）
   *
   * @example "apps/api/src/auth/service.ts" → "apps/api"
   */
  private extractPathPrefix(filePath: string): string {
    const segments = filePath.replace(/\\/g, "/").split("/").filter(Boolean);

    // 跳过文件名，取前两级目录
    if (segments.length <= 1) return segments[0] ?? "src";

    // 取前两级作为模块路径
    return segments.slice(0, 2).join("/");
  }

  /**
   * 严重度权重映射
   */
  private severityWeight(severity: string): number {
    switch (severity) {
      case "critical":
        return 10;
      case "high":
        return 7;
      case "medium":
        return 4;
      case "low":
        return 1;
      default:
        return 1;
    }
  }

  /**
   * 风险趋势判定：比较当前期和前一期的风险评分
   */
  private determineTrend(
    currentScore: number,
    prevScore: number | undefined
  ): "up" | "down" | "stable" {
    if (prevScore === undefined || prevScore === 0) return "stable";
    const diff = currentScore - prevScore;
    if (diff > 5) return "up";
    if (diff < -5) return "down";
    return "stable";
  }

  /**
   * 获取前一对照期的时间范围
   */
  private previousPeriod(timeRange: IntelligenceTimeRange): IntelligenceTimeRange {
    const durationMs = timeRange.to.getTime() - timeRange.from.getTime();
    return {
      from: new Date(timeRange.from.getTime() - durationMs),
      to: new Date(timeRange.from),
    };
  }
}
