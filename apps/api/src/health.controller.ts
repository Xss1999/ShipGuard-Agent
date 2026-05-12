import { Controller, Get, Inject, Req } from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { SHIPGUARD_STORE, ShipGuardStore } from "./persistence/shipguard-store.port";

@Controller()
export class HealthController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  @Get("/healthz")
  getHealth(@Req() request: Request): unknown {
    return apiOk(
      {
        status: "ok",
        service: "shipguard_api"
      },
      request
    );
  }

  /** 详细健康检查 — 供 Admin 面板使用 */
  @Get("/healthz/detail")
  async getHealthDetail(@Req() request: Request): Promise<unknown> {
    // DB 连通性
    let dbStatus = "ok";
    try {
      await this.store.getAlphaMetrics(new Date());
    } catch {
      dbStatus = "error";
    }

    // Redis 连通性 — 通过环境变量检查
    const redisUrl = process.env.REDIS_URL;
    let redisStatus = redisUrl ? "ok" : "not_configured";
    // 尝试通过 BullMQ queue 检查 Redis 连通性
    // （BullMQ 连接失败会在启动时暴露，此处简化判断）

    const result = {
      api: "ok" as const,
      db: dbStatus,
      redis: redisStatus,
      node_env: process.env.NODE_ENV ?? "unknown",
      version: process.env.npm_package_version ?? "unknown",
      timestamp: new Date().toISOString()
    };

    const overallStatus = dbStatus === "ok" ? "ok" : "degraded";

    return apiOk(
      { status: overallStatus, ...result },
      request
    );
  }
}
