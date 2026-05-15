import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { Request } from "express";
import { AnalyticsController } from "./analytics.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("AnalyticsController", () => {
  let controller: AnalyticsController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AnalyticsController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<AnalyticsController>(AnalyticsController);
  });

  function seedOrg() {
    store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
  }

  // ─── getRiskSummary ──────────────────────────────────────────────────
  describe("getRiskSummary (GET /api/v1/orgs/:orgId/analytics/risk-summary)", () => {
    it("returns risk summary for an organization", async () => {
      seedOrg();
      const result = (await controller.getRiskSummary("org_acme", undefined, mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.ok(result.data);
      assert.equal(typeof result.data.window_hours, "number");
      assert.equal(typeof result.data.total_prs, "number");
      assert.ok(result.data.risk_distribution);
      assert.ok(result.data.recommendation_distribution);
      assert.equal(typeof result.data.blocker_pr_count, "number");
      assert.equal(typeof result.data.high_risk_pr_count, "number");
    });

    it("accepts window_hours query parameter", async () => {
      seedOrg();
      const result = (await controller.getRiskSummary("org_acme", "24", mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.ok(result.data);
      assert.equal(result.data.window_hours, 24);
    });

    it("uses default window when window_hours is invalid", async () => {
      seedOrg();
      // Default is 168 hours (7 days)
      const result = (await controller.getRiskSummary("org_acme", "-1", mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.window_hours, 168);
    });

    it("caps window at 90 days (2160 hours)", async () => {
      seedOrg();
      const result = (await controller.getRiskSummary("org_acme", "99999", mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.window_hours, 2160);
    });

    it("returns zero counts for empty organization", async () => {
      seedOrg();
      const result = (await controller.getRiskSummary("org_acme", undefined, mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.total_prs, 0);
      assert.equal(result.data.blocker_pr_count, 0);
    });
  });

  // ─── getFindingBreakdown ─────────────────────────────────────────────
  describe("getFindingBreakdown (GET /api/v1/orgs/:orgId/analytics/finding-breakdown)", () => {
    it("returns finding breakdown for an organization", async () => {
      seedOrg();
      const result = (await controller.getFindingBreakdown("org_acme", undefined, mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.ok(result.data);
      assert.equal(typeof result.data.window_hours, "number");
      assert.equal(typeof result.data.total_findings, "number");
      assert.ok(result.data.by_severity);
      assert.ok(Array.isArray(result.data.top_files));
      assert.equal(typeof result.data.finding_feedback_rate, "number");
      assert.equal(typeof result.data.false_positive_rate, "number");
    });

    it("returns zero findings for empty organization", async () => {
      seedOrg();
      const result = (await controller.getFindingBreakdown("org_acme", undefined, mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.total_findings, 0);
    });
  });

  // ─── getValueReport ──────────────────────────────────────────────────
  describe("getValueReport (GET /api/v1/orgs/:orgId/analytics/value-report)", () => {
    it("returns value report for an organization", async () => {
      seedOrg();
      const result = (await controller.getValueReport("org_acme", undefined, mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.ok(result.data);
      assert.equal(typeof result.data.window_hours, "number");
      assert.equal(typeof result.data.total_reports, "number");
      assert.equal(typeof result.data.report_feedback_rate, "number");
      assert.ok(result.data.report_feedback_summary);
      assert.equal(typeof result.data.finding_feedback_total, "number");
      assert.ok(Array.isArray(result.data.high_risk_pr_trend));
      assert.equal(typeof result.data.rules_configured, "number");
      assert.equal(typeof result.data.memories_active, "number");
    });

    it("returns empty report feedback summary for empty org", async () => {
      seedOrg();
      const result = (await controller.getValueReport("org_acme", undefined, mockRequest())) as {
        data: Record<string, unknown>;
      };
      const summary = result.data.report_feedback_summary as Record<string, unknown>;
      assert.equal(summary.total, 0);
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("getRiskSummary requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AnalyticsController.prototype.getRiskSummary
      );
      assert.equal(permissions, "report:read");
    });

    it("getFindingBreakdown requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AnalyticsController.prototype.getFindingBreakdown
      );
      assert.equal(permissions, "report:read");
    });

    it("getValueReport requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AnalyticsController.prototype.getValueReport
      );
      assert.equal(permissions, "report:read");
    });
  });
});
