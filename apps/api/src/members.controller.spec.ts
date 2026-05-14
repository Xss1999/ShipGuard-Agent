import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException, ForbiddenException } from "@nestjs/common";
import { Request } from "express";
import { MembersController } from "./members.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("MembersController", () => {
  let controller: MembersController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MembersController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<MembersController>(MembersController);
  });

  function seedOrgWithMembers() {
    store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
    store.users.push({
      id: "user_alice",
      email: "alice@acme.com",
      name: "Alice",
      avatarUrl: null,
      provider: "github",
      providerUserId: "gh_alice",
    });
    store.users.push({
      id: "user_bob",
      email: "bob@acme.com",
      name: "Bob",
      avatarUrl: null,
      provider: "github",
      providerUserId: "gh_bob",
    });
    store.organizationMembers.push({
      id: "member_1",
      organizationId: "org_acme",
      userId: "user_alice",
      role: "owner",
      userEmail: "alice@acme.com",
      userName: "Alice",
      userAvatarUrl: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    });
    store.organizationMembers.push({
      id: "member_2",
      organizationId: "org_acme",
      userId: "user_bob",
      role: "viewer",
      userEmail: "bob@acme.com",
      userName: "Bob",
      userAvatarUrl: null,
      createdAt: new Date("2026-01-02T00:00:00Z"),
      updatedAt: new Date("2026-01-02T00:00:00Z"),
    });
  }

  // ─── list ────────────────────────────────────────────────────────────
  describe("list (GET /api/v1/orgs/:orgId/members)", () => {
    it("返回组织成员列表", async () => {
      seedOrgWithMembers();
      const result = await controller.list("org_acme", mockRequest());
      const body = result as { data: Array<Record<string, unknown>> };
      assert.equal(body.data.length, 2);
      assert.equal(body.data[0].role, "owner");
      assert.equal(body.data[1].role, "viewer");
    });

    it("组织无成员时返回空数组", async () => {
      store.organizations.push({ id: "org_empty", name: "empty", slug: "empty" });
      const result = await controller.list("org_empty", mockRequest());
      const body = result as { data: Array<Record<string, unknown>> };
      assert.equal(body.data.length, 0);
    });
  });

  // ─── add ─────────────────────────────────────────────────────────────
  describe("add (POST /api/v1/orgs/:orgId/members)", () => {
    it("通过 user_id 添加成员", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      store.users.push({
        id: "user_new",
        email: "new@acme.com",
        name: "New",
        avatarUrl: null,
        provider: "github",
        providerUserId: "gh_new",
      });

      const result = await controller.add(
        "org_acme",
        { user_id: "user_new", role: "reviewer" },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.user_id, "user_new");
      assert.equal(body.data.role, "reviewer");
    });

    it("通过 email 添加成员", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      store.users.push({
        id: "user_by_email",
        email: "byemail@acme.com",
        name: "EmailUser",
        avatarUrl: null,
        provider: "github",
        providerUserId: "gh_email",
      });

      const result = await controller.add(
        "org_acme",
        { email: "byemail@acme.com", role: "admin" },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.user_id, "user_by_email");
      assert.equal(body.data.role, "admin");
    });

    it("默认 role 为 viewer", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      store.users.push({
        id: "user_default",
        email: "default@acme.com",
        name: "Default",
        avatarUrl: null,
        provider: "github",
        providerUserId: "gh_default",
      });

      const result = await controller.add(
        "org_acme",
        { user_id: "user_default" },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.role, "viewer");
    });

    it("无效 role 抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.add("org_acme", { user_id: "u1", role: "superadmin" }, mockRequest()),
        NotFoundException
      );
    });

    it("email 对应的用户不存在时抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.add("org_acme", { email: "nobody@acme.com" }, mockRequest()),
        NotFoundException
      );
    });

    it("缺少 user_id 和 email 时抛出 NotFoundException", async () => {
      await assert.rejects(
        () => controller.add("org_acme", {}, mockRequest()),
        NotFoundException
      );
    });

    it("非 owner 无法分配 owner 角色", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      store.users.push({
        id: "user_viewer",
        email: "viewer@acme.com",
        name: "Viewer",
        avatarUrl: null,
        provider: "github",
        providerUserId: "gh_viewer",
      });
      store.organizationMembers.push({
        id: "member_viewer",
        organizationId: "org_acme",
        userId: "user_viewer",
        role: "viewer",
        userEmail: "viewer@acme.com",
        userName: "Viewer",
        userAvatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      store.users.push({
        id: "user_new2",
        email: "new2@acme.com",
        name: "New2",
        avatarUrl: null,
        provider: "github",
        providerUserId: "gh_new2",
      });

      await assert.rejects(
        () =>
          controller.add(
            "org_acme",
            { user_id: "user_new2", role: "owner" },
            mockRequest({ "x-shipguard-user-id": "user_viewer" })
          ),
        ForbiddenException
      );
    });
  });

  // ─── updateRole ──────────────────────────────────────────────────────
  describe("updateRole (PATCH /api/v1/orgs/:orgId/members/:memberId)", () => {
    it("更新成员角色成功", async () => {
      seedOrgWithMembers();
      const result = await controller.updateRole(
        "org_acme",
        "member_2",
        { role: "admin" },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, "member_2");
      assert.equal(body.data.role, "admin");
      assert.ok(typeof body.data.updated_at === "string");
    });

    it("成员不存在抛出 NotFoundException", async () => {
      seedOrgWithMembers();
      await assert.rejects(
        () => controller.updateRole("org_acme", "member_missing", { role: "viewer" }, mockRequest()),
        NotFoundException
      );
    });

    it("无效 role 抛出 NotFoundException", async () => {
      seedOrgWithMembers();
      await assert.rejects(
        () => controller.updateRole("org_acme", "member_1", { role: "bogus" }, mockRequest()),
        NotFoundException
      );
    });

    it("不能修改自己的角色", async () => {
      seedOrgWithMembers();
      await assert.rejects(
        () =>
          controller.updateRole(
            "org_acme",
            "member_1",
            { role: "admin" },
            mockRequest({ "x-shipguard-user-id": "user_alice" })
          ),
        ForbiddenException
      );
    });

    it("不能移除最后一个 owner", async () => {
      seedOrgWithMembers();
      // member_1 是唯一 owner，尝试降级
      await assert.rejects(
        () =>
          controller.updateRole(
            "org_acme",
            "member_1",
            { role: "viewer" },
            mockRequest({ "x-shipguard-user-id": "user_bob" })
          ),
        ForbiddenException
      );
    });

    it("非 owner 不能分配 owner 角色", async () => {
      seedOrgWithMembers();
      // bob 是 viewer，尝试把另一个成员提升成 owner
      // 需要 bob 是当前用户
      await assert.rejects(
        () =>
          controller.updateRole(
            "org_acme",
            "member_1",
            { role: "owner" },
            mockRequest({ "x-shipguard-user-id": "user_bob" })
          ),
        ForbiddenException
      );
    });
  });

  // ─── remove ──────────────────────────────────────────────────────────
  describe("remove (DELETE /api/v1/orgs/:orgId/members/:memberId)", () => {
    it("移除成员成功", async () => {
      seedOrgWithMembers();
      const result = await controller.remove("org_acme", "member_2", mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.removed, true);
      // 验证 store 中已移除
      const remaining = store.organizationMembers.filter((m) => m.organizationId === "org_acme");
      assert.equal(remaining.length, 1);
    });

    it("成员不存在抛出 NotFoundException", async () => {
      seedOrgWithMembers();
      await assert.rejects(
        () => controller.remove("org_acme", "member_missing", mockRequest()),
        NotFoundException
      );
    });

    it("不能移除自己", async () => {
      seedOrgWithMembers();
      await assert.rejects(
        () =>
          controller.remove(
            "org_acme",
            "member_1",
            mockRequest({ "x-shipguard-user-id": "user_alice" })
          ),
        ForbiddenException
      );
    });

    it("不能移除最后一个 owner", async () => {
      seedOrgWithMembers();
      await assert.rejects(
        () => controller.remove("org_acme", "member_1", mockRequest()),
        ForbiddenException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("list requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        MembersController.prototype.list
      );
      assert.equal(permissions, "report:read");
    });

    it("add requires member:invite", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        MembersController.prototype.add
      );
      assert.equal(permissions, "member:invite");
    });

    it("updateRole requires member:role", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        MembersController.prototype.updateRole
      );
      assert.equal(permissions, "member:role");
    });

    it("remove requires member:remove", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        MembersController.prototype.remove
      );
      assert.equal(permissions, "member:remove");
    });
  });
});
