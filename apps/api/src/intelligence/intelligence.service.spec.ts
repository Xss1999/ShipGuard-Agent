import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { IntelligenceService } from "./intelligence.service";
import { InMemoryShipGuardStore } from "../testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "../persistence/shipguard-store.port";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";
import type { AnalysisReportRecord } from "../persistence/shipguard-store.port";

describe("IntelligenceService", () => {
  let service: IntelligenceService;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();

    // listAnalysisReports 在内存存储中始终返回空数组，
    // 需要覆盖它来正确查询 reports 数组
    (store as any).listAnalysisReports = async (
      orgId: string,
      options: { repositoryId?: string; from?: Date; to?: Date; cursor?: string; limit?: number }
    ): Promise<{ items: AnalysisReportRecord[]; next_cursor: string | null; has_more: boolean }> => {
      let filtered = store.reports.filter((r) => r.organizationId === orgId);
      if (options.repositoryId) {
        filtered = filtered.filter((r) => r.repositoryId === options.repositoryId);
      }
      if (options.from) {
        filtered = filtered.filter((r) => r.generatedAt >= options.from!);
      }
      if (options.to) {
        filtered = filtered.filter((r) => r.generatedAt <= options.to!);
      }
      const limit = options.limit ?? 200;
      filtered.sort((a, b) => b.generatedAt.getTime() - a.generatedAt.getTime());
      const hasMore = filtered.length > limit;
      return {
        items: hasMore ? filtered.slice(0, limit) : filtered,
        next_cursor: hasMore ? filtered[limit - 1].id : null,
        has_more: hasMore,
      };
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IntelligenceService,
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    service = module.get<IntelligenceService>(IntelligenceService);
  });

  /** 创建一个分析报告 */
  function seedReport(repoId: string, riskLevel: "low" | "medium" | "high" | "critical", findings: Array<{ severity: string; filePath?: string; isIncident?: boolean; title?: string }>) {
    const id = `report_${store.reports.length + 1}`;
    store.reports.push({
      id,
      organizationId: "org_1",
      repositoryId: repoId,
      pullRequestId: `pr_${store.reports.length + 1}`,
      analysisJobId: `job_${store.reports.length + 1}`,
      headSha: `sha_${store.reports.length + 1}`,
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: `Report ${id}`,
      riskLevel,
      recommendation: "safe_to_merge",
      findings: findings.map((f) => ({
        severity: f.severity,
        file_path: f.filePath,
        isIncident: f.isIncident,
        title: f.title ?? f.filePath ?? "Untitled",
      })) as any,
      missingTests: [],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: {},
      modelInfo: { provider: "test", model: "test-model" },
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: new Date(Date.now() - 1000),
    });
  }

  /** 创建仓库 */
  function seedRepo(id: string, name: string, isActive: boolean = true) {
    store.repositories.push({
      id,
      organizationId: "org_1",
      provider: "github",
      providerRepoId: parseInt(id.split("_")[1] || "1", 10),
      owner: "org",
      name,
      fullName: `org/${name}`,
      defaultBranch: "main",
      isActive,
    });
  }

  /** 创建组织成员 */
  function seedMember(userId: string, userName: string) {
    store.users.push({
      id: userId,
      email: `${userName}@org.com`,
      name: userName,
      avatarUrl: null,
      provider: "github",
      providerUserId: `gh_${userId}`,
    });
  }

  // ========================================================================
  // getRiskHeatmap
  // ========================================================================
  describe("getRiskHeatmap", () => {
    const timeRange = {
      from: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      to: new Date(),
    };

    it("returns empty items when no reports exist", async () => {
      seedRepo("repo_1", "service-a");
      const result = await service.getRiskHeatmap("org_1", timeRange);

      assert.equal(result.items.length, 0);
      assert.equal(result.orgId, "org_1");
      assert.ok(result.generatedAt);
    });

    it("aggregates findings by module path", async () => {
      seedRepo("repo_auth", "auth-service");
      seedReport("repo_auth", "medium", [
        { severity: "high", filePath: "apps/api/src/auth/login.ts" },
        { severity: "medium", filePath: "apps/api/src/auth/register.ts" },
        { severity: "low", filePath: "apps/api/src/utils/helper.ts" },
      ]);

      const result = await service.getRiskHeatmap("org_1", timeRange);

      assert.ok(result.items.length >= 1);

      const authModule = result.items.find((m) => m.moduleName === "apps/api");
      assert.ok(authModule, "should aggregate findings under apps/api module");
      assert.ok(authModule.riskScore > 0);
      assert.equal(authModule.findingsCount, 3);
      assert.equal(authModule.repoId, "repo_auth");
    });

    it("sorts modules by risk score descending", async () => {
      seedRepo("repo_1", "service-a");
      seedRepo("repo_2", "service-b");

      seedReport("repo_1", "high", [
        { severity: "critical", filePath: "packages/payment/checkout.ts" },
        { severity: "critical", filePath: "packages/payment/billing.ts" },
      ]);

      seedReport("repo_2", "low", [
        { severity: "low", filePath: "src/docs/readme.md" },
      ]);

      const result = await service.getRiskHeatmap("org_1", timeRange);

      for (let i = 0; i < result.items.length - 1; i++) {
        assert.ok(
          result.items[i].riskScore >= result.items[i + 1].riskScore,
          `item[${i}] riskScore (${result.items[i].riskScore}) should be >= item[${i + 1}] riskScore (${result.items[i + 1].riskScore})`
        );
      }
    });

    it("handles empty findings gracefully", async () => {
      seedRepo("repo_empty", "empty-service");
      // 添加一个 findings 为空的报告
      store.reports.push({
        id: "report_empty",
        organizationId: "org_1",
        repositoryId: "repo_empty",
        pullRequestId: "pr_empty",
        analysisJobId: "job_empty",
        headSha: "sha_empty",
        evidencePackVersion: EVIDENCE_PACK_VERSION,
        summary: "Empty findings",
        riskLevel: "low",
        recommendation: "safe_to_merge",
        findings: [],
        missingTests: [],
        evidencePack: { version: EVIDENCE_PACK_VERSION },
        promptVersions: {},
        modelInfo: {},
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date(Date.now() - 1000),
      });

      const result = await service.getRiskHeatmap("org_1", timeRange);
      assert.equal(result.items.length, 0);
    });

    it("filters out inactive repos", async () => {
      seedRepo("repo_active", "active-service", true);
      seedRepo("repo_inactive", "inactive-service", false);

      seedReport("repo_inactive", "high", [
        { severity: "critical", filePath: "src/bad.ts" },
      ]);

      const result = await service.getRiskHeatmap("org_1", timeRange);
      assert.equal(result.items.length, 0);
    });
  });

  // ========================================================================
  // getAICodeImpact
  // ========================================================================
  describe("getAICodeImpact", () => {
    const timeRange = {
      from: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      to: new Date(),
    };

    it("returns zero metrics when no reports exist", async () => {
      const result = await service.getAICodeImpact("org_1", timeRange);

      assert.equal(result.totalPRs, 0);
      assert.equal(result.aiGeneratedPRs, 0);
      assert.equal(result.humanPRs, 0);
    });

    it("classifies reports with modelInfo as AI-assisted", async () => {
      seedRepo("repo_1", "service-a");

      // AI-assisted report (有 modelInfo)
      store.reports.push({
        id: "report_ai",
        organizationId: "org_1",
        repositoryId: "repo_1",
        pullRequestId: "pr_ai",
        analysisJobId: "job_ai",
        headSha: "sha_ai",
        evidencePackVersion: EVIDENCE_PACK_VERSION,
        summary: "AI assistant PR",
        riskLevel: "low",
        recommendation: "safe_to_merge",
        findings: [
          { severity: "low", title: "Minor style", file_path: "src/app.ts" },
        ] as any,
        missingTests: [],
        evidencePack: { version: EVIDENCE_PACK_VERSION },
        promptVersions: { analysis: "v1" },
        modelInfo: { provider: "openai", model: "gpt-4" },
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date(Date.now() - 1000),
      });

      // Human-only report (无 modelInfo)
      store.reports.push({
        id: "report_human",
        organizationId: "org_1",
        repositoryId: "repo_1",
        pullRequestId: "pr_human",
        analysisJobId: "job_human",
        headSha: "sha_human",
        evidencePackVersion: EVIDENCE_PACK_VERSION,
        summary: "Human PR",
        riskLevel: "medium",
        recommendation: "merge_with_caution",
        findings: [
          { severity: "high", title: "Unsafe input", file_path: "src/auth.ts" },
          { severity: "medium", title: "Missing test", file_path: "src/auth.ts" },
        ] as any,
        missingTests: [],
        evidencePack: { version: EVIDENCE_PACK_VERSION },
        promptVersions: {},
        modelInfo: {},
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date(Date.now() - 1000),
      });

      const result = await service.getAICodeImpact("org_1", timeRange);

      assert.equal(result.totalPRs, 2);
      assert.equal(result.aiGeneratedPRs, 1);
      assert.equal(result.humanPRs, 1);
      // AI: 1 finding / 1 = 1.0
      assert.equal(result.aiAvgFindingDensity, 1);
      // Human: 2 findings / 1 = 2.0
      assert.equal(result.humanAvgFindingDensity, 2);
      // No PR merge timestamps are available in this fixture.
      assert.equal(result.aiAvgMergeTimeHours, 0);
      assert.equal(result.humanAvgMergeTimeHours, 0);
    });
  });

  // ========================================================================
  // getReviewPressure
  // ========================================================================
  describe("getReviewPressure", () => {
    const timeRange = {
      from: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      to: new Date(),
    };

    it("returns empty review data when no reports", async () => {
      const result = await service.getReviewPressure("org_1", timeRange);

      assert.equal(result.reviewers.length, 0);
      assert.equal(result.avgReviewResponseHours, 0);
      assert.equal(result.pendingReviews, 0);
      assert.equal(result.reviewDistribution.low, 0);
    });

    it("aggregates reviewer load from report metadata", async () => {
      seedRepo("repo_1", "service-a");

      store.reports.push({
        id: "report_rev1",
        organizationId: "org_1",
        repositoryId: "repo_1",
        pullRequestId: "pr_rev1",
        analysisJobId: "job_rev1",
        headSha: "sha_rev1",
        evidencePackVersion: EVIDENCE_PACK_VERSION,
        summary: "PR for review",
        riskLevel: "low",
        recommendation: "safe_to_merge",
        findings: [],
        missingTests: [],
        evidencePack: {
          version: EVIDENCE_PACK_VERSION,
          reviewer_github_login: "reviewer_alice",
        },
        promptVersions: {},
        modelInfo: {},
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date(Date.now() - 1000),
      } as any);

      const result = await service.getReviewPressure("org_1", timeRange);

      assert.ok(result.reviewers.length >= 1);
      const alice = result.reviewers.find((r) => r.reviewerId === "reviewer_alice");
      assert.ok(alice, "should find reviewer_alice");
      assert.equal(alice.activeReviews, 1);
      // activeReviews=1 → loadScore = min(1*10, 60) + min(log2(0+1)*5, 40) = 10 + 0 = 10
      assert.equal(alice.loadScore, 10);
    });

    it("computes review distribution by load score thresholds", async () => {
      seedRepo("repo_1", "service-a");

      // 创建 4 个 reviewer，每个 1 个活跃 review → loadScore = 10 (low)
      for (let i = 0; i < 4; i++) {
        store.reports.push({
          id: `report_load_${i}`,
          organizationId: "org_1",
          repositoryId: "repo_1",
          pullRequestId: `pr_load_${i}`,
          analysisJobId: `job_load_${i}`,
          headSha: `sha_load_${i}`,
          evidencePackVersion: EVIDENCE_PACK_VERSION,
          summary: `PR ${i}`,
          riskLevel: "low",
          recommendation: "safe_to_merge",
          findings: [],
          missingTests: [],
          evidencePack: { version: EVIDENCE_PACK_VERSION, reviewer_github_login: `reviewer_${i}` },
          promptVersions: {},
          modelInfo: {},
          rawOutputs: {},
          validationErrors: [],
          uncertaintyNotes: [],
          generatedAt: new Date(Date.now() - 1000),
        } as any);
      }

      const result = await service.getReviewPressure("org_1", timeRange);

      assert.equal(result.reviewers.length, 4);
      // All have loadScore = 10, which is "low" (< 30)
      assert.equal(result.reviewDistribution.low, 4);
      assert.equal(result.reviewDistribution.medium, 0);
      assert.equal(result.reviewDistribution.high, 0);
      assert.equal(result.pendingReviews, 4);
    });
  });

  // ========================================================================
  // getRiskConcentrationZones
  // ========================================================================
  describe("getRiskConcentrationZones", () => {
    it("returns empty when no findings", async () => {
      const result = await service.getRiskConcentrationZones("org_1");
      assert.equal(result.length, 0);
    });

    it("identifies risk concentration by path prefix", async () => {
      seedRepo("repo_1", "service-a");
      seedReport("repo_1", "high", [
        { severity: "critical", filePath: "apps/api/src/auth/login.ts" },
        { severity: "high", filePath: "apps/api/src/auth/register.ts" },
        { severity: "high", filePath: "apps/api/src/auth/session.ts" },
        { severity: "low", filePath: "apps/web/src/App.tsx" },
      ]);

      const result = await service.getRiskConcentrationZones("org_1");

      // 应该有 apps/api 和 apps/web 两个 zone
      assert.ok(result.length >= 1);
      // 按 riskScore 降序
      assert.ok(result[0].riskScore >= result[result.length - 1].riskScore);

      const apiZone = result.find((z) => z.path === "apps/api");
      assert.ok(apiZone, "should identify apps/api as a concentration zone");
      assert.equal(apiZone.findingCount, 3);
      assert.equal(apiZone.affectedRepos.length, 1);
    });

    it("normalizes risk scores to max 100", async () => {
      seedRepo("repo_1", "service-a");
      seedReport("repo_1", "critical", [
        { severity: "critical", filePath: "critical/file.ts" },
        { severity: "critical", filePath: "critical/file2.ts" },
      ]);

      const result = await service.getRiskConcentrationZones("org_1");
      for (const zone of result) {
        assert.ok(zone.riskScore <= 100, `riskScore ${zone.riskScore} should be <= 100`);
        assert.ok(zone.riskScore >= 0, `riskScore ${zone.riskScore} should be >= 0`);
      }
    });

    it("counts incidents when isIncident flag is set", async () => {
      seedRepo("repo_1", "service-a");
      seedReport("repo_1", "high", [
        { severity: "high", filePath: "critical/login.ts", isIncident: true, title: "Security breach" },
        { severity: "high", filePath: "critical/logout.ts", isIncident: true, title: "Auth bypass" },
      ]);

      const result = await service.getRiskConcentrationZones("org_1");
      const zone = result.find((z) => z.path === "critical");
      assert.ok(zone);
      assert.equal(zone.incidentCount, 2);
    });
  });

  // ========================================================================
  // getEngineeringHealthScore
  // ========================================================================
  describe("getEngineeringHealthScore", () => {
    it("returns a health score with all four dimensions", async () => {
      const result = await service.getEngineeringHealthScore("org_1");

      assert.ok(result.overall >= 0 && result.overall <= 100);
      assert.ok(result.riskScore >= 0 && result.riskScore <= 100);
      assert.ok(result.reviewHealth >= 0 && result.reviewHealth <= 100);
      assert.ok(result.aiAdoption >= 0 && result.aiAdoption <= 100);
      assert.ok(result.incidentRate >= 0 && result.incidentRate <= 100);
    });

    it("reduces riskScore when critical/high findings exist", async () => {
      seedRepo("repo_risk", "risk-service");

      // 创建 2 个 critical 和 3 个 low 报告
      for (let i = 0; i < 2; i++) {
        store.reports.push({
          id: `report_critical_${i}`,
          organizationId: "org_1",
          repositoryId: "repo_risk",
          pullRequestId: `pr_crit_${i}`,
          analysisJobId: `job_crit_${i}`,
          headSha: `sha_crit_${i}`,
          evidencePackVersion: EVIDENCE_PACK_VERSION,
          summary: "Critical issue",
          riskLevel: "critical",
          recommendation: "blocker",
          findings: [{ severity: "critical", title: "RCE", file_path: "src/vuln.ts" }],
          missingTests: [],
          evidencePack: { version: EVIDENCE_PACK_VERSION },
          promptVersions: {},
          modelInfo: {},
          rawOutputs: {},
          validationErrors: [],
          uncertaintyNotes: [],
          generatedAt: new Date(Date.now() - 1000),
        } as any);
      }

      for (let i = 0; i < 3; i++) {
        store.reports.push({
          id: `report_low_${i}`,
          organizationId: "org_1",
          repositoryId: "repo_risk",
          pullRequestId: `pr_low_${i}`,
          analysisJobId: `job_low_${i}`,
          headSha: `sha_low_${i}`,
          evidencePackVersion: EVIDENCE_PACK_VERSION,
          summary: "Low risk",
          riskLevel: "low",
          recommendation: "safe_to_merge",
          findings: [],
          missingTests: [],
          evidencePack: { version: EVIDENCE_PACK_VERSION },
          promptVersions: {},
          modelInfo: {},
          rawOutputs: {},
          validationErrors: [],
          uncertaintyNotes: [],
          generatedAt: new Date(Date.now() - 1000),
        } as any);
      }

      const result = await service.getEngineeringHealthScore("org_1");
      // 2 high out of 5 → 60% → riskScore = max(0, 100 - 60) = 40
      assert.ok(result.riskScore < 70, `riskScore ${result.riskScore} should be reduced by high-risk reports`);
    });

    it("handles graceful degradation when sub-metrics fail", async () => {
      // 移除 listAnalysisReports 覆盖，使其返回空
      (store as any).listAnalysisReports = async () => ({
        items: [],
        next_cursor: null,
        has_more: false,
      });

      const result = await service.getEngineeringHealthScore("org_1");

      // 仍然返回有效分数
      assert.ok(result.overall >= 0 && result.overall <= 100);
    });
  });

  // ========================================================================
  // getModuleRiskScore
  // ========================================================================
  describe("getModuleRiskScore", () => {
    it("returns null when module not found", async () => {
      const result = await service.getModuleRiskScore("org_1", "nonexistent/module");
      assert.equal(result, null);
    });

    it("returns module risk data when found", async () => {
      seedRepo("repo_1", "service-a");
      seedReport("repo_1", "medium", [
        { severity: "high", filePath: "apps/api/src/payments/process.ts" },
        { severity: "medium", filePath: "apps/api/src/payments/refund.ts" },
      ]);

      const result = await service.getModuleRiskScore("org_1", "apps/api");
      assert.notEqual(result, null);
      assert.equal(result!.moduleName, "apps/api");
      assert.equal(result!.repoName, "org/service-a");
      assert.ok(result!.riskScore > 0);
    });
  });

  // ========================================================================
  // getIntelligenceSummary
  // ========================================================================
  describe("getIntelligenceSummary", () => {
    const timeRange = {
      from: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      to: new Date(),
    };

    it("returns a complete summary with all sections", async () => {
      seedRepo("repo_1", "service-a", true);
      seedRepo("repo_2", "service-b", true);
      seedRepo("repo_3", "inactive", false);

      seedReport("repo_1", "high", [
        { severity: "critical", filePath: "apps/payments/checkout.ts", isIncident: true, title: "Payment bug" },
        { severity: "high", filePath: "apps/payments/billing.ts" },
      ]);

      const result = await service.getIntelligenceSummary("org_1", timeRange);

      assert.equal(result.orgId, "org_1");
      assert.ok(result.generatedAt);
      // 健康评分子对象
      assert.ok(result.healthScore.overall >= 0 && result.healthScore.overall <= 100);
      // 活跃仓库数（只有 active 的）
      assert.equal(result.activeRepoCount, 2);
      // Review 压力数据
      assert.ok(typeof result.reviewPressure.pendingReviews === "number");
      assert.ok(typeof result.reviewPressure.avgReviewResponseHours === "number");
      // AI 影响关键数字
      assert.ok(typeof result.aiImpactKeyFigures.totalPRs === "number");
    });
  });
});
