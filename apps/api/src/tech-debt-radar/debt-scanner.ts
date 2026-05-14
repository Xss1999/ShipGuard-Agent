import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AnalysisFindingDto, DebtHotSpotDto } from "@shipguard/shared";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  DebtRadarSnapshotRecord,
} from "../persistence/shipguard-store.port";

/** 从文件路径提取模块名（取前两级目录，如 apps/api） */
function extractModule(filePath: string): string {
  const parts = filePath.replace(/\\/g, "/").split("/").filter(Boolean);
  // 跳过开头的 "." 或 ".."
  while (parts.length > 0 && (parts[0] === "." || parts[0] === "..")) {
    parts.shift();
  }
  if (parts.length <= 1) return parts[0] ?? "root";
  // 取前两级作为模块名
  return parts.slice(0, 2).join("/");
}

interface ModuleStats {
  files: Set<string>;
  findingCount: number;
  /** 按 category 统计 finding 数量 */
  categoryCounts: Record<string, number>;
  /** 是否包含测试文件 */
  hasTests: boolean;
}

@Injectable()
export class DebtScanner {
  private readonly logger = new Logger(DebtScanner.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  /**
   * 扫描仓库的所有分析报告，计算技术债热点
   */
  async scanRepository(
    orgId: string,
    repoId: string
  ): Promise<DebtRadarSnapshotRecord> {
    this.logger.log(`开始扫描仓库 ${repoId} 的技术债...`);

    // 收集该仓库的所有报告（分页获取）
    const allFindings: AnalysisFindingDto[] = [];
    let cursor: string | undefined;
    let hasMore = true;

    while (hasMore) {
      const result = await this.store.listAnalysisReports(orgId, {
        repositoryId: repoId,
        limit: 100,
        cursor,
      });
      for (const item of result.items) {
        if (Array.isArray(item.findings)) {
          allFindings.push(...item.findings);
        }
      }
      cursor = result.next_cursor ?? undefined;
      hasMore = result.has_more;
    }

    this.logger.log(`共收集到 ${allFindings.length} 条 finding`);

    // 按模块聚合
    const moduleStats = new Map<string, ModuleStats>();
    for (const finding of allFindings) {
      const paths = this.getFindingPaths(finding);
      for (const path of paths) {
        const module = extractModule(path);
        let stats = moduleStats.get(module);
        if (!stats) {
          stats = {
            files: new Set(),
            findingCount: 0,
            categoryCounts: {},
            hasTests: false,
          };
          moduleStats.set(module, stats);
        }
        stats.files.add(path);
        stats.findingCount++;
        // 统计 category
        const cat = finding.category ?? "unknown";
        stats.categoryCounts[cat] = (stats.categoryCounts[cat] ?? 0) + 1;
        // 判断是否包含测试文件
        if (
          path.toLowerCase().includes(".test.") ||
          path.toLowerCase().includes(".spec.") ||
          path.includes("/test/") ||
          path.includes("/tests/") ||
          path.includes("/__tests__/")
        ) {
          stats.hasTests = true;
        }
      }
    }

    this.logger.log(`识别到 ${moduleStats.size} 个模块`);

    // 计算各维度分数
    const hotspots = this.computeHotSpots(moduleStats);
    const metrics = this.computeMetrics(moduleStats, hotspots);

    // 保存 snapshot
    const snapshot: Omit<DebtRadarSnapshotRecord, "createdAt"> = {
      id: randomUUID(),
      organizationId: orgId,
      repositoryId: repoId,
      snapshotAt: new Date(),
      hotSpots: hotspots,
      metrics,
    };

    const saved = await this.store.saveDebtRadarSnapshot(snapshot);
    this.logger.log(
      `技术债扫描完成，发现 ${hotspots.length} 个热点，已保存 snapshot ${saved.id}`
    );
    return saved;
  }

  /**
   * 从 finding 中提取所有关联的文件路径
   */
  private getFindingPaths(finding: AnalysisFindingDto): string[] {
    const paths: string[] = [];
    // 优先使用 source_refs
    if (Array.isArray(finding.source_refs)) {
      for (const ref of finding.source_refs) {
        if (ref?.path && typeof ref.path === "string") {
          paths.push(ref.path);
        }
      }
    }
    // 如果 source_refs 为空，使用 file_path
    if (paths.length === 0 && finding.file_path) {
      paths.push(finding.file_path);
    }
    return paths;
  }

  /**
   * 计算技术债热点
   */
  private computeHotSpots(moduleStats: Map<string, ModuleStats>): DebtHotSpotDto[] {
    if (moduleStats.size === 0) return [];

    const entries = Array.from(moduleStats.entries());
    const maxFindings = Math.max(1, ...entries.map(([, s]) => s.findingCount));

    // 计算每个模块的高复杂度分数（top 20% 的模块得高分）
    const sortedByCount = entries
      .map(([mod, stats]) => ({ module: mod, count: stats.findingCount }))
      .sort((a, b) => b.count - a.count);
    const top20Threshold = Math.max(1, Math.ceil(sortedByCount.length * 0.2));
    const top20Modules = new Set(
      sortedByCount.slice(0, top20Threshold).map((e) => e.module)
    );

    const results: DebtHotSpotDto[] = [];

    for (const [module, stats] of entries) {
      // 1. 高复杂度：基于 finding 数量的归一化分数 + top 20% 加成
      const complexityRaw = Math.round((stats.findingCount / maxFindings) * 100);
      const highComplexity = top20Modules.has(module)
        ? Math.max(complexityRaw, 70)
        : complexityRaw;

      // 2. 高频事故：暂返回 0（需要 Sentry 数据）
      const highIncident = 0;

      // 3. 低测试覆盖：无测试文件则为高分
      const lowCoverage = stats.hasTests ? 0 : 80;

      // 4. Owner 缺失：暂返回 0（需要团队数据）
      const missingOwner = 0;

      // 5. 老旧依赖：暂用 placeholder 逻辑（如果模块有 dependency_risk 类 finding）
      const staleDependency =
        (stats.categoryCounts["dependency_risk"] ?? 0) > 0 ? 50 : 0;

      // 6. 反复出现的 review 问题：同一 category 出现 3+ 次
      let repeatReviewIssues = 0;
      for (const count of Object.values(stats.categoryCounts)) {
        if (count >= 3) {
          repeatReviewIssues = Math.max(repeatReviewIssues, Math.min(100, count * 20));
        }
      }

      // 加权总分
      const totalScore =
        highComplexity * 0.25 +
        highIncident * 0.2 +
        lowCoverage * 0.2 +
        missingOwner * 0.1 +
        staleDependency * 0.15 +
        repeatReviewIssues * 0.1;

      // 生成推荐建议
      const recommendation = this.generateRecommendation({
        high_complexity: highComplexity,
        high_incident: highIncident,
        low_coverage: lowCoverage,
        missing_owner: missingOwner,
        stale_dependency: staleDependency,
        repeat_review_issues: repeatReviewIssues,
      });

      results.push({
        module,
        files: Array.from(stats.files),
        score: Math.round(totalScore),
        dimensions: {
          high_complexity: highComplexity,
          high_incident: highIncident,
          low_coverage: lowCoverage,
          missing_owner: missingOwner,
          stale_dependency: staleDependency,
          repeat_review_issues: repeatReviewIssues,
        },
        recommendation,
      });
    }

    // 过滤总分 > 50，取前 10
    const filtered = results
      .filter((h) => h.score > 50)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);

    // 如果过滤后不够 10 个，补充排名靠前但不超过 50 的模块
    if (filtered.length < 10) {
      const remaining = results
        .filter((h) => h.score <= 50)
        .sort((a, b) => b.score - a.score);
      filtered.push(...remaining.slice(0, 10 - filtered.length));
    }

    return filtered;
  }

