import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { ReleaseAnalysisService } from "./release-analysis.service";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";

describe("ReleaseAnalysisService", () => {
  let service: ReleaseAnalysisService;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReleaseAnalysisService,
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    service = module.get<ReleaseAnalysisService>(ReleaseAnalysisService);
  });

  /** 创建一个 PR 及其分析报告 */
  function seedPR(prId: string, title: string, riskLevel: string, recommendation: string, findings?: Array<{ severity: string; title: string; file_path?: string; source_refs?: unknown[] }>) {
    store.pullRequests.push({
      id: prId,
      organizationId: "org_1",
      repositoryId: "repo_1",
      provider: "github",
      providerPrId: parseInt(prId.split("_")[1] || "1", 10),
      number: 1,
      title,
      state: "open",
      baseBranch: "main",
      headBranch: `feature/${prId}`,
      headSha: `sha_${prId}`,
    });

    store.reports.push({
      id: `report_${prId}`,
      organizationId: "org_1",
      repositoryId: "repo_1",
      pullRequestId: prId,
      analysisJobId: `job_${prId}`,
      headSha: `sha_${prId}`,
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: `Summary for ${prId}`,
      riskLevel,
      recommendation,
      findings: findings ?? [],
      missingTests: [],
      evidencePack: { version: EVIDENCE_PACK_VERSION, files: { diff_chunks: [], changed_files: [] } },
      promptVersions: {},
      modelInfo: {},
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: new Date(),
    } as any);
  }

  // ========================================================================
  // createRelease
  // ========================================================================
  describe("createRelease", () => {
    it("creates a release record with all fields", async () => {
      const release = await service.createRelease("org_1", "repo_1", {
        versionTag: "v2.0.0",
        targetBranch: "release/v2",
        headSha: "commit123",
        releaseType: "major",
        includedPrIds: ["pr_1", "pr_2"],
        createdBy: "user_admin",
      });

      assert.equal(release.organizationId, "org_1");
      assert.equal(release.repositoryId, "repo_1");
      assert.equal(release.versionTag, "v2.0.0");
      assert.equal(release.targetBranch, "release/v2");
      assert.equal(release.headSha, "commit123");
      assert.equal(release.releaseType, "major");
      assert.deepStrictEqual(release.includedPrIds, ["pr_1", "pr_2"]);
      assert.equal(release.createdBy, "user_admin");
      assert.ok(release.id.startsWith("rel_"));
    });

    it("uses defaults for optional fields", async () => {
      const release = await service.createRelease("org_1", "repo_1", {
        versionTag: "v1.0.1",
      });

      assert.equal(release.versionTag, "v1.0.1");
      assert.equal(release.releaseType, "standard");
      assert.deepStrictEqual(release.includedPrIds, []);
      assert.equal(release.createdBy, null);
    });
  });

  // ========================================================================
  // analyzeRelease
  // ========================================================================
  describe("analyzeRelease", () => {
    it("throws when release is not found", async () => {
      await assert.rejects(
        () => service.analyzeRelease("nonexistent"),
        /Release not found/
      );
    });

    it("returns low risk and ready_to_release for release with no PRs", async () => {
      store.releases.push({
        id: "rel_001",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v1.0.0",
        targetBranch: "main",
        headSha: "abc",
        status: "pending",
        releaseType: "standard",
        includedPrIds: [],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report, rolloutPlan } = await service.analyzeRelease("rel_001");

      assert.equal(report.riskLevel, "low");
      assert.equal(report.releaseRecommendation, "ready_to_release");
      assert.equal(report.includedPrs.length, 0);
      // 验证 rollout plan 存在
      assert.ok(rolloutPlan.id.startsWith("rp_"));
      assert.equal(rolloutPlan.rolloutStrategy, "full");
    });

    it("detects critical PR and returns release_blocker", async () => {
      seedPR("pr_1", "Breaking schema change", "critical", "do_not_merge");

      store.releases.push({
        id: "rel_002",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v2.0.0",
        targetBranch: "main",
        headSha: "def",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_1"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report, rolloutPlan } = await service.analyzeRelease("rel_002");

      assert.equal(report.riskLevel, "critical");
      assert.equal(report.releaseRecommendation, "release_blocker");
      assert.equal(report.includedPrs.length, 1);
      assert.equal((report.includedPrs[0] as any).prId, "pr_1");
      // critical → canary strategy
      assert.equal(rolloutPlan.rolloutStrategy, "canary");
    });

    it("detects high risk PR and returns needs_fix_before_release", async () => {
      seedPR("pr_2", "Auth refactor", "high", "proceed_with_caution", [
        { severity: "high", title: "Unsafe input handling" },
      ]);

      store.releases.push({
        id: "rel_003",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v3.0.0",
        targetBranch: "main",
        headSha: "ghi",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_2"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report } = await service.analyzeRelease("rel_003");

      assert.equal(report.riskLevel, "high");
      assert.equal(report.releaseRecommendation, "needs_fix_before_release");
    });

    it("detects medium risk PR and returns release_with_caution", async () => {
      seedPR("pr_3", "Minor refactor", "medium", "safe_to_merge");

      store.releases.push({
        id: "rel_004",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v4.0.0",
        targetBranch: "main",
        headSha: "jkl",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_3"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report } = await service.analyzeRelease("rel_004");

      assert.equal(report.riskLevel, "medium");
      assert.equal(report.releaseRecommendation, "release_with_caution");
    });

    it("aggregates multiple PRs and returns highest risk", async () => {
      seedPR("pr_4", "Low risk change", "low", "safe_to_merge");
      seedPR("pr_5", "Critical change", "critical", "do_not_merge");
      seedPR("pr_6", "Medium change", "medium", "proceed_with_caution");

      store.releases.push({
        id: "rel_005",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v5.0.0",
        targetBranch: "main",
        headSha: "mno",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_4", "pr_5", "pr_6"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report } = await service.analyzeRelease("rel_005");

      assert.equal(report.riskLevel, "critical");
      assert.equal(report.releaseRecommendation, "release_blocker");
      assert.equal(report.includedPrs.length, 3);
    });

    it("skips PRs with no report gracefully", async () => {
      // PR exists but without a report
      store.pullRequests.push({
        id: "pr_7",
        organizationId: "org_1",
        repositoryId: "repo_1",
        provider: "github",
        providerPrId: 7,
        number: 7,
        title: "No report PR",
        state: "open",
        baseBranch: "main",
        headBranch: "feature/no-report",
        headSha: "sha_7",
      });

      seedPR("pr_8", "Good PR", "low", "safe_to_merge");

      store.releases.push({
        id: "rel_006",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v6.0.0",
        targetBranch: "main",
        headSha: "pqr",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_7", "pr_8"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report } = await service.analyzeRelease("rel_006");

      // 只有 pr_8 被成功分析
      assert.equal(report.includedPrs.length, 1);
      assert.equal((report.includedPrs[0] as any).prId, "pr_8");
      assert.equal(report.riskLevel, "low");
    });

    it("generates monitoring plan with rollback_rate metric for high risk", async () => {
      seedPR("pr_9", "High risk auth change", "high", "proceed_with_caution");

      store.releases.push({
        id: "rel_007",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v7.0.0",
        targetBranch: "main",
        headSha: "stu",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_9"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report } = await service.analyzeRelease("rel_007");

      const plan = report.monitoringPlan as Array<{ metric: string }>;
      const rollbackMetric = plan.find((m) => m.metric === "rollback_rate");
      assert.ok(rollbackMetric, "should include rollback_rate for high risk");

      // low risk release should NOT have rollback_rate
      seedPR("pr_10", "Low risk change", "low", "safe_to_merge");
      store.releases.push({
        id: "rel_008",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v8.0.0",
        targetBranch: "main",
        headSha: "vwx",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_10"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report: lowReport } = await service.analyzeRelease("rel_008");
      const lowPlan = lowReport.monitoringPlan as Array<{ metric: string }>;
      const lowRollback = lowPlan.find((m) => m.metric === "rollback_rate");
      assert.equal(lowRollback, undefined, "should not include rollback_rate for low risk");
    });

    it("uses canary strategy when more than 5 PRs", async () => {
      for (let i = 0; i < 6; i++) {
        seedPR(`pr_multi_${i}`, `PR ${i}`, "low", "safe_to_merge");
      }

      store.releases.push({
        id: "rel_009",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v9.0.0",
        targetBranch: "main",
        headSha: "yz",
        status: "pending",
        releaseType: "standard",
        includedPrIds: Array.from({ length: 6 }, (_, i) => `pr_multi_${i}`),
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { rolloutPlan } = await service.analyzeRelease("rel_009");

      assert.equal(rolloutPlan.rolloutStrategy, "canary");
    });

    it("uses blue_green strategy for high risk", async () => {
      seedPR("pr_bg", "High risk feature", "high", "proceed_with_caution");

      store.releases.push({
        id: "rel_010",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v10.0.0",
        targetBranch: "main",
        headSha: "bg",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_bg"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { rolloutPlan } = await service.analyzeRelease("rel_010");

      assert.equal(rolloutPlan.rolloutStrategy, "blue_green");
    });

    it("generates approval requirements with extra role for high risk", async () => {
      seedPR("pr_high", "Critical fix", "critical", "do_not_merge");

      store.releases.push({
        id: "rel_011",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v11.0.0",
        targetBranch: "main",
        headSha: "ar",
        status: "pending",
        releaseType: "hotfix",
        includedPrIds: ["pr_high"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { rolloutPlan } = await service.analyzeRelease("rel_011");

      const approvals = rolloutPlan.approvalRequirements as Array<{ role: string }>;
      const roles = approvals.map((a) => a.role);
      assert.ok(roles.includes("engineering_manager"), "high risk should require engineering_manager approval");

      // Low risk should NOT require manager
      seedPR("pr_low", "Low risk", "low", "safe_to_merge");
      store.releases.push({
        id: "rel_012",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v12.0.0",
        targetBranch: "main",
        headSha: "lr",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_low"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { rolloutPlan: lowPlan } = await service.analyzeRelease("rel_012");
      const lowApprovals = lowPlan.approvalRequirements as Array<{ role: string }>;
      assert.ok(!lowApprovals.some((a) => a.role === "engineering_manager"));
    });

    it("generates uncertainty notes for risky releases", async () => {
      seedPR("pr_risky", "High risk change", "high", "proceed_with_caution", [
        { severity: "high", title: "Dangerous config change", file_path: "config/prod.yaml" },
      ]);

      store.releases.push({
        id: "rel_013",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v13.0.0",
        targetBranch: "main",
        headSha: "un",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_risky"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { rolloutPlan } = await service.analyzeRelease("rel_013");

      const notes = rolloutPlan.uncertaintyNotes as Array<{ note: string; confidence: string }>;
      assert.ok(notes.some((n) => n.note.includes("高风险 PR")));
    });

    it("computes estimated duration based on strategy and PR count", async () => {
      seedPR("pr_a", "PR A", "low", "safe_to_merge");
      seedPR("pr_b", "PR B", "low", "safe_to_merge");
      seedPR("pr_c", "PR C", "low", "safe_to_merge");

      store.releases.push({
        id: "rel_014",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v14.0.0",
        targetBranch: "main",
        headSha: "dur",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_a", "pr_b", "pr_c"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { rolloutPlan } = await service.analyzeRelease("rel_014");

      // 3 PRs with "full" strategy → 30 + 3*5 = 45
      assert.equal(rolloutPlan.estimatedDurationMinutes, 45);
    });

    it("generates risk justification string", async () => {
      seedPR("pr_just", "Some change", "medium", "proceed_with_caution");

      store.releases.push({
        id: "rel_015",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v15.0.0",
        targetBranch: "main",
        headSha: "just",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_just"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report } = await service.analyzeRelease("rel_015");

      assert.equal(typeof report.riskJustification, "string");
      assert.ok((report.riskJustification as string).includes("medium"));
      assert.ok((report.riskJustification as string).includes("1 个 PR"));
    });

    it("includes feature flag recommendations for high risk releases", async () => {
      seedPR("pr_ff", "Feature flag target", "high", "proceed_with_caution");

      store.releases.push({
        id: "rel_016",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v16.0.0",
        targetBranch: "main",
        headSha: "ff",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_ff"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { report } = await service.analyzeRelease("rel_016");

      const ffRecs = report.featureFlagRecommendations as Array<{ recommendation: string }>;
      assert.ok(ffRecs.length > 0);
      assert.ok(ffRecs[0].recommendation.includes("feature flag"));
    });

    it("includes extra rollback step when migration risks exist", async () => {
      // 创建一个带有 migration 风险证据包的 PR
      store.pullRequests.push({
        id: "pr_mig",
        organizationId: "org_1",
        repositoryId: "repo_1",
        provider: "github",
        providerPrId: 99,
        number: 99,
        title: "Migration PR",
        state: "open",
        baseBranch: "main",
        headBranch: "feature/migration",
        headSha: "sha_mig",
      });

      store.reports.push({
        id: "report_pr_mig",
        organizationId: "org_1",
        repositoryId: "repo_1",
        pullRequestId: "pr_mig",
        analysisJobId: "job_pr_mig",
        headSha: "sha_mig",
        evidencePackVersion: EVIDENCE_PACK_VERSION,
        summary: "Migration test",
        riskLevel: "high",
        recommendation: "proceed_with_caution",
        findings: [
          {
            severity: "high",
            title: "Database migration detected",
            file_path: "prisma/migrations/20240101000000_init/migration.sql",
          },
        ],
        missingTests: [],
        evidencePack: {
          version: EVIDENCE_PACK_VERSION,
          files: {
            diff_chunks: [
              {
                file_path: "prisma/migrations/20240101000000_init/migration.sql",
                patch: "CREATE TABLE users (id INT)",
              },
            ],
            changed_files: [
              {
                path: "prisma/migrations/20240101000000_init/migration.sql",
                status: "added",
              },
            ],
          },
        },
        promptVersions: {},
        modelInfo: {},
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date(),
      } as any);

      store.releases.push({
        id: "rel_mig",
        organizationId: "org_1",
        repositoryId: "repo_1",
        versionTag: "v_mig",
        targetBranch: "main",
        headSha: "migsha",
        status: "pending",
        releaseType: "standard",
        includedPrIds: ["pr_mig"],
        releaseRecommendation: null,
        riskSummary: null,
        createdBy: null,
        releasedAt: null,
        rolledBackAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const { rolloutPlan, report } = await service.analyzeRelease("rel_mig");

      // 验证 migration risks 被记录
      const migRisks = report.migrationRisks as Array<{ file_path: string }>;
      assert.ok(migRisks.length > 0, "should detect migration risks");

      // 验证回滚步骤包含了 migration 回滚
      const rollbackSteps = rolloutPlan.rollbackSteps as Array<{ description: string }>;
      assert.ok(
        rollbackSteps.some((s) => s.description.includes("数据库回滚")),
        "should include database rollback step when migration risks exist"
      );
    });
  });
});
