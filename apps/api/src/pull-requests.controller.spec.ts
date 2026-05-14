import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException } from "@nestjs/common";
import { Request } from "express";
import { PullRequestsController } from "./pull-requests.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("PullRequestsController", () => {
  let controller: PullRequestsController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PullRequestsController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<PullRequestsController>(PullRequestsController);
  });

  function seedOrgRepoAndPR() {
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
      description: "Implements billing cycle support",
      authorLogin: "alice",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/billing-cycle",
      headSha: "head456",
      baseSha: "base123",
      changedFilesCount: 3,
      additions: 120,
      deletions: 8,
      latestReportId: "report_job_7_head456",
      updatedAt: new Date("2026-05-04T01:01:00Z"),
    });
  }

  // ─── list ────────────────────────────────────────────────────────────
  describe("list (GET /api/v1/repositories/:repoId/pull-requests)", () => {
    it("returns pull requests for an existing repository", async () => {
      seedOrgRepoAndPR();
      const result = (await controller.list("repo_1001", {}, mockRequest())) as {
        data: { items: Array<Record<string, unknown>>; has_more: boolean };
        meta: { request_id: string };
      };
      assert.equal(result.data.items.length, 1);
      const item = result.data.items[0];
      assert.equal(item.id, "pr_7");
      assert.equal(item.provider_pr_number, 7);
      assert.equal(item.title, "Add monthly billing cycle");
      assert.equal(item.author, "alice");
      assert.equal(item.state, "open");
      assert.equal(item.head_sha, "head456");
      assert.equal(item.latest_report_id, "report_job_7_head456");
      assert.equal(result.data.has_more, false);
      assert.equal(typeof result.meta.request_id, "string");
    });

    it("returns empty items when repository has no pull requests", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      store.repositories.push({
        id: "repo_empty",
        organizationId: "org_acme",
        provider: "github",
        providerRepoId: 9999,
        owner: "acme",
        name: "empty-repo",
        fullName: "acme/empty-repo",
        defaultBranch: "main",
        isActive: true,
      });
      const result = await controller.list("repo_empty", {}, mockRequest());

      const body = result as { data: { items: unknown[] } };
      assert.equal(body.data.items.length, 0);
    });
  });

  // ─── get ─────────────────────────────────────────────────────────────
  describe("get (GET /api/v1/pull-requests/:prId)", () => {
    it("returns full pull request details", async () => {
      seedOrgRepoAndPR();
      const result = await controller.get("pr_7", mockRequest());

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, "pr_7");
      assert.equal(body.data.repository_id, "repo_1001");
      assert.equal(body.data.number, 7);
      assert.equal(body.data.title, "Add monthly billing cycle");
      assert.equal(body.data.description, "Implements billing cycle support");
      assert.equal(body.data.author, "alice");
      assert.equal(body.data.state, "open");
      assert.equal(body.data.base_branch, "main");
      assert.equal(body.data.head_branch, "feature/billing-cycle");
      assert.equal(body.data.head_sha, "head456");
      assert.equal(body.data.changed_files_count, 3);
      assert.equal(body.data.additions, 120);
      assert.equal(body.data.deletions, 8);
    });

    it("throws NotFoundException when pull request is missing", async () => {
      await assert.rejects(
        () => controller.get("pr_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── getLatestReport ─────────────────────────────────────────────────
  describe("getLatestReport (GET /api/v1/pull-requests/:prId/latest-report)", () => {
    it("returns the latest report for a pull request", async () => {
      seedOrgRepoAndPR();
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

      const result = await controller.getLatestReport("pr_7", mockRequest());

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, "report_job_7_head456");
      assert.equal(body.data.summary, "Adds a billing cycle.");
      assert.equal(body.data.risk_level, "low");
      assert.equal(body.data.recommendation, "safe_to_merge");
    });

    it("throws NotFoundException when no report exists", async () => {
      seedOrgRepoAndPR();
      await assert.rejects(
        () => controller.getLatestReport("pr_7", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("list requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        PullRequestsController.prototype.list
      );
      assert.equal(permissions, "report:read");
    });

    it("get requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        PullRequestsController.prototype.get
      );
      assert.equal(permissions, "report:read");
    });

    it("getLatestReport requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        PullRequestsController.prototype.getLatestReport
      );
      assert.equal(permissions, "report:read");
    });
  });
});
