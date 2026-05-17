import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import { Request, Response } from "express";
import { ANALYSIS_QUEUE_NAME, PLAN_ANALYSIS_QUEUE_NAME, AGENT_TASK_QUEUE_NAME } from "@shipguard/shared";
import { Queue } from "bullmq";
import { PrismaService } from "./persistence/prisma/prisma.service";
import { shouldUseInMemoryQueues } from "./queues/queue-driver";
import { redisOptionsFromUrl } from "./queues/redis-options";
import { ObservabilityService } from "./observability/observability.service";
import { MetricsStore } from "./observability/metrics-store";

/** 应用启动时间 */
const STARTED_AT = Date.now();

/** 进程启动时的 CPU 时间（微秒） */
const CPU_START = process.cpuUsage();
const HR_START = process.hrtime.bigint();

/**
 * Prometheus exposition format metrics 端点。
 * 无外部依赖，原生输出 Prometheus text format。
 */
@Controller()
export class MetricsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ObservabilityService) private readonly observability: ObservabilityService,
    @Inject(MetricsStore) private readonly metricsStore: MetricsStore
  ) {}

  @Get("/metrics")
  async getMetrics(@Req() _req: Request, @Res() res: Response): Promise<void> {
    const lines: string[] = [];

    // --- 进程指标 ---
    const uptimeSeconds = (Date.now() - STARTED_AT) / 1000;
    lines.push(`# HELP process_uptime_seconds Process uptime in seconds`);
    lines.push(`# TYPE process_uptime_seconds gauge`);
    lines.push(`process_uptime_seconds ${uptimeSeconds.toFixed(2)}`);

    const memUsage = process.memoryUsage();
    lines.push(`# HELP process_memory_bytes Process memory usage in bytes`);
    lines.push(`# TYPE process_memory_bytes gauge`);
    lines.push(`process_memory_bytes{type="rss"} ${memUsage.rss}`);
    lines.push(`process_memory_bytes{type="heap_used"} ${memUsage.heapUsed}`);
    lines.push(`process_memory_bytes{type="heap_total"} ${memUsage.heapTotal}`);
    lines.push(`process_memory_bytes{type="external"} ${memUsage.external}`);

    // CPU 使用率（自启动以来的百分比）
    const cpuUsage = process.cpuUsage(CPU_START);
    const elapsedNs = Number(process.hrtime.bigint() - HR_START);
    const cpuUserPercent = (cpuUsage.user / 1000) / (elapsedNs / 1e6) * 100;
    const cpuSystemPercent = (cpuUsage.system / 1000) / (elapsedNs / 1e6) * 100;
    lines.push(`# HELP process_cpu_percent CPU usage percentage since startup`);
    lines.push(`# TYPE process_cpu_percent gauge`);
    lines.push(`process_cpu_percent{mode="user"} ${cpuUserPercent.toFixed(2)}`);
    lines.push(`process_cpu_percent{mode="system"} ${cpuSystemPercent.toFixed(2)}`);

    // Node.js 指标
    lines.push(`# HELP nodejs_active_handles Number of active libuv handles`);
    lines.push(`# TYPE nodejs_active_handles gauge`);
    lines.push(`nodejs_active_handles ${(process as any)._getActiveHandles?.()?.length ?? 0}`);

    lines.push(`# HELP nodejs_active_requests Number of active libuv requests`);
    lines.push(`# TYPE nodejs_active_requests gauge`);
    lines.push(`nodejs_active_requests ${(process as any)._getActiveRequests?.()?.length ?? 0}`);

    // --- 应用指标 ---

    // DB 连通性（1 = ok, 0 = error）
    let dbConnected = 1;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbConnected = 0;
    }
    lines.push(`# HELP shipguard_db_connected Database connectivity (1=ok, 0=error)`);
    lines.push(`# TYPE shipguard_db_connected gauge`);
    lines.push(`shipguard_db_connected ${dbConnected}`);

    // Redis 连通性 + 队列深度
    let redisConnected = 1;
    let analysisQueueDepth = -1;
    let planQueueDepth = -1;
    let agentQueueDepth = -1;

    if (shouldUseInMemoryQueues()) {
      redisConnected = 0;
      analysisQueueDepth = 0;
      planQueueDepth = 0;
      agentQueueDepth = 0;
    } else {
      try {
        const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0";
        const connection = redisOptionsFromUrl(redisUrl);

        [analysisQueueDepth, planQueueDepth, agentQueueDepth] = await Promise.all([
          this.getQueueWaitingCount(ANALYSIS_QUEUE_NAME, connection),
          this.getQueueWaitingCount(PLAN_ANALYSIS_QUEUE_NAME, connection),
          this.getQueueWaitingCount(AGENT_TASK_QUEUE_NAME, connection)
        ]);
      } catch {
        redisConnected = 0;
      }
    }

    lines.push(`# HELP shipguard_redis_connected Redis connectivity (1=ok, 0=error)`);
    lines.push(`# TYPE shipguard_redis_connected gauge`);
    lines.push(`shipguard_redis_connected ${redisConnected}`);

    lines.push(`# HELP shipguard_queue_depth Number of waiting jobs in queue`);
    lines.push(`# TYPE shipguard_queue_depth gauge`);
    lines.push(`shipguard_queue_depth{queue="analysis"} ${analysisQueueDepth}`);
    lines.push(`shipguard_queue_depth{queue="plan_analysis"} ${planQueueDepth}`);
    lines.push(`shipguard_queue_depth{queue="agent_task"} ${agentQueueDepth}`);

    // --- 业务指标 ---

    // shipguard_up — 服务运行状态
    lines.push(`# HELP shipguard_up ShipGuard API service is running (1=up)`);
    lines.push(`# TYPE shipguard_up gauge`);
    lines.push(`shipguard_up 1`);

    // shipguard_http_requests_total — 自进程启动以来的 HTTP 请求总数
    lines.push(`# HELP shipguard_http_requests_total Total number of HTTP requests since process start`);
    lines.push(`# TYPE shipguard_http_requests_total counter`);
    lines.push(`shipguard_http_requests_total ${this.metricsStore.httpRequestsTotal}`);

    // shipguard_analysis_jobs_total + 耗时直方图
    const analysisStats = await this.getAnalysisJobStats();
    lines.push(`# HELP shipguard_analysis_jobs_total Total number of analysis jobs by status`);
    lines.push(`# TYPE shipguard_analysis_jobs_total gauge`);
    for (const [status, count] of Object.entries(analysisStats.byStatus)) {
      lines.push(`shipguard_analysis_jobs_total{status="${status}"} ${count}`);
    }

    lines.push(`# HELP shipguard_analysis_jobs_duration_seconds Analysis job duration in seconds`);
    lines.push(`# TYPE shipguard_analysis_jobs_duration_seconds histogram`);
    const hist = this.metricsStore.getAnalysisJobHistogram();
    lines.push(`shipguard_analysis_jobs_duration_seconds_count ${hist.count}`);
    lines.push(`shipguard_analysis_jobs_duration_seconds_sum ${hist.sum.toFixed(4)}`);
    for (const [bound, count] of Object.entries(hist.buckets)) {
      lines.push(`shipguard_analysis_jobs_duration_seconds_bucket{le="${bound}"} ${count}`);
    }

    // --- 统计指标（从 DB 查询） ---
    try {
      const stats = await this.getDbStats();
      lines.push(`# HELP shipguard_reports_total Total number of analysis reports`);
      lines.push(`# TYPE shipguard_reports_total gauge`);
      lines.push(`shipguard_reports_total ${stats.totalReports}`);

      lines.push(`# HELP shipguard_repositories_total Total number of registered repositories`);
      lines.push(`# TYPE shipguard_repositories_total gauge`);
      lines.push(`shipguard_repositories_total ${stats.totalRepos}`);

      lines.push(`# HELP shipguard_organizations_total Total number of organizations`);
      lines.push(`# TYPE shipguard_organizations_total gauge`);
      lines.push(`shipguard_organizations_total ${stats.totalOrgs}`);
    } catch {
      // DB 查询失败时不阻塞 metrics 输出
    }

    // --- 可观测性配置状态 ---
    const health = this.observability.getHealth();
    lines.push(`# HELP shipguard_observability_configured Observability provider configured (1=yes, 0=no)`);
    lines.push(`# TYPE shipguard_observability_configured gauge`);
    lines.push(`shipguard_observability_configured{provider="prometheus"} ${health.prometheus ? 1 : 0}`);
    lines.push(`shipguard_observability_configured{provider="sentry"} ${health.sentry ? 1 : 0}`);

    // --- Sentry 错误计数器 ---
    const sentryErrors = this.observability.getSentryErrorCount();
    lines.push(`# HELP shipguard_sentry_errors_total Total errors captured by Sentry since process start`);
    lines.push(`# TYPE shipguard_sentry_errors_total counter`);
    lines.push(`shipguard_sentry_errors_total ${sentryErrors}`);

    res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    res.status(200).send(lines.join("\n") + "\n");
  }

  /** 获取 BullMQ Queue 的 waiting 数量 */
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

  /** 从 DB 获取业务统计 */
  private async getDbStats(): Promise<{
    totalReports: number;
    totalRepos: number;
    totalOrgs: number;
  }> {
    const [reports, repos, orgs] = await Promise.all([
      this.prisma.$queryRaw`SELECT COUNT(*)::int as count FROM analysis_reports`,
      this.prisma.$queryRaw`SELECT COUNT(*)::int as count FROM repositories`,
      this.prisma.$queryRaw`SELECT COUNT(*)::int as count FROM organizations`
    ]);
    return {
      totalReports: (reports as any)[0]?.count ?? 0,
      totalRepos: (repos as any)[0]?.count ?? 0,
      totalOrgs: (orgs as any)[0]?.count ?? 0
    };
  }

  /** 获取分析任务统计（按状态分组） */
  private async getAnalysisJobStats(): Promise<{
    byStatus: Record<string, number>;
  }> {
    try {
      const rows = await this.prisma.$queryRaw`
        SELECT status, COUNT(*)::int as count
        FROM analysis_jobs
        GROUP BY status
      ` as Array<{ status: string; count: number }>;
      const byStatus: Record<string, number> = {};
      for (const row of rows) {
        byStatus[row.status] = row.count;
      }
      return { byStatus };
    } catch {
      return { byStatus: {} };
    }
  }
}
