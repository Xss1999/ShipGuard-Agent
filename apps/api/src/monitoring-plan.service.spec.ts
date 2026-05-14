import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { MonitoringPlanService } from "./monitoring-plan.service";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import type { MonitoringPlanRecord } from "./persistence/shipguard-store.port";

describe("MonitoringPlanService", () => {
  let service: MonitoringPlanService;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    // InMemoryShipGuardStore.saveMonitoringPlanRecord 抛出异常，需要覆盖它
    const savedPlans: MonitoringPlanRecord[] = [];
    (store as any).getMonitoringPlanRecord = async (_releaseReportId: string) => {
      return savedPlans.find((p: MonitoringPlanRecord) => p.releaseReportId === _releaseReportId) ?? null;
    };
    (store as any).saveMonitoringPlanRecord = async (
      record: Omit<MonitoringPlanRecord, "createdAt" | "updatedAt">
    ) => {
      const now = new Date();
      const full: MonitoringPlanRecord = { ...record, createdAt: now, updatedAt: now };
      savedPlans.push(full);
      return full;
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MonitoringPlanService,
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    service = module.get<MonitoringPlanService>(MonitoringPlanService);
  });

  // ========================================================================
  // getMonitoringPlan
  // ========================================================================
  describe("getMonitoringPlan", () => {
    it("returns null when no release report exists", async () => {
      const result = await service.getMonitoringPlan("nonexistent");
      assert.equal(result, null);
    });

    it("returns null when report exists but monitoringPlan is empty", async () => {
      store.releaseReports.push({
        id: "rr_empty",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_001",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [],
        riskJustification: "",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.getMonitoringPlan("rel_001");
      assert.equal(result, null);
    });

    it("returns null when report exists but monitoringPlan is null", async () => {
      store.releaseReports.push({
        id: "rr_null",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_002",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: null,
        riskJustification: "",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const result = await service.getMonitoringPlan("rel_002");
      assert.equal(result, null);
    });

    it("generates a monitoring plan from report data when none exists", async () => {
      store.releaseReports.push({
        id: "rr_001",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_003",
        riskLevel: "medium",
        releaseRecommendation: "release_with_caution",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [
          { metric: "error_rate", description: "监控错误率", threshold: " baseline + 50%" },
          { metric: "latency_p99", description: "P99 延迟", threshold: "baseline + 30%" },
        ],
        riskJustification: "medium risk release",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.getMonitoringPlan("rel_003");

      assert.notEqual(result, null);
      assert.ok(result!.id.startsWith("mp_"));
      assert.equal(result!.releaseReportId, "rr_001");
      assert.equal(result!.organizationId, "org_1");
      assert.equal(result!.metrics.length, 2);
      assert.equal((result!.metrics[0] as any).metric, "error_rate");
      assert.equal(result!.alerts.length, 0);
      assert.equal(result!.dashboards.length, 0);
      assert.equal(result!.owners.length, 0);
    });

    it("returns existing monitoring plan if already generated", async () => {
      store.releaseReports.push({
        id: "rr_002",
        organizationId: "org_1",
        repositoryId: "repo_1",
        releaseId: "rel_004",
        riskLevel: "low",
        releaseRecommendation: "ready_to_release",
        includedPrs: [],
        migrationRisks: [],
        featureFlagRecommendations: [],
        monitoringPlan: [
          { metric: "deployment_success", description: "部署成功率", threshold: "> 99%" },
        ],
        riskJustification: "low risk",
        sourceRefs: [],
        generatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // 第一次调用生成 plan
      const first = await service.getMonitoringPlan("rel_004");
      assert.notEqual(first, null);

      // 第二次调用应返回已有 plan（通过我们的内存存储）
      const second = await service.getMonitoringPlan("rel_004");
      assert.notEqual(second, null);
      assert.equal(second!.id, first!.id);
    });
  });
});
