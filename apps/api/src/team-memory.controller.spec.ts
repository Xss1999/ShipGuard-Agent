import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException, ForbiddenException, BadRequestException } from "@nestjs/common";
import { Request } from "express";
import { TeamMemoryController } from "./team-memory.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("TeamMemoryController", () => {
  let controller: TeamMemoryController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TeamMemoryController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<TeamMemoryController>(TeamMemoryController);
  });

  function seedOrgAndMember() {
    store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
    store.users.push({
      id: "user_100",
      email: "alice@test.com",
      name: "Alice",
      avatarUrl: null,
      provider: "github",
      providerUserId: "100",
    });
    store.organizationMembers.push({
      id: "member_org_acme_user_100",
      organizationId: "org_acme",
      userId: "user_100",
      role: "admin",
      userEmail: "alice@test.com",
      userName: "Alice",
      userAvatarUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  function seedMemory() {
    seedOrgAndMember();
    store.teamMemories.push({
      id: "tmem_001",
      organizationId: "org_acme",
      repoId: null,
      scope: "organization",
      memoryType: "rule",
      content: "Always require tests for auth modules",
      source: "manual",
      confidence: 1.0,
      status: "active",
      currentVersion: 1,
      createdBy: "user_100",
      updatedBy: null,
      latestContent: "Always require tests for auth modules",
      createdAt: new Date("2026-05-01T00:00:00Z"),
      updatedAt: new Date("2026-05-01T00:00:00Z"),
    });
    store.teamMemoryVersions.push({
      id: "tmv_001",
      memoryId: "tmem_001",
      version: 1,
      content: "Always require tests for auth modules",
      createdAt: new Date("2026-05-01T00:00:00Z"),
    });
  }

  // ─── list ────────────────────────────────────────────────────────────
  describe("list (GET /api/v1/orgs/:orgId/memories)", () => {
    it("returns memories for an organization", async () => {
      seedMemory();
      const result = (await controller.list("org_acme", undefined, undefined, mockRequest())) as {
        data: any[];
      };
      assert.equal(result.data.length, 1);
      assert.equal(result.data[0].id, "tmem_001");
      assert.equal(result.data[0].memory_type, "rule");
      assert.equal(result.data[0].status, "active");
      assert.equal(result.data[0].content, "Always require tests for auth modules");
    });

    it("filters by memory_type", async () => {
      seedMemory();
      store.teamMemories.push({
        id: "tmem_002",
        organizationId: "org_acme",
        repoId: null,
        scope: "organization",
        memoryType: "module_note",
        content: "Module X depends on Y",
        source: "manual",
        confidence: 0.9,
        status: "active",
        currentVersion: 1,
        createdBy: "user_100",
        updatedBy: null,
        latestContent: "Module X depends on Y",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = (await controller.list("org_acme", "rule", undefined, mockRequest())) as {
        data: any[];
      };
      assert.equal(result.data.length, 1);
      assert.equal(result.data[0].memory_type, "rule");
    });

    it("filters by status", async () => {
      seedMemory();
      store.teamMemories.push({
        id: "tmem_003",
        organizationId: "org_acme",
        repoId: null,
        scope: "organization",
        memoryType: "rule",
        content: "Disabled rule",
        source: "manual",
        confidence: 0.5,
        status: "disabled",
        currentVersion: 1,
        createdBy: "user_100",
        updatedBy: null,
        latestContent: "Disabled rule",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = (await controller.list("org_acme", undefined, "active", mockRequest())) as {
        data: any[];
      };
      assert.equal(result.data.length, 1);
      assert.equal(result.data[0].status, "active");
    });

    it("returns empty array for org with no memories", async () => {
      seedOrgAndMember();
      const result = (await controller.list("org_acme", undefined, undefined, mockRequest())) as {
        data: any[];
      };
      assert.equal(result.data.length, 0);
    });
  });

  // ─── create ──────────────────────────────────────────────────────────
  describe("create (POST /api/v1/orgs/:orgId/memories)", () => {
    it("creates a new team memory", async () => {
      seedOrgAndMember();
      const result = (await controller.create(
        "org_acme",
        { memory_type: "rule", content: "Test rule content" },
        mockRequest({ "x-shipguard-user-id": "user_100" })
      )) as { data: Record<string, unknown> };
      assert.equal(result.data.memory_type, "rule");
      assert.equal(result.data.content, "Test rule content");
      assert.equal(result.data.organization_id, "org_acme");
      assert.equal(result.data.status, "active");
      assert.equal(result.data.created_by, "user_100");
    });

    it("throws NotFoundException when memory_type is missing", async () => {
      await assert.rejects(
        () =>
          controller.create(
            "org_acme",
            { content: "no type" } as any,
            mockRequest()
          ),
        NotFoundException
      );
    });

    it("throws NotFoundException when content is missing", async () => {
      await assert.rejects(
        () =>
          controller.create(
            "org_acme",
            { memory_type: "rule" } as any,
            mockRequest()
          ),
        NotFoundException
      );
    });

    it("throws NotFoundException for invalid memory_type", async () => {
      await assert.rejects(
        () =>
          controller.create(
            "org_acme",
            { memory_type: "invalid_type", content: "x" },
            mockRequest()
          ),
        NotFoundException
      );
    });
  });

  // ─── get ─────────────────────────────────────────────────────────────
  describe("get (GET /api/v1/memories/:memoryId)", () => {
    it("returns a single memory", async () => {
      seedMemory();
      const result = (await controller.get("tmem_001", mockRequest({ "x-shipguard-user-id": "user_100" }))) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.id, "tmem_001");
      assert.equal(result.data.memory_type, "rule");
      assert.equal(result.data.content, "Always require tests for auth modules");
    });

    it("throws ForbiddenException when no user identity", async () => {
      await assert.rejects(
        () => controller.get("tmem_001", mockRequest()),
        ForbiddenException
      );
    });

    it("throws NotFoundException when memory not found", async () => {
      await assert.rejects(
        () => controller.get("tmem_missing", mockRequest({ "x-shipguard-user-id": "user_100" })),
        NotFoundException
      );
    });

    it("throws ForbiddenException when user is not org member", async () => {
      seedOrgAndMember();
      store.teamMemories.push({
        id: "tmem_org2",
        organizationId: "org_other",
        repoId: null,
        scope: "organization",
        memoryType: "rule",
        content: "Other org rule",
        source: "manual",
        confidence: 1.0,
        status: "active",
        currentVersion: 1,
        createdBy: null,
        updatedBy: null,
        latestContent: "Other org rule",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await assert.rejects(
        () => controller.get("tmem_org2", mockRequest({ "x-shipguard-user-id": "user_100" })),
        ForbiddenException
      );
    });
  });

  // ─── update ──────────────────────────────────────────────────────────
  describe("update (PATCH /api/v1/memories/:memoryId)", () => {
    it("updates memory content", async () => {
      seedMemory();
      const result = (await controller.update(
        "tmem_001",
        { content: "Updated content" },
        mockRequest({ "x-shipguard-user-id": "user_100" })
      )) as { data: Record<string, unknown> };
      assert.equal(result.data.content, "Updated content");
      assert.equal(result.data.updated_by, "user_100");
    });

    it("updates memory status", async () => {
      seedMemory();
      const result = (await controller.update(
        "tmem_001",
        { status: "disabled" },
        mockRequest({ "x-shipguard-user-id": "user_100" })
      )) as { data: Record<string, unknown> };
      assert.equal(result.data.status, "disabled");
    });

    it("throws NotFoundException for invalid status", async () => {
      seedMemory();
      await assert.rejects(
        () =>
          controller.update(
            "tmem_001",
            { status: "invalid_status" },
            mockRequest({ "x-shipguard-user-id": "user_100" })
          ),
        NotFoundException
      );
    });

    it("throws ForbiddenException when no user identity", async () => {
      await assert.rejects(
        () => controller.update("tmem_001", {}, mockRequest()),
        ForbiddenException
      );
    });

    it("throws NotFoundException when memory not found", async () => {
      await assert.rejects(
        () =>
          controller.update(
            "tmem_missing",
            { content: "x" },
            mockRequest({ "x-shipguard-user-id": "user_100" })
          ),
        NotFoundException
      );
    });
  });

  // ─── confirm ─────────────────────────────────────────────────────────
  describe("confirm (PATCH /api/v1/memories/:memoryId/confirm)", () => {
    it("confirms a candidate memory to active", async () => {
      seedMemory();
      // Set memory to candidate status
      store.teamMemories[0].status = "candidate";

      const result = (await controller.confirm(
        "tmem_001",
        mockRequest({ "x-shipguard-user-id": "user_100" })
      )) as { data: Record<string, unknown> };
      assert.equal(result.data.status, "active");
    });

    it("throws BadRequestException when memory is not candidate", async () => {
      seedMemory();
      // Memory is "active" by fixture

      await assert.rejects(
        () => controller.confirm("tmem_001", mockRequest({ "x-shipguard-user-id": "user_100" })),
        BadRequestException
      );
    });

    it("throws ForbiddenException when no user identity", async () => {
      await assert.rejects(
        () => controller.confirm("tmem_001", mockRequest()),
        ForbiddenException
      );
    });

    it("throws NotFoundException when memory not found", async () => {
      await assert.rejects(
        () => controller.confirm("tmem_missing", mockRequest({ "x-shipguard-user-id": "user_100" })),
        NotFoundException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("list requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        TeamMemoryController.prototype.list
      );
      assert.equal(permissions, "report:read");
    });

    it("create requires repo:rules", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        TeamMemoryController.prototype.create
      );
      assert.equal(permissions, "repo:rules");
    });
  });
});
