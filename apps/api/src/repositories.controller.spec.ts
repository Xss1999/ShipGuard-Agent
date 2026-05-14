import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException, BadRequestException } from "@nestjs/common";
import { Request } from "express";
import { Reflector } from "@nestjs/core";
import { RepositoriesController } from "./repositories.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

/** 创建最简的 Express Request mock */
function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("RepositoriesController", () => {
  let controller: RepositoriesController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RepositoriesController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<RepositoriesController>(RepositoriesController);
  });

  function seedOrgAndRepo() {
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
      settings: {},
    });
  }

  // ─── list ────────────────────────────────────────────────────────────
  describe("list (GET /api/v1/orgs/:orgId/repositories)", () => {
    it("returns repositories for an existing organization", async () => {
      seedOrgAndRepo();
      const result = (await controller.list("org_acme", {}, mockRequest())) as {
        data: { items: Array<Record<string, unknown>>; has_more: boolean };
        meta: { request_id: string };
      };

      assert.equal(result.data.items.length, 1);
      assert.equal(result.data.items[0].id, "repo_1001");
      assert.equal(result.data.items[0].provider, "github");
      assert.equal(result.data.items[0].name, "billing-service");
      assert.equal(result.data.has_more, false);
      assert.equal(typeof result.meta.request_id, "string");
    });

    it("returns empty items for an organization with no repositories", async () => {
      store.organizations.push({ id: "org_empty", name: "empty", slug: "empty" });
      const result = (await controller.list("org_empty", {}, mockRequest())) as {
        data: { items: unknown[] };
      };
      assert.equal(result.data.items.length, 0);
    });

    it("respects limit query parameter", async () => {
      seedOrgAndRepo();
      const result = (await controller.list("org_acme", { limit: "1" }, mockRequest())) as {
        data: { items: unknown[] };
      };
      assert.equal(result.data.items.length, 1);
    });
  });

  // ─── getSettings ─────────────────────────────────────────────────────
  describe("getSettings (GET /api/v1/repositories/:repoId/settings)", () => {
    it("returns normalized settings for an existing repository", async () => {
      seedOrgAndRepo();
      const result = (await controller.getSettings("repo_1001", mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.ruleset_version, "template_rules_v1");
      assert.equal(result.data.auto_analyze_pr, true);
      assert.equal(result.data.publish_pr_comment, false);
      assert.ok(result.data.enabled_template_rules);
    });

    it("throws NotFoundException for a missing repository", async () => {
      await assert.rejects(
        () => controller.getSettings("repo_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── updateSettings ──────────────────────────────────────────────────
  describe("updateSettings (PATCH /api/v1/repositories/:repoId/settings)", () => {
    it("updates valid settings", async () => {
      seedOrgAndRepo();
      const body = {
        enabled_template_rules: { migration_rollback_required: false },
      };
      const result = (await controller.updateSettings("repo_1001", body, mockRequest())) as {
        data: { enabled_template_rules: Record<string, boolean>; [key: string]: unknown };
      };
      assert.equal(result.data.enabled_template_rules.migration_rollback_required, false);
      // 验证 store 中的 settings 被更新
      const repo = store.repositories.find((r) => r.id === "repo_1001");
      assert.ok(repo);
      const settings = repo.settings as Record<string, unknown>;
      assert.equal(
        (settings.enabled_template_rules as Record<string, boolean>).migration_rollback_required,
        false
      );
    });

    it("throws NotFoundException for a missing repository", async () => {
      await assert.rejects(
        () => controller.updateSettings("repo_missing", {}, mockRequest()),
        NotFoundException
      );
    });

    it("throws BadRequestException for invalid settings", async () => {
      seedOrgAndRepo();
      // publish_pr_comment 在 Sprint 7 不允许为 true
      await assert.rejects(
        () => controller.updateSettings("repo_1001", { publish_pr_comment: true }, mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── listRules ───────────────────────────────────────────────────────
  describe("listRules (GET /api/v1/repositories/:repoId/rules)", () => {
    it("returns template rules for a repository", async () => {
      seedOrgAndRepo();
      const result = (await controller.listRules("repo_1001", mockRequest())) as {
        data: Array<{ id: string; enabled: boolean; source: string }>;
      };
      const rules = result.data;
      assert.ok(rules.length > 0);
      // 验证包含已知的内置规则
      const migrationRule = rules.find((r) => r.id === "migration_rollback_required");
      assert.ok(migrationRule);
      assert.equal(migrationRule.source, "builtin");
    });

    it("throws NotFoundException for a missing repository", async () => {
      await assert.rejects(
        () => controller.listRules("repo_missing", mockRequest()),
        NotFoundException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("list requires repo:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        RepositoriesController.prototype.list
      );
      assert.equal(permissions, "repo:read");
    });

    it("getSettings requires repo:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        RepositoriesController.prototype.getSettings
      );
      assert.equal(permissions, "repo:read");
    });

    it("updateSettings requires repo:write", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        RepositoriesController.prototype.updateSettings
      );
      assert.equal(permissions, "repo:write");
    });

    it("listRules requires repo:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        RepositoriesController.prototype.listRules
      );
      assert.equal(permissions, "repo:read");
    });
  });
});
