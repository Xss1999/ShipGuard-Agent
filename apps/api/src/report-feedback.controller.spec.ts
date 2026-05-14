import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException } from "@nestjs/common";
import { Request } from "express";
import { ReportFeedbackController } from "./report-feedback.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("ReportFeedbackController", () => {
  let controller: ReportFeedbackController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportFeedbackController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<ReportFeedbackController>(ReportFeedbackController);
  });

  function seedReport() {
    store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      provider: "github",
      providerRepoId: 1001,
      owner: "acme",
      name: "billing-service",
      fullName: "acme/billing-service",
      defaultBranch: "main",
      isActive: true,
    });
    store.reports.push({
      id: "report_job_7_head456",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_7_head456",
      headSha: "head456",
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: "Adds a billing cycle.",
      riskLevel: "low",
      recommendation: "safe_to_merge",
      findings: [],
      missingTests: [],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: { summary: "summary_v1" },
      modelInfo: { provider: "mock", model: "deterministic" },
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: new Date("2026-05-04T02:00:00Z"),
    });
  }

  // ─── submitFeedback ──────────────────────────────────────────────────
  describe("submitFeedback (POST /api/v1/reports/:reportId/feedback)", () => {
    it("creates feedback for a report successfully", async () => {
      seedReport();
      const result = await controller.submitFeedback("report_job_7_head456", {
        rating: "accurate",
        github_login: "alice",
        labels: ["false_positive", "adopted_suggestion"],
      }, mockRequest());

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.report_id, "report_job_7_head456");
      assert.equal(body.data.github_login, "alice");
      assert.equal(body.data.rating, "accurate");
      const labels = body.data.labels as string[];
      assert.deepEqual(labels, ["false_positive", "adopted_suggestion"]);
      assert.equal(typeof body.data.id, "string");
      assert.ok((body.data.id as string).startsWith("feedback_"));
    });

    it("filters out invalid labels", async () => {
      seedReport();
      const result = await controller.submitFeedback("report_job_7_head456", {
        rating: "partially_useful",
        github_login: "alice",
        labels: ["false_positive", "unknown_label", "adopted_suggestion"],
      }, mockRequest());

      const body = result as { data: { labels: string[] } };
      assert.deepEqual(body.data.labels, ["false_positive", "adopted_suggestion"]);
    });

    it("uses anonymous as default github_login", async () => {
      seedReport();
      const result = await controller.submitFeedback("report_job_7_head456", {
        rating: "accurate",
      }, mockRequest());

      const body = result as { data: { github_login: string } };
      assert.equal(body.data.github_login, "anonymous");
    });

    it("throws NotFoundException for invalid rating", async () => {
      await assert.rejects(
        () => controller.submitFeedback("report_1", { rating: "bad" }, mockRequest()),
        NotFoundException
      );
    });

    it("throws NotFoundException when report does not exist", async () => {
      await assert.rejects(
        () => controller.submitFeedback("report_missing", { rating: "accurate" }, mockRequest()),
        NotFoundException
      );
    });

    it("truncates comment to 2000 characters", async () => {
      seedReport();
      const longComment = "x".repeat(3000);
      const result = await controller.submitFeedback("report_job_7_head456", {
        rating: "accurate",
        comment: longComment,
      }, mockRequest());

      const body = result as { data: { comment: string | null } };
      assert.equal(body.data.comment?.length, 2000);
    });
  });

  // ─── getFeedbackSummary ──────────────────────────────────────────────
  describe("getFeedbackSummary (GET /api/v1/reports/:reportId/feedback-summary)", () => {
    it("returns feedback summary for a report", async () => {
      seedReport();
      // 先创建一条反馈
      await controller.submitFeedback("report_job_7_head456", {
        rating: "accurate",
        github_login: "alice",
      }, mockRequest());
      await controller.submitFeedback("report_job_7_head456", {
        rating: "partially_useful",
        github_login: "bob",
      }, mockRequest());

      const result = await controller.getFeedbackSummary("report_job_7_head456", mockRequest());
      const body = result as { data: { total: number; ratings: Record<string, number> } };
      assert.equal(body.data.total, 2);
      assert.equal(body.data.ratings.accurate, 1);
      assert.equal(body.data.ratings.partially_useful, 1);
      assert.equal(body.data.ratings.incorrect, 0);
    });

    it("throws NotFoundException when report does not exist", async () => {
      await assert.rejects(
        () => controller.getFeedbackSummary("report_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("submitFeedback requires report:feedback", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ReportFeedbackController.prototype.submitFeedback
      );
      assert.equal(permissions, "report:feedback");
    });

    it("getFeedbackSummary requires report:feedback", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        ReportFeedbackController.prototype.getFeedbackSummary
      );
      assert.equal(permissions, "report:feedback");
    });
  });
});
