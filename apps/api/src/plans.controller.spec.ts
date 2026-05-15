import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException, BadRequestException } from "@nestjs/common";
import { Request } from "express";
import { PlansController } from "./plans.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { PLAN_ANALYSIS_QUEUE, PlanAnalysisQueue } from "./queues/plan-analysis-queue.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

/** InMemory PlanAnalysisQueue */
class MockPlanAnalysisQueue implements PlanAnalysisQueue {
  readonly enqueued: any[] = [];
  async enqueue(payload: any): Promise<void> {
    this.enqueued.push(payload);
  }
}

describe("PlansController", () => {
  let controller: PlansController;
  let store: InMemoryShipGuardStore;
  let queue: MockPlanAnalysisQueue;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    queue = new MockPlanAnalysisQueue();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PlansController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
        { provide: PLAN_ANALYSIS_QUEUE, useValue: queue },
      ],
    }).compile();
    controller = module.get<PlansController>(PlansController);
  });

  function seedOrgAndPlan() {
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
    // 通过 store 内部方法插入 plan
    store["plans"].push({
      id: "plan_001",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      sourceType: "github_issue",
      sourceId: "issue_42",
      sourceUrl: "https://github.com/acme/billing-service/issues/42",
      status: "ready",
      requirementSummary: "Add billing cycle support",
      clarifyingQuestions: [],
      affectedModules: [],
      riskPaths: [],
      relevantHistory: [],
      recommendedSteps: [],
      testPlan: [],
      ownerSuggestions: [],
      agentSuitability: null,
      uncertaintyNotes: [],
      sourceRefs: [],
      planVersion: 1,
      error: null,
      createdAt: new Date("2026-05-01T00:00:00Z"),
      updatedAt: new Date("2026-05-01T00:00:00Z"),
    });
  }

  // ─── listPlans ───────────────────────────────────────────────────────
  describe("listPlans (GET /api/v1/orgs/:orgId/plans)", () => {
    it("returns plans for an organization", async () => {
      seedOrgAndPlan();
      const result = (await controller.listPlans("org_acme", undefined, undefined, undefined, undefined, mockRequest())) as {
        data: { items: any[]; has_more: boolean; next_cursor: string | null };
      };
      assert.equal(result.data.items.length, 1);
      assert.equal(result.data.items[0].id, "plan_001");
      assert.equal(result.data.items[0].status, "ready");
      assert.equal(result.data.items[0].requirement_summary, "Add billing cycle support");
      assert.equal(result.data.has_more, false);
    });

    it("filters by status", async () => {
      seedOrgAndPlan();
      store["plans"].push({
        id: "plan_002",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        sourceType: "github_issue",
        sourceId: "issue_99",
        sourceUrl: null,
        status: "draft",
        requirementSummary: "Draft plan",
        clarifyingQuestions: [],
        affectedModules: [],
        riskPaths: [],
        relevantHistory: [],
        recommendedSteps: [],
        testPlan: [],
        ownerSuggestions: [],
        agentSuitability: null,
        uncertaintyNotes: [],
        sourceRefs: [],
        planVersion: 1,
        error: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = (await controller.listPlans("org_acme", "draft", undefined, undefined, undefined, mockRequest())) as {
        data: { items: any[] };
      };
      assert.equal(result.data.items.length, 1);
      assert.equal(result.data.items[0].status, "draft");
    });

    it("returns empty items for org with no plans", async () => {
      store.organizations.push({ id: "org_empty", name: "empty", slug: "empty" });
      const result = (await controller.listPlans("org_empty", undefined, undefined, undefined, undefined, mockRequest())) as {
        data: { items: any[] };
      };
      assert.equal(result.data.items.length, 0);
    });
  });

  // ─── getPlan ─────────────────────────────────────────────────────────
  describe("getPlan (GET /api/v1/plans/:planId)", () => {
    it("returns a single plan", async () => {
      seedOrgAndPlan();
      const result = (await controller.getPlan("plan_001", mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.id, "plan_001");
      assert.equal(result.data.status, "ready");
    });

    it("returns null when plan not found (does not throw)", async () => {
      const result = (await controller.getPlan("plan_missing", mockRequest())) as {
        data: null;
      };
      assert.equal(result.data, null);
    });
  });

  // ─── updatePlanStatus ────────────────────────────────────────────────
  describe("updatePlanStatus (PATCH /api/v1/plans/:planId/status)", () => {
    it("adopts a ready plan", async () => {
      seedOrgAndPlan();
      const result = (await controller.updatePlanStatus("plan_001", { status: "adopted" }, mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.status, "adopted");
    });

    it("dismisses a ready plan", async () => {
      seedOrgAndPlan();
      const result = (await controller.updatePlanStatus("plan_001", { status: "dismissed" }, mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.status, "dismissed");
    });

    it("throws BadRequestException for invalid status", async () => {
      await assert.rejects(
        () => controller.updatePlanStatus("plan_001", { status: "invalid_status" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws BadRequestException when plan is not in ready status", async () => {
      seedOrgAndPlan();
      store["plans"][0].status = "draft";

      await assert.rejects(
        () => controller.updatePlanStatus("plan_001", { status: "adopted" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws NotFoundException for missing plan", async () => {
      await assert.rejects(
        () => controller.updatePlanStatus("plan_missing", { status: "adopted" }, mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── reAnalyzePlan ───────────────────────────────────────────────────
  describe("reAnalyzePlan (POST /api/v1/plans/:planId/re-analyze)", () => {
    it("re-analyzes a plan and enqueues it", async () => {
      seedOrgAndPlan();
      const result = (await controller.reAnalyzePlan("plan_001", mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.status, "draft");
      assert.equal(queue.enqueued.length, 1);
      assert.equal(queue.enqueued[0].plan_id, "plan_001");
    });

    it("throws NotFoundException for missing plan", async () => {
      await assert.rejects(
        () => controller.reAnalyzePlan("plan_missing", mockRequest()),
        NotFoundException
      );
    });

    it("throws BadRequestException when plan is already analyzing", async () => {
      seedOrgAndPlan();
      store["plans"][0].status = "analyzing";

      await assert.rejects(
        () => controller.reAnalyzePlan("plan_001", mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("listPlans requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        PlansController.prototype.listPlans
      );
      assert.equal(permissions, "report:read");
    });

    it("getPlan requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        PlansController.prototype.getPlan
      );
      assert.equal(permissions, "report:read");
    });

    it("updatePlanStatus requires repo:rules", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        PlansController.prototype.updatePlanStatus
      );
      assert.equal(permissions, "repo:rules");
    });

    it("reAnalyzePlan requires repo:rules", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        PlansController.prototype.reAnalyzePlan
      );
      assert.equal(permissions, "repo:rules");
    });
  });
});
