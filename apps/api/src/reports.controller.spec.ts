import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { Request } from "express";
import { ReportsController } from "./reports.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("ReportsController", () => {
  let controller: ReportsController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<ReportsController>(ReportsController);
  });

  function seedReports() {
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
    // seed 两个 report
    store.reports.push({
      id: "report_1",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_1",
      analysisJobId: "job_1",
      headSha: "sha_abc",
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: "Fix login bug",
      riskLevel: "high",
      recommendation: "needs_work",
      findings: [{ title: "SQL injection", severity: "high", file_path: "src/auth.ts" }],
      missingTests: [],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: { summary: "v1" },
      modelInfo: { provider: "mock", model: "test" },
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: new Date("2026-05-10T00:00:00Z"),
      hasFeedback: true,
    } as any);
    store.reports.push({
      id: "report_2",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_2",
      analysisJobId: "job_2",
      headSha: "sha_def",
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: "Update dependencies",
      riskLevel: "low",
      recommendation: "safe_to_merge",
      findings: [],
      missingTests: [],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: { summary: "v1" },
      modelInfo: { provider: "mock", model: "test" },
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: new Date("2026-05-11T00:00:00Z"),
      hasFeedback: false,
    } as any);
  }

  // ─── listReports ─────────────────────────────────────────────────────
  describe("listReports (GET /api/v1/orgs/:orgId/reports)", () => {
    it("返回组织所有报告（默认 sort=newest）", async () => {
      seedReports();
      const result = await controller.listReports("org_acme", undefined, undefined, undefined, undefined, undefined, undefined, undefined, "newest", undefined, "20", mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(body.data.items.length, 2);
      assert.equal(body.data.items[0].id, "report_2");
    });

    it("按 risk_level 过滤", async () => {
      seedReports();
      const result = await controller.listReports("org_acme", "high", undefined, undefined, undefined, undefined, undefined, undefined, "newest", undefined, "20", mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(body.data.items.length, 1);
      assert.equal(body.data.items[0].risk_level, "high");
    });

    it("按 recommendation 过滤", async () => {
      seedReports();
      const result = await controller.listReports("org_acme", undefined, undefined, "safe_to_merge", undefined, undefined, undefined, undefined, "newest", undefined, "20", mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(body.data.items.length, 1);
      assert.equal(body.data.items[0].recommendation, "safe_to_merge");
    });

    it("按 repository_id 过滤", async () => {
      seedReports();
      const result = await controller.listReports("org_acme", undefined, "repo_1001", undefined, undefined, undefined, undefined, undefined, "newest", undefined, "20", mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(body.data.items.length, 2);
    });

    it("sort=risk 时按风险排序", async () => {
      seedReports();
      const result = await controller.listReports("org_acme", undefined, undefined, undefined, undefined, undefined, undefined, undefined, "risk", undefined, "20", mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      // risk sort 应该把 high 放前面
      assert.equal(body.data.items[0].risk_level, "high");
    });

    it("无报告的 org 返回空列表", async () => {
      store.organizations.push({ id: "org_empty", name: "empty", slug: "empty" });
      const result = await controller.listReports("org_empty", undefined, undefined, undefined, undefined, undefined, undefined, undefined, "newest", undefined, "20", mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(body.data.items.length, 0);
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("listReports requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ReportsController.prototype.listReports
      );
      assert.equal(permissions, "report:read");
    });
  });
});
