import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { Request } from "express";
import { UsersController } from "./users.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("UsersController", () => {
  let controller: UsersController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<UsersController>(UsersController);
  });

  // ─── upsertUser ─────────────────────────────────────────────────────
  describe("upsertUser (POST /api/v1/users/upsert)", () => {
    it("创建新用户并返回用户信息", async () => {
      const result = await controller.upsertUser(
        {
          provider: "github",
          provider_user_id: "gh_12345",
          email: "alice@example.com",
          name: "Alice",
        },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.email, "alice@example.com");
      assert.equal(body.data.name, "Alice");
      assert.equal(body.data.provider, "github");
      assert.equal(body.data.provider_user_id, "gh_12345");
      assert.ok(typeof body.data.id === "string");
      assert.ok(body.data.id.startsWith("user_"));
    });

    it("同名 provider+provider_user_id 的第二次调用返回已有用户并更新字段", async () => {
      // 第一次
      await controller.upsertUser(
        { provider: "github", provider_user_id: "gh_42", email: "old@example.com" },
        mockRequest()
      );
      // 第二次，email 变了
      const result = await controller.upsertUser(
        { provider: "github", provider_user_id: "gh_42", email: "new@example.com", name: "Bob" },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.email, "new@example.com");
      assert.equal(body.data.name, "Bob");
      // id 不变
      assert.equal(body.data.id, "user_github_gh_42");
    });

    it("upsert 时自动将用户加入已有组织的 viewer 角色", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });

      await controller.upsertUser(
        { provider: "github", provider_user_id: "gh_99", email: "newbie@example.com" },
        mockRequest()
      );

      const members = store.organizationMembers.filter((m) => m.organizationId === "org_acme");
      assert.equal(members.length, 1);
      assert.equal(members[0].userId, "user_github_gh_99");
      assert.equal(members[0].role, "viewer");
    });

    it("如果用户已是某组织成员则不重复添加", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      store.users.push({
        id: "user_github_gh_100",
        email: "veteran@example.com",
        name: "Vet",
        avatarUrl: null,
        provider: "github",
        providerUserId: "gh_100",
      });
      store.organizationMembers.push({
        id: "member_org_acme_user_github_gh_100",
        organizationId: "org_acme",
        userId: "user_github_gh_100",
        role: "admin",
        userEmail: "veteran@example.com",
        userName: "Vet",
        userAvatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await controller.upsertUser(
        { provider: "github", provider_user_id: "gh_100", email: "veteran@example.com" },
        mockRequest()
      );

      const members = store.organizationMembers.filter((m) => m.organizationId === "org_acme");
      assert.equal(members.length, 1);
    });

    it("可以接收 avatar_url 可选字段", async () => {
      const result = await controller.upsertUser(
        {
          provider: "github",
          provider_user_id: "gh_avatar",
          email: "avatar@example.com",
          avatar_url: "https://avatars.example/me.png",
        },
        mockRequest()
      );
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.avatar_url, "https://avatars.example/me.png");
    });
  });
});
