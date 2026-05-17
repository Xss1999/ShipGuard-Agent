import { Controller, Get, Inject, Req } from "@nestjs/common";
import { Request } from "express";
import { ANALYSIS_QUEUE_NAME, PLAN_ANALYSIS_QUEUE_NAME, AGENT_TASK_QUEUE_NAME } from "@shipguard/shared";
import { Queue } from "bullmq";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { apiOk } from "./common/api-response";
import { PrismaService } from "./persistence/prisma/prisma.service";
import { shouldUseInMemoryQueues } from "./queues/queue-driver";
import { redisOptionsFromUrl } from "./queues/redis-options";

/** 应用启动时间，用于计算 uptime */
const STARTED_AT = Date.now();

/** 从 package.json 或环境变量读取版本号 */
const APP_VERSION: string = (() => {
  // 优先使用环境变量（容器部署时注入）
  if (process.env.APP_VERSION) return process.env.APP_VERSION;
  // 回退到读取 package.json（dist/ → api/ → package.json）
  try {
    const pkgPath = resolve(__dirname, "../package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
    return pkg.version ?? "unknown";
  } catch {
    return process.env.npm_package_version ?? "unknown";
  }
})();

@Controller()
export class HealthController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService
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
    // DB 连通性 — 使用简单 SELECT 1，不依赖业务方法
    let dbStatus = "ok";
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbStatus = "error";
    }

    // Redis 连通性 + 队列深度
    let redisStatus = "ok";
    let queues = { analysis: -1, plan_analysis: -1, agent_task: -1 };
    if (shouldUseInMemoryQueues()) {
      redisStatus = "disabled";
      queues = { analysis: 0, plan_analysis: 0, agent_task: 0 };
    } else {
      try {
        const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0";
        const connection = redisOptionsFromUrl(redisUrl);

        const [analysisQ, planQ, agentQ] = await Promise.all([
          this.getQueueWaitingCount(ANALYSIS_QUEUE_NAME, connection),
          this.getQueueWaitingCount(PLAN_ANALYSIS_QUEUE_NAME, connection),
          this.getQueueWaitingCount(AGENT_TASK_QUEUE_NAME, connection)
        ]);

        queues = { analysis: analysisQ, plan_analysis: planQ, agent_task: agentQ };
      } catch {
        redisStatus = "error";
      }
    }

    const uptimeSeconds = Math.floor((Date.now() - STARTED_AT) / 1000);

    // 内存使用情况
    const memUsage = process.memoryUsage();

    const result = {
      api: "ok" as const,
      db: dbStatus,
      redis: redisStatus,
      queues,
      memory: {
        rss_bytes: memUsage.rss,
        heap_used_bytes: memUsage.heapUsed,
        heap_total_bytes: memUsage.heapTotal,
        external_bytes: memUsage.external
      },
      uptime_seconds: uptimeSeconds,
      node_env: process.env.NODE_ENV ?? "unknown",
      version: APP_VERSION,
      timestamp: new Date().toISOString()
    };

    const redisHealthy = redisStatus === "ok" || redisStatus === "disabled";
    const overallStatus = dbStatus === "ok" && redisHealthy ? "ok" : "degraded";

    return apiOk(
      { status: overallStatus, ...result },
      request
    );
  }

  /** 获取 BullMQ Queue 的 waiting 数量，用完即关闭连接 */
  private async getQueueWaitingCount(
    queueName: string,
    connection: ReturnType<typeof redisOptionsFromUrl>
  ): Promise<number> {
    const queue = new Queue(queueName, { connection });
    try {
      const counts = await queue.getJobCounts("waiting", "delayed", "prioritized");
      return counts.waiting + counts.delayed + (counts.prioritized ?? 0);
    } finally {
      await queue.close();
    }
  }
}
