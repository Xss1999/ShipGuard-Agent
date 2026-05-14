import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { DependencyScanResultDto } from "@shipguard/shared";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  DependencyScanRunRecord,
} from "../persistence/shipguard-store.port";
import { DepScanner } from "./dep-scanner";

@Injectable()
export class DepUpgradeService {
  private readonly logger = new Logger(DepUpgradeService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly scanner: DepScanner
  ) {}

  /**
   * 执行依赖扫描
   */
  async scanRepository(
    orgId: string,
    repoId: string,
    scanType: string
  ): Promise<DependencyScanRunRecord> {
    this.logger.log(`开始扫描仓库 ${repoId} 的依赖 (scan_type=${scanType})...`);

    // 1. 获取 repo 的 package.json（通过 repo settings 获取）
    const repo = await this.store.getRepository(repoId);
    if (!repo) {
      throw new Error(`仓库 ${repoId} 不存在`);
    }

    const settings = repo.settings as Record<string, unknown> | undefined;
    const packageJson =
      (settings?.["package_json"] as Record<string, unknown>) ?? {};

    // 2. 调用 DepScanner.scanDependencies
    let deps: DependencyScanResultDto[] = [];
    if (Object.keys(packageJson).length > 0) {
      deps = await this.scanner.scanDependencies(packageJson);
    } else {
      this.logger.warn(
        `仓库 ${repoId} 没有 package_json 数据，将返回空列表`
      );
    }

    // 3. 过滤和排序（security_patch > major > minor > patch）
    const priorityOrder: Record<string, number> = {
      security_patch: 0,
      major_upgrade: 1,
      minor_upgrade: 2,
      patch_upgrade: 3,
    };

    const sorted = [...deps].sort((a, b) => {
      const pa = priorityOrder[a.upgrade_category] ?? 9;
      const pb = priorityOrder[b.upgrade_category] ?? 9;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name);
    });

    // 只保留 security_patch 的依赖（security_only 模式）
    const filtered =
      scanType === "security_only"
        ? sorted.filter((d) => d.upgrade_category === "security_patch")
        : sorted;

    // 4. 生成 riskReport
    const riskReport = this.generateRiskReport(filtered);

    // 5. 保存到 store
    const now = new Date();
    const input: Omit<DependencyScanRunRecord, "createdAt" | "updatedAt"> = {
      id: randomUUID(),
      organizationId: orgId,
      repositoryId: repoId,
      scanType,
      status: "completed",
      dependencies: filtered,
      securityAlerts: filtered
        .filter((d) => d.is_security)
        .map((d) => ({
          advisory_id: `ADV-${d.name.toUpperCase()}`,
          severity: d.breaking_change_risk,
          package: d.name,
          title: `安全漏洞：${d.name} (v${d.current_version})`,
          url: `https://github.com/advisories?query=${d.name}`,
        })),
      riskReport,
    };

    const saved = await this.store.createDependencyScanRun(input);
    this.logger.log(
      `依赖扫描完成，找到 ${filtered.length} 个依赖 (security: ${filtered.filter((d) => d.is_security).length}), snapshot ${saved.id}`
    );
    return saved;
  }

  /**
   * 生成升级策略
   */
  getUpgradeStrategy(
    dep: DependencyScanResultDto
  ): "auto_upgrade" | "auto_with_review" | "report_only" {
    switch (dep.upgrade_category) {
      case "security_patch":
        return "auto_upgrade";
      case "patch_upgrade":
        return "auto_upgrade";
      case "minor_upgrade":
        return "auto_with_review";
      case "major_upgrade":
        return "report_only";
      default:
        return "report_only";
    }
  }

  /**
   * 生成风险报告
   */
  private generateRiskReport(
    deps: DependencyScanResultDto[]
  ): Record<string, unknown> {
    const strategyCounts: Record<string, number> = {
      auto_upgrade: 0,
      auto_with_review: 0,
      report_only: 0,
    };
    let securityCount = 0;
    let highRiskCount = 0;

    const recommendations: Record<string, unknown>[] = [];

    for (const dep of deps) {
      const strategy = this.getUpgradeStrategy(dep);
      strategyCounts[strategy]++;

      if (dep.is_security) securityCount++;
      if (dep.breaking_change_risk === "high") highRiskCount++;

      recommendations.push({
        package: dep.name,
        current: dep.current_version,
        latest: dep.latest_version,
        category: dep.upgrade_category,
        strategy,
        risk: dep.breaking_change_risk,
        is_security: dep.is_security,
      });
    }

    return {
      generated_at: new Date().toISOString(),
      total_dependencies: deps.length,
      security_alerts: securityCount,
      high_risk_upgrades: highRiskCount,
      strategy_breakdown: strategyCounts,
      recommendations,
      summary:
        securityCount > 0
          ? `发现 ${securityCount} 个安全漏洞，建议立即升级`
          : highRiskCount > 0
            ? `存在 ${highRiskCount} 个高风险升级，建议人工审查`
            : "当前依赖均为低风险升级",
    };
  }
}
