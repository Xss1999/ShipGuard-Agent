import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { Request } from "express";
import { OrganizationsController } from "./organizations.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("OrganizationsController", () => {
  let controller: OrganizationsController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrganizationsController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<OrganizationsController>(OrganizationsController);
  });

  function seedOrgsAndUsers() {
    store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
    store.organizations.push({ id: "org_beta", name: "beta", slug: "beta" });
    store.users.push({ id: "user_github_100", email: "owner@test.com", name: "Owner", avatarUrl: null, provider: "github", providerUserId: "100" });
    store.users.push({ id: "user_github_200", email: "viewer@test.com", name: "Viewer", avatarUrl: null, provider: "github", providerUserId: "200" });
    store.organizationMembers.push(
      { id: "member_org_acme_user_github_100", organizationId: "org_acme", userId: "user_github_100", role: "owner", userEmail: "owner@test.com", userName: "Owner", userAvatarUrl: null, createdAt: new Date(), updatedAt: new Date() },
      { id: "member_org_acme_user_github_200", organizationId: "org_acme", userId: "user_github_200", role: "viewer", userEmail: "viewer@test.com", userName: "Viewer", userAvatarUrl: null, createdAt: new Date(), updatedAt: new Date() },
      { id: "member_org_beta_user_github_100", organizationId: "org_beta", userId: "user_github_100", role: "admin", userEmail: "owner@test.com", userName: "Owner", userAvatarUrl: null, createdAt: new Date(), updatedAt: new Date() }
    );
  }

  // ─── list ────────────────────────────────────────────────────────────
  describe("list (GET /api/v1/organizations)", () => {
    it("returns all organizations with admin role when no userId header", async () => {
      seedOrgsAndUsers();
      const result = (await controller.list(mockRequest())) as {
        data: Array<Record<string, unknown>>;
        meta: { request_id: string };
      };
      assert.equal(result.data.length, 2);
      assert.equal(result.data[0].role, "admin");
      assert.equal(result.data[1].role, "admin");
      assert.equal(result.data[0].name, "acme");
      assert.equal(typeof result.meta.request_id, "string");
    });

    it("returns user-scoped organizations with real roles when userId header present", async () => {
      seedOrgsAndUsers();
      const result = await controller.list(mockRequest({ "x-shipguard-user-id": "user_github_100" }));

      const body = result as { data: Array<Record<string, unknown>> };
      assert.equal(body.data.length, 2);
      const acmeOrg = body.data.find((org) => org.slug === "acme");
      assert.ok(acmeOrg);
      assert.equal(acmeOrg.role, "owner");
      const betaOrg = body.data.find((org) => org.slug === "beta");
      assert.ok(betaOrg);
      assert.equal(betaOrg.role, "admin");
    });

    it("returns user-scoped with viewer role", async () => {
      seedOrgsAndUsers();
      const result = await controller.list(mockRequest({ "x-shipguard-user-id": "user_github_200" }));

      const body = result as { data: Array<Record<string, unknown>> };
      assert.equal(body.data.length, 1);
      assert.equal(body.data[0].role, "viewer");
    });

    it("returns empty list for user not in any org", async () => {
      seedOrgsAndUsers();
      const result = await controller.list(mockRequest({ "x-shipguard-user-id": "user_github_999" }));

      const body = result as { data: unknown[] };
      assert.equal(body.data.length, 0);
    });

    it("returns empty list when no organizations exist", async () => {
      const result = await controller.list(mockRequest());
      const body = result as { data: unknown[] };
      assert.equal(body.data.length, 0);
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("list has NO RequirePermission (public endpoint)", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        OrganizationsController.prototype.list
      );
      assert.equal(permissions, undefined);
    });
  });
});
