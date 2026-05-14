import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { Request } from "express";
import { OpsController } from "./ops.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { PrismaService } from "./persistence/prisma/prisma.service";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("OpsController", () => {
  let controller: OpsController;
  let store: InMemoryShipGuardStore;

  const mockPrisma = {
    analysisJob: { findMany: () => Promise.resolve([]) },
  };

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OpsController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();
    controller = module.get<OpsController>(OpsController);
  });

  function seedAnalysisData() {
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
    store.pullRequests.push({
      id: "pr_1",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      provider: "github",
      providerPrId: 2001,
      number: 1,
      title: "Add feature X",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/x",
      headSha: "head111",
      updatedAt: new Date(),
    });
    store.analysisJobs.push({
      id: "job_1",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_1",
      triggerType: "webhook",
      mode: "full",
      status: "succeeded",
      priority: 100,
      headSha: "head111",
      retryCount: 0,
      createdAt: new Date(),
    });
    store.githubCheckRuns.push({
      id: "check_1",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_1",
      analysisJobId: "job_1",
      analysisReportId: "report_1",
      headSha: "head111",
      checkRunId: 5001,
      status: "publish_failed",
      conclusion: "failure",
      detailsUrl: "https://example.com",
      publishError: "timeout",
      retryCount: 0,
      publishedAt: new Date(),
    });
  }

  // ─── getAlphaMetrics ─────────────────────────────────────────────────
  describe("getAlphaMetrics (GET /api/v1/ops/alpha-metrics)", () => {
    it("返回包含 jobs、github_checks、feedback 的 metrics", async () => {
      seedAnalysisData();
      const result = await controller.getAlphaMetrics(mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.ok(typeof body.data.window_hours === "number");
      const jobs = body.data.jobs as Record<string, unknown>;
      assert.equal(jobs.succeeded, 1);
      assert.equal(jobs.total, 1);
      assert.ok(typeof jobs.success_rate === "number");

      const checks = body.data.github_checks as Record<string, unknown>;
      assert.equal(checks.publish_failed, 1);

      const feedback = body.data.feedback as Record<string, unknown>;
      assert.ok(typeof feedback.total === "number");
    });

    it("无数据时返回零值", async () => {
      const result = await controller.getAlphaMetrics(mockRequest());
      const body = result as { data: Record<string, unknown> };
      const jobs = body.data.jobs as Record<string, unknown>;
      assert.equal(jobs.total, 0);
      assert.equal(jobs.succeeded, 0);
    });
  });

  // ─── getStaleJobs ────────────────────────────────────────────────────
  describe("getStaleJobs (GET /api/v1/ops/stale-jobs)", () => {
    it("返回 stale_queued 和 stale_running 列表", async () => {
      const result = await controller.getStaleJobs(mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.ok(typeof body.data.stale_queued_count === "number");
      assert.ok(typeof body.data.stale_running_count === "number");
      assert.ok(Array.isArray(body.data.stale_queued));
      assert.ok(Array.isArray(body.data.stale_running));
    });
  });

  // ─── getPilotPullRequests ────────────────────────────────────────────
  describe("getPilotPullRequests (GET /api/v1/ops/pilot-prs)", () => {
    it("返回 pilot PR 列表", async () => {
      seedAnalysisData();
      const result = await controller.getPilotPullRequests(mockRequest(), "168");
      const body = result as { data: Record<string, unknown> };
      assert.ok(typeof body.data.window_hours === "number");
      assert.ok(Array.isArray(body.data.items));
    });

    it("默认 window_hours=168", async () => {
      seedAnalysisData();
      const result = await controller.getPilotPullRequests(mockRequest());
      const body = result as { data: { window_hours: number } };
      assert.equal(body.data.window_hours, 168);
    });

    it("无效 window_hours 使用默认值", async () => {
      const result = await controller.getPilotPullRequests(mockRequest(), "invalid");
      const body = result as { data: { window_hours: number } };
      assert.equal(body.data.window_hours, 168);
    });

    it("超过上限的 window_hours 被截断", async () => {
      const result = await controller.getPilotPullRequests(mockRequest(), "9999");
      const body = result as { data: { window_hours: number } };
      const maxHours = 24 * 90;
      assert.ok(body.data.window_hours <= maxHours);
    });
  });

  // ─── getPilotFeedback ────────────────────────────────────────────────
  describe("getPilotFeedback (GET /api/v1/ops/pilot-feedback)", () => {
    it("返回 feedback 摘要", async () => {
      seedAnalysisData();
      const result = await controller.getPilotFeedback(mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.ok(typeof body.data.window_hours === "number");
      assert.ok(typeof body.data.total_reports === "number");
    });
  });

  // ─── getPilotSummary ─────────────────────────────────────────────────
  describe("getPilotSummary (GET /api/v1/ops/pilot-summary)", () => {
    it("返回综合 pilot 摘要", async () => {
      seedAnalysisData();
      const result = await controller.getPilotSummary(mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.ok(typeof body.data.window_hours === "number");
      assert.ok(typeof body.data.prs === "object");
      assert.ok(typeof body.data.jobs === "object");
      assert.ok(typeof body.data.github_checks === "object");
      assert.ok(typeof body.data.feedback === "object");
    });
  });
});
