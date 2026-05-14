import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException, BadRequestException } from "@nestjs/common";
import { Request } from "express";
import { AgentTasksController } from "./agent-tasks.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { AGENT_TASK_QUEUE, AgentTaskQueue } from "./queues/agent-task-queue.port";
import { GitHubPrService } from "./github-pr.service";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";
import { AgentTaskQueuePayload } from "@shipguard/shared";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

/** InMemory AgentTaskQueue */
class MockAgentTaskQueue implements AgentTaskQueue {
  readonly enqueued: AgentTaskQueuePayload[] = [];
  async enqueueAgentTask(payload: AgentTaskQueuePayload): Promise<void> {
    this.enqueued.push(payload);
  }
}

const mockGitHubPrService = {
  createDraftPR: (_taskId: string) =>
    Promise.resolve({
      prNumber: 42,
      prUrl: "https://github.com/acme/repo/pull/42",
      branchName: "shipguard/fix-task-123",
    }),
};

describe("AgentTasksController", () => {
  let controller: AgentTasksController;
  let store: InMemoryShipGuardStore;
  let queue: MockAgentTaskQueue;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    queue = new MockAgentTaskQueue();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AgentTasksController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
        { provide: AGENT_TASK_QUEUE, useValue: queue },
        { provide: GitHubPrService, useValue: mockGitHubPrService },
      ],
    }).compile();
    controller = module.get<AgentTasksController>(AgentTasksController);
  });

  function seedReportFixture() {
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
      title: "Test PR",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/test",
      headSha: "head111",
    });
    store.reports.push({
      id: "report_1",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_1",
      analysisJobId: "job_1",
      headSha: "head111",
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: "Test report",
      riskLevel: "medium",
      recommendation: "merge_with_caution",
      findings: [],
      missingTests: [],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: { summary: "v1" },
      modelInfo: { provider: "mock", model: "test" },
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: new Date(),
    });
  }

  // ─── create ─────────────────────────────────────────────────────────
  describe("create (POST /api/v1/agent-tasks)", () => {
    it("创建新的 agent task 并入队", async () => {
      seedReportFixture();
      const result = await controller.create(
        {
          report_id: "report_1",
          task_type: "add_test",
          source: { finding_index: 0 },
          instructions: "Add unit tests",
        },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.report_id, "report_1");
      assert.equal(body.data.task_type, "add_test");
      assert.equal(body.data.status, "queued");
      assert.equal(queue.enqueued.length, 1);
    });

    it("report 不存在时抛出 NotFoundException", async () => {
      await assert.rejects(
        () =>
          controller.create(
            { report_id: "report_missing", task_type: "add_test", source: { f: 0 } },
            mockRequest()
          ),
        NotFoundException
      );
    });

    it("无效 task_type 抛出 BadRequestException", async () => {
      await assert.rejects(
        () =>
          controller.create(
            { report_id: "report_1", task_type: "invalid_type" as any, source: { f: 0 } },
            mockRequest()
          ),
        BadRequestException
      );
    });

    it("缺少 report_id 抛出 BadRequestException", async () => {
      await assert.rejects(
        () => controller.create({} as any, mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── get ────────────────────────────────────────────────────────────
  describe("get (GET /api/v1/agent-tasks/:taskId)", () => {
    it("返回 agent task 详情", async () => {
      seedReportFixture();
      // 先创建一个 task
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;

      const result = await controller.get(taskId, mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, taskId);
      assert.equal(body.data.task_type, "add_test");
    });

    it("task 不存在抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.get("task_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── listByOrg ──────────────────────────────────────────────────────
  describe("listByOrg (GET /api/v1/orgs/:orgId/agent-tasks)", () => {
    it("返回组织的 agent task 列表", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const result = await controller.listByOrg("org_acme", {}, mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>>; has_more: boolean } };
      assert.equal(body.data.items.length, 1);
      assert.equal(body.data.has_more, false);
    });
  });

  // ─── listByReport ───────────────────────────────────────────────────
  describe("listByReport (GET /api/v1/reports/:reportId/agent-tasks)", () => {
    it("返回报告的 agent task 列表", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const result = await controller.listByReport("report_1", {}, mockRequest());
      const body = result as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(body.data.items.length, 1);
    });
  });

  // ─── cancel ─────────────────────────────────────────────────────────
  describe("cancel (POST /api/v1/agent-tasks/:taskId/cancel)", () => {
    it("取消 queued 状态的 task", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;

      const result = await controller.cancel(taskId, mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.status, "cancelled");
    });

    it("非 queued/running 状态抛出 BadRequestException", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;
      // 先 cancel 一次
      await controller.cancel(taskId, mockRequest());
      // 再次 cancel 应报错（因为状态已是 cancelled）
      await assert.rejects(
        () => controller.cancel(taskId, mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── approve ────────────────────────────────────────────────────────
  describe("approve (POST /api/v1/agent-tasks/:taskId/approve)", () => {
    it("approve completed task", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;
      // 手动设为 completed
      store.agentTasks[0].status = "completed";

      const result = await controller.approve(taskId, mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.status, "approved");
    });

    it("非 completed 状态抛出 BadRequestException", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;

      await assert.rejects(
        () => controller.approve(taskId, mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── reject ─────────────────────────────────────────────────────────
  describe("reject (POST /api/v1/agent-tasks/:taskId/reject)", () => {
    it("reject completed task", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;
      store.agentTasks[0].status = "completed";

      const result = await controller.reject(taskId, mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.status, "rejected");
    });

    it("非 completed/verification_failed 状态抛出 BadRequestException", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;

      await assert.rejects(
        () => controller.reject(taskId, mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── createDraftPR ──────────────────────────────────────────────────
  describe("createDraftPR (POST /api/v1/agent-tasks/:taskId/draft-pr)", () => {
    it("为 approved task 创建 draft PR", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;
      store.agentTasks[0].status = "approved";

      const result = await controller.createDraftPR(taskId, mockRequest());
      const body = result as { data: Record<string, unknown> };
      const draftPr = body.data.draft_pr as Record<string, unknown>;
      assert.equal(draftPr.pr_number, 42);
      assert.equal(draftPr.branch_name, "shipguard/fix-task-123");
    });

    it("非 approved 状态抛出 BadRequestException", async () => {
      seedReportFixture();
      await controller.create(
        { report_id: "report_1", task_type: "add_test", source: { f: 0 } },
        mockRequest()
      );
      const taskId = store.agentTasks[0].id;

      await assert.rejects(
        () => controller.createDraftPR(taskId, mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("create requires agent:create", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AgentTasksController.prototype.create
      );
      assert.equal(permissions, "agent:create");
    });

    it("get requires agent:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AgentTasksController.prototype.get
      );
      assert.equal(permissions, "agent:read");
    });

    it("approve requires agent:approve", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AgentTasksController.prototype.approve
      );
      assert.equal(permissions, "agent:approve");
    });

    it("createDraftPR requires agent:approve", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AgentTasksController.prototype.createDraftPR
      );
      assert.equal(permissions, "agent:approve");
    });
  });
});
