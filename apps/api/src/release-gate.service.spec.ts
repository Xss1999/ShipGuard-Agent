import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { ReleaseGateService } from "./release-gate.service";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";

describe("ReleaseGateService", () => {
  let service: ReleaseGateService;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReleaseGateService,
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    service = module.get<ReleaseGateService>(ReleaseGateService);
  });

  /** 创建一个基础 release 并返回 */
  function seedRelease(overrides?: Partial<Record<string, unknown>>) {
    const release = {
      id: "rel_001",
      organizationId: "org_1",
      repositoryId: "repo_1",
      versionTag: "v1.0.0",
      targetBranch: "main",
      headSha: "abc123",
      status: "pending",
      releaseType: "standard",
      includedPrIds: [],
      releaseRecommendation: null,
      riskSummary: null,
      createdBy: "user_1",
      releasedAt: null,
      rolledBackAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    };
    store.releases.push(release as any);
    return release;
  }

  // ========================================================================
  // checkGateStatus
  // ========================================================================
  describe("checkGateStatus", () => {
    it("throws when release does not exist", async () => {
      await assert.rejects(
        () => service.checkGateStatus("nonexistent"),
        /Release not found/
      );
    });

    it("fails closed with no_report when approval is missing", async () => {
      seedRelease();
      const result = await service.checkGateStatus("rel_001");

      assert.equal(result.release_id, "rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.recommendation, "no_report");
      assert.equal(result.blockers.length, 0);
      assert.equal(result.required_approvals.length, 1);
      assert.equal(result.required_approvals[0].satisfied, false);
      assert.ok(result.checked_at);
    });

    it("returns allowed=false for release_blocker recommendation", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_001",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "high",
        releaseRecommendation: "release_blocker",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "blocker found",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.recommendation, "release_blocker");
    });

    it("returns allowed=false for needs_fix_before_release recommendation", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_002",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "high",
        releaseRecommendation: "needs_fix_before_release",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "needs fix",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.recommendation, "needs_fix_before_release");
    });

    it("fails closed for release_with_caution when approval is missing", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_003",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "medium",
        releaseRecommendation: "release_with_caution",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "caution",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.recommendation, "release_with_caution");
      assert.equal(result.required_approvals[0].satisfied, false);
    });

    it("fails closed for ready_to_release when approval is missing", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_004",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "all good",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.recommendation, "ready_to_release");
      assert.equal(result.required_approvals[0].satisfied, false);
    });

    it("extracts critical blockers from includedPrs and blocks release", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_005",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [
          { prId: "pr_1", prTitle: "SQL injection fix", riskLevel: "critical", recommendation: "do_not_merge" },
          { prId: "pr_2", prTitle: "Minor refactor", riskLevel: "low", recommendation: "safe_to_merge" },
        ],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "test",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.recommendation, "needs_fix_before_release");
      assert.equal(result.blockers.length, 1);
      assert.equal(result.blockers[0].id, "pr_1");
      assert.equal(result.blockers[0].severity, "critical");
      assert.equal(result.blockers[0].category, "release_pr");
    });

    it("extracts high blockers from includedPrs", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_006",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "medium",
        releaseRecommendation: "release_with_caution",
        includedPrs: [
          { prId: "pr_3", prTitle: "Auth refactor", riskLevel: "high" },
        ],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "test",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.blockers.length, 1);
      assert.equal(result.blockers[0].severity, "high");
    });

    it("extracts critical blockers from migrationRisks", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_007",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [],
        migrationRisks: [
          { risk_level: "critical", file_path: "db/migrations/drop_users.sql", risk_type: "schema_change" },
          { risk_level: "low", file_path: "db/migrations/add_index.sql", risk_type: "optimization" },
        ],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "test",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      const migrationBlocker = result.blockers.find((b) => b.severity === "critical");
      assert.ok(migrationBlocker);
      assert.equal(migrationBlocker.title, "db/migrations/drop_users.sql");
    });

    it("falls back to defaults when PR fields are missing", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_008",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [{ riskLevel: "critical" }],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "test",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      const blocker = result.blockers.find((b) => b.severity === "critical");
      assert.ok(blocker);
      assert.match(blocker.id, /unknown-/);
      assert.equal(blocker.title, "Unknown PR");
      assert.equal(blocker.category, "release_pr");
    });

    it("handles null includedPrs and migrationRisks gracefully", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_009",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: null,
        migrationRisks: null,
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "test",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.blockers.length, 0);
      assert.equal(result.required_approvals[0].satisfied, false);
    });

    it("returns allowed=false when required approvals are not satisfied", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_010",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "test",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.checkGateStatus("rel_001");
      // No rollout plan → defaults to owner approval requirement, which is unsatisfied
      assert.equal(result.allowed, false);
      assert.equal(result.required_approvals.length, 1);
      assert.equal(result.required_approvals[0].role, "owner");
      assert.equal(result.required_approvals[0].satisfied, false);
    });

    it("uses rolloutPlan approval requirements when available", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_011",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "test",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      store.rolloutPlans.push({
        id: "rp_001",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        rolloutStrategy: "full",
        rolloutSteps: [],
        rollbackSteps: [],
        approvalRequirements: [
          { role: "tech_lead", description: "技术审批" },
        ],
        rollbackTriggers: [],
        estimatedDurationMinutes: 30,
        uncertaintyNotes: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.allowed, false);
      assert.equal(result.required_approvals.length, 1);
      assert.equal(result.required_approvals[0].role, "tech_lead");
    });

    it("falls back to default owner approval when rolloutPlan has empty approvals", async () => {
      seedRelease();
      store.releaseReports.push({
        id: "rr_012",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "test",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      store.rolloutPlans.push({
        id: "rp_002",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        rolloutStrategy: "full",
        rolloutSteps: [],
        rollbackSteps: [],
        approvalRequirements: [],
        rollbackTriggers: [],
        estimatedDurationMinutes: 30,
        uncertaintyNotes: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.checkGateStatus("rel_001");
      assert.equal(result.required_approvals.length, 1);
      assert.equal(result.required_approvals[0].role, "owner");
    });
  });

  // ========================================================================
  // appendGateCheckAuditLog
  // ========================================================================
  describe("appendGateCheckAuditLog", () => {
    it("writes an audit log entry for the gate check", async () => {
      seedRelease();
      const release = store.releases[0];
      const gateStatus = {
        release_id: "rel_001",
        allowed: false,
        recommendation: "release_blocker",
        blockers: [
          { id: "pr_1", severity: "critical", title: "Bad PR", category: "release_pr" },
        ],
        required_approvals: [],
        checked_at: new Date().toISOString(),
      };

      await service.appendGateCheckAuditLog(release as any, gateStatus as any);

      assert.equal(store.auditLogs.length, 1);
      const log = store.auditLogs[0];
      assert.equal(log.organizationId, "org_1");
      assert.equal(log.actorType, "system");
      assert.equal(log.action, "release_gate_checked");
      assert.equal(log.resourceType, "release");
      assert.equal(log.resourceId, "rel_001");
      assert.equal((log.metadata as Record<string, unknown>).allowed, false);
      assert.equal((log.metadata as Record<string, unknown>).blocker_count, 1);
      assert.equal((log.metadata as Record<string, unknown>).recommendation, "release_blocker");
    });
  });
});
