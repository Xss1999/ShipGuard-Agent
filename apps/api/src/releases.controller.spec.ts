import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException } from "@nestjs/common";
import { Request } from "express";
import { ReleasesController } from "./releases.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { ReleaseAnalysisService } from "./release-analysis.service";
import { ReleaseGateService } from "./release-gate.service";
import { RollbackPlanService } from "./rollback-plan.service";
import { MonitoringPlanService } from "./monitoring-plan.service";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("ReleasesController", () => {
  let controller: ReleasesController;
  let store: InMemoryShipGuardStore;

  const mockRelease = {
    id: "rel_1",
    organizationId: "org_acme",
    repositoryId: "repo_1001",
    versionTag: "v1.0.0",
    targetBranch: "main",
    headSha: "sha_rel",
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
  };

  const mockReleaseReport = {
    id: "relrep_1",
    organizationId: "org_acme",
    repositoryId: "repo_1001",
    releaseId: "rel_1",
    riskLevel: "medium",
    releaseRecommendation: "safe_to_proceed",
    includedPrs: [],
    migrationRisks: [],
    featureFlagRecommendations: [],
    monitoringPlan: [],
    riskJustification: "Low risk",
    sourceRefs: [],
    generatedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockRolloutPlan = {
    id: "plan_1",
    organizationId: "org_acme",
    repositoryId: "repo_1001",
    releaseId: "rel_1",
    rolloutStrategy: "canary",
    rolloutSteps: [{ step: "deploy to 10%" }],
    rollbackSteps: [{ step: "rollback via kubectl" }],
    approvalRequirements: [],
    rollbackTriggers: [],
    estimatedDurationMinutes: 30,
    uncertaintyNotes: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockRollbackPlan = {
    id: "rbplan_1",
    releaseId: "rel_1",
    organizationId: "org_acme",
    codeRollback: { strategy: "git_revert" },
    configRollback: { strategy: "config_revert" },
    featureFlagRollback: { strategy: "ff_toggle_off" },
    databaseRollback: { strategy: "migrate_down" },
    dataRepair: { strategy: "repair_script" },
    verificationSteps: ["check health", "check metrics"],
    owners: ["alice"],
    estimatedMinutes: 15,
    risks: ["data loss"],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockAnalysisService = {
    createRelease: (_orgId: string, _repoId: string, _input: any) =>
      Promise.resolve(mockRelease),
    analyzeRelease: (_releaseId: string) =>
      Promise.resolve({ report: mockReleaseReport, rolloutPlan: mockRolloutPlan }),
  };

  const mockGateService = {
    checkGateStatus: (_releaseId: string) =>
      Promise.resolve({ passed: true, checks: [] }),
    appendGateCheckAuditLog: () => Promise.resolve(),
  };

  const mockRollbackPlanService = {
    getRollbackPlan: (_releaseId: string) => Promise.resolve(mockRollbackPlan),
  };

  const mockMonitoringPlanService = {};

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReleasesController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
        { provide: ReleaseAnalysisService, useValue: mockAnalysisService },
        { provide: ReleaseGateService, useValue: mockGateService },
        { provide: RollbackPlanService, useValue: mockRollbackPlanService },
        { provide: MonitoringPlanService, useValue: mockMonitoringPlanService },
      ],
    }).compile();
    controller = module.get<ReleasesController>(ReleasesController);
  });

  function seedReleaseInStore() {
    store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      githubInstallationId: "inst_42",
      provider: "github",
      providerRepoId: 1001,
      owner: "acme",
      name: "billing-service",
      fullName: "acme/billing-service",
      defaultBranch: "main",
      isActive: true,
    });
    store.releases.push(mockRelease);
  }

  // ─── create ─────────────────────────────────────────────────────────
  describe("create (POST /api/v1/orgs/:orgId/releases)", () => {
    it("创建新 release", async () => {
      seedReleaseInStore();
      const result = await controller.create(
        "org_acme",
        { repository_id: "repo_1001", version_tag: "v2.0.0" },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.version_tag, "v1.0.0");
      assert.equal(body.data.status, "pending");
    });

    it("缺少 repository_id 抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.create("org_acme", { version_tag: "v1" } as any, mockRequest()),
        NotFoundException
      );
    });

    it("缺少 version_tag 抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.create("org_acme", { repository_id: "repo_1" } as any, mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── listByOrg ──────────────────────────────────────────────────────
  describe("listByOrg (GET /api/v1/orgs/:orgId/releases)", () => {
    it("返回组织 release 列表", async () => {
      seedReleaseInStore();
      const result = await controller.listByOrg("org_acme", {}, mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(body.data.items.length, 1);
      assert.equal(body.data.items[0].version_tag, "v1.0.0");
    });

    it("可以按 status 过滤", async () => {
      seedReleaseInStore();
      const result = await controller.listByOrg("org_acme", { status: "approved" }, mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      // 当前 status 是 pending，过滤后应为空
      assert.equal(body.data.items.length, 0);
    });
  });

  // ─── get ────────────────────────────────────────────────────────────
  describe("get (GET /api/v1/releases/:releaseId)", () => {
    it("返回单个 release 详情", async () => {
      seedReleaseInStore();
      const result = await controller.get("rel_1", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, "rel_1");
      assert.equal(body.data.version_tag, "v1.0.0");
    });

    it("release 不存在抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.get("rel_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── analyze ────────────────────────────────────────────────────────
  describe("analyze (POST /api/v1/releases/:releaseId/analyze)", () => {
    it("返回分析报告和 rollout 计划", async () => {
      const result = await controller.analyze("rel_1", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.ok(body.data.report);
      assert.ok(body.data.rollout_plan);
      const report = body.data.report as Record<string, unknown>;
      assert.equal(report.risk_level, "medium");
      assert.equal(report.release_recommendation, "safe_to_proceed");
    });
  });

  // ─── getReport ──────────────────────────────────────────────────────
  describe("getReport (GET /api/v1/releases/:releaseId/report)", () => {
    it("返回已生成的 release report", async () => {
      seedReleaseInStore();
      store.releaseReports.push(mockReleaseReport);
      const result = await controller.getReport("rel_1", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.release_id, "rel_1");
      assert.equal(body.data.risk_level, "medium");
    });

    it("report 不存在抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.getReport("rel_none", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── getRolloutPlan ─────────────────────────────────────────────────
  describe("getRolloutPlan (GET /api/v1/releases/:releaseId/rollout-plan)", () => {
    it("返回 rollout plan", async () => {
      seedReleaseInStore();
      store.rolloutPlans.push(mockRolloutPlan);
      const result = await controller.getRolloutPlan("rel_1", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.rollout_strategy, "canary");
    });

    it("plan 不存在抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.getRolloutPlan("rel_none", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── getRollbackPlanEndpoint ────────────────────────────────────────
  describe("getRollbackPlanEndpoint (GET /api/v1/releases/:releaseId/rollback-plan)", () => {
    it("返回 rollback plan", async () => {
      const result = await controller.getRollbackPlanEndpoint("rel_1", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.release_id, "rel_1");
      assert.ok(body.data.code_rollback);
      assert.ok(Array.isArray(body.data.verification_steps));
    });

    it("plan 不存在时 mock service 返回 mockPlan，所以不会抛错", async () => {
      // mock 总是返回数据，所以这里验证调用成功
      const result = await controller.getRollbackPlanEndpoint("rel_any", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.ok(body.data.id);
    });
  });

  // ─── getGateStatus ──────────────────────────────────────────────────
  describe("getGateStatus (GET /api/v1/releases/:releaseId/release-gate-status)", () => {
    it("返回 release gate 状态", async () => {
      seedReleaseInStore();
      const result = await controller.getGateStatus("rel_1", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.passed, true);
      assert.ok(Array.isArray(body.data.checks));
    });

    it("release 不存在抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.getGateStatus("rel_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("create requires report:write", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ReleasesController.prototype.create
      );
      assert.equal(permissions, "report:write");
    });

    it("listByOrg requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ReleasesController.prototype.listByOrg
      );
      assert.equal(permissions, "report:read");
    });

    it("get requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ReleasesController.prototype.get
      );
      assert.equal(permissions, "report:read");
    });

    it("analyze requires report:write", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ReleasesController.prototype.analyze
      );
      assert.equal(permissions, "report:write");
    });

    it("getGateStatus requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ReleasesController.prototype.getGateStatus
      );
      assert.equal(permissions, "report:read");
    });
  });
});
