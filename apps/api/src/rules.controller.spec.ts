import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException, BadRequestException, ForbiddenException } from "@nestjs/common";
import { Request } from "express";
import { RulesController } from "./rules.controller";
import { RuleCandidateBatchScannerService } from "./rule-candidate-batch-scanner.service";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers }, query: {} } as unknown as Request;
}

function mockRequestWithUserId(userId: string): Request {
  return { headers: { "x-shipguard-user-id": userId }, query: {} } as unknown as Request;
}

/** RuleCandidateBatchScannerService 桩 */
const mockBatchScanner: RuleCandidateBatchScannerService = {
  scanOrganization: async () => 0,
} as unknown as RuleCandidateBatchScannerService;

describe("RulesController", () => {
  let controller: RulesController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RulesController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
        { provide: RuleCandidateBatchScannerService, useValue: mockBatchScanner },
      ],
    }).compile();
    controller = module.get<RulesController>(RulesController);
  });

  function seedOrgAndMembers() {
    store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
    store.users.push({ id: "user_github_100", email: "owner@test.com", name: "Owner", avatarUrl: null, provider: "github", providerUserId: "100" });
    store.organizationMembers.push({
      id: "member_org_acme_user_github_100",
      organizationId: "org_acme",
      userId: "user_github_100",
      role: "owner",
      userEmail: "owner@test.com",
      userName: "Owner",
      userAvatarUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  // ─── list (org-level) ────────────────────────────────────────────────
  describe("list (GET /api/v1/orgs/:orgId/rules)", () => {
    it("returns empty rules list for an organization with no rules", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      const result = await controller.list("org_acme", mockRequest());
      const body = result as { data: unknown[] };
      assert.equal(body.data.length, 0);
    });

    it("returns rules for an organization", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      seedOrgAndMembers();
      await controller.create("org_acme", {
        name: "Test Rule",
        description: "Test desc",
        content: "Test content",
        severity: "high",
      }, mockRequestWithUserId("user_github_100"));

      const result = await controller.list("org_acme", mockRequest());
      const body = result as { data: Array<Record<string, unknown>> };
      assert.equal(body.data.length, 1);
      assert.equal(body.data[0].name, "Test Rule");
      assert.equal(body.data[0].severity, "high");
    });
  });

  // ─── create ──────────────────────────────────────────────────────────
  describe("create (POST /api/v1/orgs/:orgId/rules)", () => {
    beforeEach(() => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      seedOrgAndMembers();
    });

    it("creates a new rule successfully", async () => {
      const result = await controller.create("org_acme", {
        name: "Payment idempotency",
        description: "Payment changes must include idempotency tests",
        content: "Payment-related changes must include idempotency tests",
        severity: "high",
      }, mockRequestWithUserId("user_github_100"));

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.name, "Payment idempotency");
      assert.equal(body.data.severity, "high");
      assert.equal(body.data.current_version, 1);
      assert.equal(body.data.enabled, true);
      assert.equal(typeof body.data.id, "string");
      assert.ok((body.data.id as string).startsWith("rule_"));
    });

    it("throws BadRequestException when name is missing", async () => {
      await assert.rejects(
        () => controller.create("org_acme", { name: "", description: "desc", content: "content" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws BadRequestException when description is missing", async () => {
      await assert.rejects(
        () => controller.create("org_acme", { name: "rule", description: "", content: "content" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws BadRequestException when content is missing", async () => {
      await assert.rejects(
        () => controller.create("org_acme", { name: "rule", description: "desc", content: "" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws BadRequestException for invalid severity", async () => {
      await assert.rejects(
        () => controller.create("org_acme", { name: "rule", description: "desc", content: "content", severity: "extreme" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws BadRequestException for invalid rule_type", async () => {
      await assert.rejects(
        () => controller.create("org_acme", { name: "rule", description: "desc", content: "content", rule_type: "invalid_type" }, mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── get（单条规则） ─────────────────────────────────────────────────
  describe("get (GET /api/v1/rules/:ruleId)", () => {
    let ruleId: string;

    beforeEach(async () => {
      seedOrgAndMembers();
      const created = await controller.create("org_acme", {
        name: "Test Rule",
        description: "desc",
        content: "content",
      }, mockRequestWithUserId("user_github_100"));
      ruleId = (created as { data: { id: string } }).data.id;
    });

    it("returns a single rule by ID", async () => {
      const result = await controller.get(ruleId, mockRequestWithUserId("user_github_100"));
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.id, ruleId);
      assert.equal(body.data.name, "Test Rule");
    });

    it("throws ForbiddenException when user identity is missing", async () => {
      await assert.rejects(
        () => controller.get(ruleId, mockRequest()),
        ForbiddenException
      );
    });

    it("throws NotFoundException for a missing rule", async () => {
      await assert.rejects(
        () => controller.get("rule_missing", mockRequestWithUserId("user_github_100")),
        NotFoundException
      );
    });

    it("throws ForbiddenException for non-members", async () => {
      await assert.rejects(
        () => controller.get(ruleId, mockRequestWithUserId("user_github_999")),
        ForbiddenException
      );
    });
  });

  // ─── update ──────────────────────────────────────────────────────────
  describe("update (PATCH /api/v1/rules/:ruleId)", () => {
    let ruleId: string;

    beforeEach(async () => {
      seedOrgAndMembers();
      const created = await controller.create("org_acme", {
        name: "Test Rule",
        description: "desc",
        content: "v1 content",
      }, mockRequestWithUserId("user_github_100"));
      ruleId = (created as { data: { id: string } }).data.id;
    });

    it("updates rule content and increments version", async () => {
      const result = await controller.update(ruleId, {
        content: "v2 content",
        severity: "critical",
      }, mockRequestWithUserId("user_github_100"));

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.current_version, 2);
      assert.equal(body.data.latest_content, "v2 content");
      assert.equal(body.data.severity, "critical");
    });

    it("throws ForbiddenException when user identity is missing", async () => {
      await assert.rejects(
        () => controller.update(ruleId, { content: "new" }, mockRequest()),
        ForbiddenException
      );
    });

    it("throws NotFoundException for a missing rule", async () => {
      await assert.rejects(
        () => controller.update("rule_missing", { content: "new" }, mockRequestWithUserId("user_github_100")),
        NotFoundException
      );
    });

    it("throws ForbiddenException for non-members", async () => {
      await assert.rejects(
        () => controller.update(ruleId, { content: "new" }, mockRequestWithUserId("user_github_999")),
        ForbiddenException
      );
    });

    it("throws BadRequestException for invalid severity in update", async () => {
      await assert.rejects(
        () => controller.update(ruleId, { severity: "extreme" }, mockRequestWithUserId("user_github_100")),
        BadRequestException
      );
    });
  });

  // ─── testRule ────────────────────────────────────────────────────────
  describe("testRule (POST /api/v1/rules/:ruleId/test)", () => {
    let ruleId: string;

    beforeEach(async () => {
      seedOrgAndMembers();
      const created = await controller.create("org_acme", {
        name: "Test Rule",
        description: "desc",
        content: "Payment, billing, invoice",
        scope: { path_patterns: ["services/billing/**"] },
      }, mockRequestWithUserId("user_github_100"));
      ruleId = (created as { data: { id: string } }).data.id;
    });

    it("tests a rule against file paths", async () => {
      const result = await controller.testRule(ruleId, {
        file_paths: ["services/billing/invoice.ts", "src/app.ts"],
        diff: "Add payment processing",
      }, mockRequestWithUserId("user_github_100"));

      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.rule_id, ruleId);
      assert.equal(body.data.total_files_tested, 2);
      const matchedFiles = body.data.matched_files as string[];
      assert.ok(matchedFiles.includes("services/billing/invoice.ts"));
      const keywordMatches = body.data.keyword_matches as string[];
      assert.ok(keywordMatches.includes("Payment"));
    });

    it("throws ForbiddenException without user identity", async () => {
      await assert.rejects(
        () => controller.testRule(ruleId, { file_paths: [] }, mockRequest()),
        ForbiddenException
      );
    });

    it("throws NotFoundException for missing rule", async () => {
      await assert.rejects(
        () => controller.testRule("rule_missing", { file_paths: [] }, mockRequestWithUserId("user_github_100")),
        NotFoundException
      );
    });

    it("throws ForbiddenException for non-members", async () => {
      await assert.rejects(
        () => controller.testRule(ruleId, { file_paths: [] }, mockRequestWithUserId("user_github_999")),
        ForbiddenException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("list requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        RulesController.prototype.list
      );
      assert.equal(permissions, "report:read");
    });

    it("create requires repo:rules", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        RulesController.prototype.create
      );
      assert.equal(permissions, "repo:rules");
    });
  });
});
