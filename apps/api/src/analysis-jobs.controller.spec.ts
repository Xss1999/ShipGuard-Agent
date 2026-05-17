import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException, BadRequestException } from "@nestjs/common";
import { Request } from "express";
import { AnalysisJobsController } from "./analysis-jobs.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { InMemoryAnalysisQueue } from "./testing/in-memory-analysis-queue";
import { InMemoryAgentTaskQueue } from "./testing/in-memory-agent-task-queue";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { ANALYSIS_QUEUE } from "./queues/analysis-queue.port";
import { AGENT_TASK_QUEUE } from "./queues/agent-task-queue.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("AnalysisJobsController", () => {
  let controller: AnalysisJobsController;
  let store: InMemoryShipGuardStore;
  let queue: InMemoryAnalysisQueue;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    queue = new InMemoryAnalysisQueue();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AnalysisJobsController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
        { provide: ANALYSIS_QUEUE, useValue: queue },
        { provide: AGENT_TASK_QUEUE, useValue: new InMemoryAgentTaskQueue() },
      ],
    }).compile();
    controller = module.get<AnalysisJobsController>(AnalysisJobsController);
  });

  function seedFullFixture() {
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
      id: "pr_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      provider: "github",
      providerPrId: 2002,
      number: 7,
      title: "Add monthly billing cycle",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/billing-cycle",
      headSha: "head456",
    });
    store.analysisJobs.push({
      id: "job_7_head456",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      triggerType: "webhook",
      mode: "full",
      status: "succeeded",
      priority: 100,
      headSha: "head456",
      retryCount: 0,
      createdAt: new Date("2026-05-04T01:00:00Z"),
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

  // ─── createManual ────────────────────────────────────────────────────
  describe("createManual (POST /api/v1/pull-requests/:prId/analysis-jobs)", () => {
    it("creates a new manual analysis job", async () => {
      seedFullFixture();
      const result = await controller.createManual("pr_7", { reason: "manual_rerun", mode: "full" }, mockRequest());

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.status, "queued");
      assert.equal(body.data.head_sha, "head456");
      assert.equal(body.data.retry_count, 0);
      // 验证 queue 中有新 job
      assert.equal(queue.jobs.length, 1);
    });

    it("reuses existing active manual job for same head sha", async () => {
      seedFullFixture();
      // 第一次创建
      const first = await controller.createManual("pr_7", { reason: "manual_rerun", mode: "full" }, mockRequest());
      const firstData = (first as { data: { id: string } }).data;
      // 第二次应该复用
      const second = await controller.createManual("pr_7", { reason: "manual_rerun", mode: "full" }, mockRequest());
      const secondData = (second as { data: { id: string } }).data;
      assert.equal(secondData.id, firstData.id);
      assert.equal(queue.jobs.length, 1);
    });

    it("throws NotFoundException when pull request does not exist", async () => {
      await assert.rejects(
        () => controller.createManual("pr_missing", { reason: "manual" }, mockRequest()),
        NotFoundException
      );
    });

    it("uses default reason and mode when body is empty", async () => {
      seedFullFixture();
      const result = await controller.createManual("pr_7", {}, mockRequest());
      const body = result as { data: { status: string } };
      assert.equal(body.data.status, "queued");
    });
  });

  // ─── get ─────────────────────────────────────────────────────────────
  describe("get (GET /api/v1/analysis-jobs/:jobId)", () => {
    it("returns analysis job details", async () => {
      seedFullFixture();
      const result = await controller.get("job_7_head456", mockRequest());

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, "job_7_head456");
      assert.equal(body.data.status, "succeeded");
      assert.equal(body.data.head_sha, "head456");
      assert.equal(body.data.retry_count, 0);
      assert.equal(body.data.error_code, null);
    });

    it("throws NotFoundException for a missing job", async () => {
      await assert.rejects(
        () => controller.get("job_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── getReport ───────────────────────────────────────────────────────
  describe("getReport (GET /api/v1/analysis-jobs/:jobId/report)", () => {
    it("returns the report for an analysis job", async () => {
      seedFullFixture();
      const result = await controller.getReport("job_7_head456", mockRequest());

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, "report_job_7_head456");
      assert.equal(body.data.analysis_job_id, "job_7_head456");
      assert.equal(body.data.evidence_pack_version, EVIDENCE_PACK_VERSION);
    });

    it("throws NotFoundException when no report exists", async () => {
      store.analysisJobs.push({
        id: "job_no_report",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        pullRequestId: "pr_7",
        triggerType: "webhook",
        mode: "full",
        status: "queued",
        priority: 100,
        retryCount: 0,
      });
      await assert.rejects(
        () => controller.getReport("job_no_report", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── getReportById ───────────────────────────────────────────────────
  describe("getReportById (GET /api/v1/reports/:reportId)", () => {
    it("returns report by id", async () => {
      seedFullFixture();
      const result = await controller.getReportById("report_job_7_head456", mockRequest());

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, "report_job_7_head456");
      assert.equal(body.data.summary, "Adds a billing cycle.");
    });

    it("throws NotFoundException for a missing report", async () => {
      await assert.rejects(
        () => controller.getReportById("report_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── getGithubCheckForReport ─────────────────────────────────────────
  describe("getGithubCheckForReport (GET /api/v1/reports/:reportId/github-check)", () => {
    it("returns github check run for a report", async () => {
      seedFullFixture();
      store.githubCheckRuns.push({
        id: "check_report_job_7_head456",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        pullRequestId: "pr_7",
        analysisJobId: "job_7_head456",
        analysisReportId: "report_job_7_head456",
        headSha: "head456",
        checkRunId: 1234,
        status: "completed",
        conclusion: "success",
        detailsUrl: "https://shipguard.example/reports/report_job_7_head456",
        publishError: null,
        retryCount: 0,
        publishedAt: new Date("2026-05-04T02:01:00Z"),
      });

      const result = await controller.getGithubCheckForReport("report_job_7_head456", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.analysis_report_id, "report_job_7_head456");
      assert.equal(body.data.check_run_id, 1234);
      assert.equal(body.data.conclusion, "success");
    });

    it("throws NotFoundException when no check run exists", async () => {
      seedFullFixture();
      await assert.rejects(
        () => controller.getGithubCheckForReport("report_job_7_head456", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── updateFindingStatus ─────────────────────────────────────────────
  describe("updateFindingStatus (PATCH /api/v1/reports/:reportId/findings/:findingIndex/status)", () => {
    it("throws BadRequestException for invalid status", async () => {
      await assert.rejects(
        () => controller.updateFindingStatus("report_1", "0", { status: "invalid_status" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws BadRequestException for negative finding index", async () => {
      await assert.rejects(
        () => controller.updateFindingStatus("report_1", "-1", { status: "acknowledged" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws NotFoundException for missing report", async () => {
      await assert.rejects(
        () => controller.updateFindingStatus("report_missing", "0", { status: "acknowledged" }, mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("createManual requires report:write", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AnalysisJobsController.prototype.createManual
      );
      assert.equal(permissions, "report:write");
    });

    it("get requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AnalysisJobsController.prototype.get
      );
      assert.equal(permissions, "report:read");
    });

    it("getReport requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AnalysisJobsController.prototype.getReport
      );
      assert.equal(permissions, "report:read");
    });

    it("getReportById requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AnalysisJobsController.prototype.getReportById
      );
      assert.equal(permissions, "report:read");
    });
  });
});