  private generateRecommendation(dims: DebtHotSpotDto["dimensions"]): string {
    const issues: string[] = [];
    if (dims.high_complexity >= 70) issues.push("高复杂度：建议重构拆分");
    if (dims.low_coverage >= 70) issues.push("缺少测试覆盖：建议补充单元测试");
    if (dims.stale_dependency >= 50) issues.push("存在依赖风险：建议升级老旧依赖");
    if (dims.repeat_review_issues >= 50) issues.push("反复出现同类问题：建议建立预防机制");
    if (dims.high_incident >= 50) issues.push("高频事故模块：建议进行根因分析");
    if (dims.missing_owner >= 50) issues.push("缺少负责人：建议分配模块 Owner");
    return issues.length > 0 ? issues.join("；") : "暂无重大技术债风险";
  }

  private computeMetrics(
    moduleStats: Map<string, ModuleStats>,
    hotspots: DebtHotSpotDto[]
  ): Record<string, unknown> {
    const totalModules = moduleStats.size;
    const totalFindings = Array.from(moduleStats.values()).reduce(
      (sum, s) => sum + s.findingCount,
      0
    );
    const highRiskCount = hotspots.filter((h) => h.score >= 70).length;
    const avgScore =
      hotspots.length > 0
        ? Math.round(
            hotspots.reduce((sum, h) => sum + h.score, 0) / hotspots.length
          )
        : 0;

    return {
      total_modules: totalModules,
      total_findings: totalFindings,
      high_risk_hotspots: highRiskCount,
      average_hotspot_score: avgScore,
      scanned_at: new Date().toISOString(),
    };
  }
}
