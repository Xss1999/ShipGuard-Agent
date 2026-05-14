import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
  CreateReleaseInput,
  CreateReleaseReportInput,
  CreateRolloutPlanInput,
  ReleaseRecord,
  ReleaseReportRecord,
  RolloutPlanRecord
} from "./persistence/shipguard-store.port";
import { analyzeMigrationRisks, MigrationRisk } from "./migration-analyzer";
import { FeatureFlagService } from "./feature-flags/feature-flag.service";

type RiskLevel = "low" | "medium" | "high" | "critical";
type ReleaseRecommendation =
  | "ready_to_release"
  | "release_with_caution"
  | "needs_fix_before_release"
  | "release_blocker";

interface PrRiskSummary {
  prId: string;
  prTitle: string;
  riskLevel: string;
  recommendation: string;
  findingCount: number;
  highRiskCount: number;
}

@Injectable()
export class ReleaseAnalysisService {
  private readonly logger = new Logger(ReleaseAnalysisService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Optional() private readonly featureFlagService?: FeatureFlagService
  ) {}

  /**
   * 创建 Release 记录
   */
  async createRelease(
    orgId: string,
    repoId: string,
    input: {
      versionTag: string;
      targetBranch?: string;
      headSha?: string;
      releaseType?: string;
      includedPrIds?: string[];
      createdBy?: string;
    }
  ): Promise<ReleaseRecord> {
    return this.store.createRelease({
      id: `rel_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      organizationId: orgId,
      repositoryId: repoId,
      versionTag: input.versionTag,
      targetBranch: input.targetBranch,
      headSha: input.headSha,
      releaseType: input.releaseType,
      includedPrIds: input.includedPrIds,
      createdBy: input.createdBy
    });
  }

  /**
   * 执行 Release 风险分析
   * 核心逻辑：汇总所有 PR 风险 → 检查 migration → 生成建议
   */
  async analyzeRelease(releaseId: string): Promise<{
    report: ReleaseReportRecord;
    rolloutPlan: RolloutPlanRecord;
  }> {
    const release = await this.store.getRelease(releaseId);
    if (!release) {
      throw new Error("Release not found");
    }

    // 1. 获取包含的 PR 的分析报告
    const prIds = (release.includedPrIds as string[]) ?? [];
    const prRisks: PrRiskSummary[] = [];
    /** 收集所有 PR findings 的 source_refs 路径，用于提取 feature flag keys */
    const allSourceRefPaths: string[] = [];

    for (const prId of prIds) {
      const report = await this.store.getLatestAnalysisReportByPullRequest(prId);
      const pr = await this.store.getPullRequest(prId);
      if (report && pr) {
        const findings = report.findings ?? [];
        const highRiskFindings = findings.filter(
          (f: any) => f.severity === "high" || f.severity === "critical"
        );
        prRisks.push({
          prId,
          prTitle: pr.title,
          riskLevel: report.riskLevel,
          recommendation: report.recommendation,
          findingCount: findings.length,
          highRiskCount: highRiskFindings.length
        });

        // 收集 source_refs 路径用于 flag key 提取
        for (const f of findings) {
          if (f.source_refs && Array.isArray(f.source_refs)) {
            for (const ref of f.source_refs) {
              if (ref?.path && typeof ref.path === "string") {
                allSourceRefPaths.push(ref.path);
              }
            }
          }
          if (f.file_path && typeof f.file_path === "string") {
            allSourceRefPaths.push(f.file_path);
          }
        }
      }
    }

    // 2. 汇总风险等级（取最高）
    const prRiskLevel = this.aggregateRiskLevel(prRisks);
    const recommendation = this.deriveRecommendation(prRiskLevel, prRisks);

    // 3. 扫描 PR 的 evidence pack 中的 migration 文件
    const migrationRisks = await this.scanMigrationRisks(prIds);
    const hasMigrationRisk = migrationRisks.some(
      (m) => m.risk_level === "critical" || m.risk_level === "high"
    );

    // 4. 综合风险等级（PR 风险 + migration 风险）
    const overallRisk: RiskLevel = hasMigrationRisk && (prRiskLevel === "low" || prRiskLevel === "medium")
      ? "high"
      : prRiskLevel;

    // 5. 生成 feature flag 建议
    let featureFlagRecs = this.generateFeatureFlagRecommendations(prRisks, overallRisk);

    // 5b. 从 PR findings 的 source_refs 中提取 feature flag keys 并调用 FeatureFlagService
    if (this.featureFlagService && prIds.length > 0) {
      try {
        const flagKeys = this.extractFlagKeysFromPaths(allSourceRefPaths);
        if (flagKeys.length > 0) {
          const flagRecs = await this.featureFlagService.analyzeFlagImpact(
            release.organizationId,
            flagKeys
          );
          // 合并 flag 建议：优先使用 flag 服务生成的建议
          if (flagRecs.length > 0) {
            featureFlagRecs = [...featureFlagRecs, ...flagRecs];
          }
        }
      } catch (err: any) {
        this.logger.warn(`Feature Flag 分析失败（优雅降级）: ${err?.message ?? err}`);
      }
    }

    // 6. 生成监控计划
    const monitoringPlan = this.generateMonitoringPlan(prRisks, overallRisk);

    // 7. 生成 rollout plan
    const rolloutStrategy = this.determineRolloutStrategy(overallRisk, prRisks);
    const rolloutSteps = this.generateRolloutSteps(rolloutStrategy);
    const rollbackSteps = this.generateRollbackSteps(rolloutStrategy, migrationRisks);
    const rollbackTriggers = this.generateRollbackTriggers(overallRisk);

    // 8. 保存报告
    const reportId = `rr_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const report = await this.store.saveReleaseReport({
      id: reportId,
      organizationId: release.organizationId,
      repositoryId: release.repositoryId,
      releaseId: release.id,
      riskLevel: overallRisk,
      releaseRecommendation: recommendation,
      includedPrs: prRisks,
      migrationRisks,
      featureFlagRecommendations: featureFlagRecs,
      monitoringPlan,
      riskJustification: this.buildRiskJustification(overallRisk, prRisks, migrationRisks),
      sourceRefs: prRisks.map((p) => ({ prId: p.prId, prTitle: p.prTitle }))
    });

    // 8. 保存 rollout plan
    const planId = `rp_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const rolloutPlan = await this.store.saveRolloutPlan({
      id: planId,
      organizationId: release.organizationId,
      repositoryId: release.repositoryId,
      releaseId: release.id,
      rolloutStrategy,
      rolloutSteps,
      rollbackSteps,
      approvalRequirements: this.generateApprovalRequirements(overallRisk),
      rollbackTriggers,
      estimatedDurationMinutes: this.estimateDuration(rolloutStrategy, prRisks.length),
      uncertaintyNotes: this.generateUncertaintyNotes(prRisks, migrationRisks)
    });

    // 9. 更新 release 的 recommendation
    await this.store.updateReleaseStatus(release.id, release.status);

    this.logger.log(`Release ${releaseId} analysis complete: risk=${overallRisk}, recommendation=${recommendation}`);

    return { report, rolloutPlan };
  }

  private aggregateRiskLevel(prRisks: PrRiskSummary[]): RiskLevel {
    const priority: Record<string, number> = {
      critical: 4,
      high: 3,
      medium: 2,
      low: 1,
      info: 0
    };
    let maxRisk: RiskLevel = "low";
    for (const pr of prRisks) {
      if ((priority[pr.riskLevel] ?? 0) > (priority[maxRisk] ?? 0)) {
        maxRisk = pr.riskLevel as RiskLevel;
      }
    }
    return maxRisk;
  }

  private deriveRecommendation(risk: RiskLevel, prRisks: PrRiskSummary[]): ReleaseRecommendation {
    const hasBlocker = prRisks.some(
      (p) => p.recommendation === "do_not_merge" || p.riskLevel === "critical"
    );
    if (hasBlocker) return "release_blocker";

    const hasHighRisk = prRisks.some(
      (p) => p.riskLevel === "high" || p.recommendation === "proceed_with_caution"
    );
    if (hasHighRisk || risk === "high") return "needs_fix_before_release";

    const hasMedium = prRisks.some((p) => p.riskLevel === "medium");
    if (hasMedium || risk === "medium") return "release_with_caution";

    return "ready_to_release";
  }

  private detectMigrationRisksFromPRs(prIds: string[]): unknown[] {
    // 同步版本：返回基本结构，真正的 migration 分析在 analyzeRelease 中异步完成
    // 这里返回空数组，因为实际分析需要异步获取 PR 的 evidence pack
    return [];
  }

  /**
   * 异步扫描 PR 的 evidence pack 中的 migration 文件
   */
  private async scanMigrationRisks(prIds: string[]): Promise<MigrationRisk[]> {
    const allRisks: MigrationRisk[] = [];

    for (const prId of prIds) {
      const report = await this.store.getLatestAnalysisReportByPullRequest(prId);
      if (!report) continue;

      const ep = report.evidencePack as Record<string, unknown>;
      if (!ep) continue;

      const files = ep.files as Record<string, unknown> | undefined;
      if (!files) continue;

      const diffChunks = (files.diff_chunks as Array<{ file_path?: string; patch?: string }>) ?? [];
      const changedFiles = (files.changed_files as Array<{ path?: string; status?: string }>) ?? [];

      const risks = analyzeMigrationRisks(diffChunks, changedFiles);
      for (const risk of risks) {
        allRisks.push({
          ...risk,
          file_path: `[PR ${prId}] ${risk.file_path}`
        });
      }
    }

    return allRisks;
  }

  private generateFeatureFlagRecommendations(prRisks: PrRiskSummary[], risk: RiskLevel): unknown[] {
    if (risk === "high" || risk === "critical") {
      return prRisks.map((p) => ({
        prId: p.prId,
        prTitle: p.prTitle,
        recommendation: "建议使用 feature flag 控制发布",
        reason: "高风险变更应通过 feature flag 逐步启用"
      }));
    }
    return [];
  }

  private generateMonitoringPlan(prRisks: PrRiskSummary[], risk: RiskLevel): unknown[] {
    const plan: unknown[] = [
      { metric: "error_rate", description: "监控错误率变化", threshold: " baseline + 50%" },
      { metric: "latency_p99", description: "监控 P99 延迟", threshold: "baseline + 30%" },
      { metric: "deployment_success", description: "监控部署成功率", threshold: "> 99%" }
    ];
    if (risk === "high" || risk === "critical") {
      plan.push({ metric: "rollback_rate", description: "监控回滚率", threshold: "< 5%" });
    }
    return plan;
  }

  private determineRolloutStrategy(risk: RiskLevel, prRisks: PrRiskSummary[]): string {
    if (risk === "critical") return "canary";
    if (risk === "high") return "blue_green";
    if (prRisks.length > 5) return "canary";
    return "full";
  }

  private generateRolloutSteps(strategy: string): unknown[] {
    const baseSteps = [
      { step: 1, description: "创建 release tag", approval_required: false },
      { step: 2, description: "构建和测试", approval_required: false },
      { step: 3, description: "部署到 staging 环境", approval_required: true }
    ];

    if (strategy === "canary") {
      baseSteps.push(
        { step: 4, description: "灰度发布（10% 流量）", approval_required: true },
        { step: 5, description: "观察 15 分钟", approval_required: false },
        { step: 6, description: "灰度发布（50% 流量）", approval_required: true },
        { step: 7, description: "观察 15 分钟", approval_required: false },
        { step: 8, description: "全量发布", approval_required: true }
      );
    } else if (strategy === "blue_green") {
      baseSteps.push(
        { step: 4, description: "部署到 green 环境", approval_required: true },
        { step: 5, description: "验证 green 环境", approval_required: false },
        { step: 6, description: "切换流量到 green", approval_required: true }
      );
    } else {
      baseSteps.push(
        { step: 4, description: "全量部署到生产环境", approval_required: true }
      );
    }

    return baseSteps;
  }

  private generateRollbackSteps(strategy: string, migrationRisks: MigrationRisk[]): unknown[] {
    const steps = [
      { step: 1, description: "回滚代码到上一版本", automated: true },
      { step: 2, description: "验证服务健康", automated: true }
    ];
    if (migrationRisks.length > 0) {
      steps.push({ step: 3, description: "执行数据库回滚（如有 migration）", automated: false });
    }
    steps.push({ step: 4, description: "通知相关团队", automated: true });
    return steps;
  }

  private generateRollbackTriggers(risk: RiskLevel): unknown[] {
    const triggers = [
      { metric: "error_rate", operator: ">", threshold: "baseline + 100%", window: "5m" },
      { metric: "deployment_health", operator: "==", threshold: "failed", window: "1m" }
    ];
    if (risk === "high" || risk === "critical") {
      triggers.push({ metric: "latency_p99", operator: ">", threshold: "baseline + 50%", window: "5m" });
    }
    return triggers;
  }

  private generateApprovalRequirements(risk: RiskLevel): unknown[] {
    const reqs = [{ role: "tech_lead", description: "技术审批" }];
    if (risk === "high" || risk === "critical") {
      reqs.push({ role: "engineering_manager", description: "管理层审批" });
    }
    return reqs;
  }

  private estimateDuration(strategy: string, prCount: number): number {
    let base = 30; // 分钟
    if (strategy === "canary") base = 90;
    else if (strategy === "blue_green") base = 60;
    return base + prCount * 5;
  }

  private generateUncertaintyNotes(prRisks: PrRiskSummary[], migrationRisks: MigrationRisk[]): unknown[] {
    const notes: unknown[] = [];
    if (migrationRisks.length > 0) {
      notes.push({ note: "检测到可能的数据库变更，回滚方案需要人工验证", confidence: "medium" });
    }
    if (prRisks.some((p) => p.riskLevel === "high" || p.riskLevel === "critical")) {
      notes.push({ note: "包含高风险 PR，建议额外人工审查", confidence: "high" });
    }
    return notes;
  }

  private buildRiskJustification(
    risk: RiskLevel,
    prRisks: PrRiskSummary[],
    migrationRisks: MigrationRisk[]
  ): string {
    const parts: string[] = [];
    parts.push(`整体风险等级: ${risk}`);
    parts.push(`包含 ${prRisks.length} 个 PR`);
    const highRisk = prRisks.filter((p) => p.riskLevel === "high" || p.riskLevel === "critical");
    if (highRisk.length > 0) {
      parts.push(`其中 ${highRisk.length} 个高风险 PR`);
    }
    if (migrationRisks.length > 0) {
      parts.push(`检测到 ${migrationRisks.length} 个 migration 文件`);
      const critMigrations = migrationRisks.filter((m) => m.risk_level === "critical" || m.risk_level === "high");
      if (critMigrations.length > 0) {
        parts.push(`其中 ${critMigrations.length} 个高风险 migration`);
      }
    }
    return parts.join("。");
  }

  /**
   * 从 source_refs 路径和 file_path 中提取可能的 feature flag key
   * 匹配常见的 flag 文件路径模式（如 flag 目录、launchdarkly 引用等）
   */
  private extractFlagKeysFromPaths(paths: string[]): string[] {
    const flagKeyPatterns = [
      // 匹配 flag 目录中的文件名（如 flags/my-feature.ts）
      /\b(?:flags?|feature[-_]?flags?|toggles?)\/([a-zA-Z0-9_/-]+?)\.(?:ts|js|json|yaml|yml)$/i,
      // 匹配 LaunchDarkly flag key 引用（如 ldClient.variation('my-flag', ...）)
      /(?:variation|variationDetail)\s*\(\s*['"]([a-zA-Z0-9_-]+)['"]/i,
    ];

    const extractedKeys = new Set<string>();

    for (const path of paths) {
      for (const pattern of flagKeyPatterns) {
        const match = path.match(pattern);
        if (match?.[1]) {
          // 清理提取的 key（移除文件扩展名、特殊字符）
          const key = match[1].replace(/\.[a-z]+$/i, "").trim();
          if (key.length > 0 && key.length < 200) {
            extractedKeys.add(key);
          }
        }
      }
    }

    return Array.from(extractedKeys);
  }
}
