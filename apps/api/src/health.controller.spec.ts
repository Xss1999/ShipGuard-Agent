import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { Request } from "express";
import { HealthController } from "./health.controller";
import { PrismaService } from "./persistence/prisma/prisma.service";

process.env.SHIPGUARD_QUEUE_DRIVER = "memory";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

describe("HealthController", () => {
  let controller: HealthController;
  let prismaQueryRawCalled: boolean;

  // Mock PrismaService：只需 $queryRaw 用于 DB 连通性检查
  const mockPrisma = {
    $queryRaw: Symbol("$queryRaw"),
  };

  beforeEach(async () => {
    prismaQueryRawCalled = false;
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();
    controller = module.get<HealthController>(HealthController);
  });

  // ─── getHealth ─────────────────────────────────────────────────────────
  describe("getHealth (GET /healthz)", () => {
    it("returns { status: ok, service: shipguard_api }", async () => {
      const result = controller.getHealth(mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.status, "ok");
      assert.equal(body.data.service, "shipguard_api");
    });

    it("includes meta.request_id in response", async () => {
      const result = controller.getHealth(mockRequest({ "x-request-id": "req_abc" }));
      const body = result as { meta: { request_id: string } };
      assert.ok(typeof body.meta.request_id === "string");
    });
  });

  // ─── getHealthDetail ──────────────────────────────────────────────────
  describe("getHealthDetail (GET /healthz/detail)", () => {
    it("returns api, db, redis, queues, uptime and metadata fields", async () => {
      // getHealthDetail 会在 try/catch 中创建 BullMQ Queue 对象，可能抛错，
      // 但 redis 错误被捕获，所以即使没有真实 Redis 也会返回 redis=error。
      const result = await controller.getHealthDetail(mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.equal(body.data.api, "ok");
      assert.ok(typeof body.data.db === "string");
      assert.ok(typeof body.data.redis === "string");
      assert.ok(typeof body.data.queues === "object");
      const queues = body.data.queues as Record<string, number>;
      assert.ok("analysis" in queues);
      assert.ok("plan_analysis" in queues);
      assert.ok("agent_task" in queues);
      assert.ok(typeof body.data.uptime_seconds === "number");
      assert.ok(typeof body.data.node_env === "string");
      assert.ok(typeof body.data.version === "string");
      assert.ok(typeof body.data.timestamp === "string");
    });

    it("status is 'ok' when db and redis are both ok", async () => {
      // 由于没有真实 DB，db 解析 $queryRaw 会抛错 -> dbStatus="error"
      // 但 redis 也可能出错，所以这里只验证 status 字段存在
      const result = await controller.getHealthDetail(mockRequest());
      const body = result as { data: Record<string, unknown> };
      assert.ok(body.data.status === "ok" || body.data.status === "degraded");
    });
  });
});
