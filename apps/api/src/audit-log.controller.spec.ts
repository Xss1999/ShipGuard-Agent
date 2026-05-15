import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { Request, Response } from "express";
import { AuditLogController } from "./audit-log.controller";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { REQUIRE_PERMISSION_KEY } from "./authz/rbac.guard";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

function mockResponse(): Partial<Response> {
  const headers: Record<string, string> = {};
  let body = "";
  return {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
    send: (data: string) => {
      body = data;
    },
    getBody: () => body,
    getHeaders: () => headers,
  } as any;
}

describe("AuditLogController", () => {
  let controller: AuditLogController;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuditLogController],
      providers: [
        { provide: SHIPGUARD_STORE, useValue: store },
      ],
    }).compile();
    controller = module.get<AuditLogController>(AuditLogController);
  });

  function seedAuditLogs() {
    store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
    store.auditLogs.push(
      {
        organizationId: "org_acme",
        actorUserId: "user_100",
        actorType: "user",
        action: "repo.create",
        resourceType: "repository",
        resourceId: "repo_1001",
        metadata: { name: "test-repo" },
        createdAt: new Date("2026-05-01T10:00:00Z"),
      } as any,
      {
        organizationId: "org_acme",
        actorUserId: "user_200",
        actorType: "user",
        action: "repo.delete",
        resourceType: "repository",
        resourceId: "repo_1002",
        metadata: {},
        createdAt: new Date("2026-05-02T10:00:00Z"),
      } as any
    );
  }

  // ─── list ────────────────────────────────────────────────────────────
  describe("list (GET /api/v1/orgs/:orgId/audit-logs)", () => {
    it("returns audit logs for an organization", async () => {
      seedAuditLogs();
      const result = (await controller.list("org_acme", undefined, undefined, undefined, undefined, mockRequest())) as {
        data: { items: any[]; has_more: boolean; next_cursor: string | null };
      };
      assert.equal(result.data.items.length, 2);
      // 审计日志按 createdAt 降序排列（最新在前）
      assert.equal(result.data.items[0].action, "repo.delete");
      assert.equal(result.data.items[1].action, "repo.create");
    });

    it("filters by action", async () => {
      seedAuditLogs();
      const result = (await controller.list("org_acme", "repo.create", undefined, undefined, undefined, mockRequest())) as {
        data: { items: any[] };
      };
      assert.equal(result.data.items.length, 1);
      assert.equal(result.data.items[0].action, "repo.create");
    });

    it("filters by resource_type", async () => {
      seedAuditLogs();
      const result = (await controller.list("org_acme", undefined, "repository", undefined, undefined, mockRequest())) as {
        data: { items: any[] };
      };
      assert.equal(result.data.items.length, 2);
    });

    it("respects limit parameter", async () => {
      seedAuditLogs();
      const result = (await controller.list("org_acme", undefined, undefined, "1", undefined, mockRequest())) as {
        data: { items: any[] };
      };
      assert.equal(result.data.items.length, 1);
    });

    it("returns empty items for org with no audit logs", async () => {
      store.organizations.push({ id: "org_empty", name: "empty", slug: "empty" });
      const result = (await controller.list("org_empty", undefined, undefined, undefined, undefined, mockRequest())) as {
        data: { items: any[] };
      };
      assert.equal(result.data.items.length, 0);
    });
  });

  // ─── export ──────────────────────────────────────────────────────────
  describe("export (GET /api/v1/orgs/:orgId/audit-logs/export)", () => {
    it("exports audit logs as CSV with BOM", async () => {
      seedAuditLogs();
      const res = mockResponse();
      // We need @Res() injection which uses res.send() - the controller uses @Res()
      // The export method returns void and uses response.send()
      await controller.export("org_acme", res as Response, undefined, undefined);

      const body = (res as any).getBody();
      // CSV should start with BOM
      assert.ok(body.startsWith("\uFEFF"));
      // Should contain header
      assert.ok(body.includes("id,created_at,actor_type,actor_user_id,action,resource_type,resource_id"));
      // Should contain data
      assert.ok(body.includes("repo.create"));
      assert.ok(body.includes("repo.delete"));
    });

    it("exports CSV with only header for empty logs", async () => {
      store.organizations.push({ id: "org_acme", name: "acme", slug: "acme" });
      const res = mockResponse();
      await controller.export("org_acme", res as Response, undefined, undefined);

      const body = (res as any).getBody();
      assert.ok(body.startsWith("\uFEFF"));
      assert.ok(body.includes("id,created_at"));
      // No data rows, just header
      const lines = body.split("\n");
      assert.equal(lines.length, 2); // header line + trailing newline
    });

    it("sets correct Content-Type and Content-Disposition headers", async () => {
      seedAuditLogs();
      const res = mockResponse();
      await controller.export("org_acme", res as Response, undefined, undefined);

      const headers = (res as any).getHeaders();
      assert.equal(headers["Content-Type"], "text/csv; charset=utf-8");
      assert.ok(headers["Content-Disposition"].includes("audit-logs-org_acme.csv"));
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("list requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AuditLogController.prototype.list
      );
      assert.equal(permissions, "report:read");
    });

    it("export requires report:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AuditLogController.prototype.export
      );
      assert.equal(permissions, "report:read");
    });
  });
});
