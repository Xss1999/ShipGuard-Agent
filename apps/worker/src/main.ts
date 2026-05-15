import "dotenv/config";
import { createServer } from "node:http";
import { ANALYSIS_QUEUE_NAME, AnalysisJobQueuePayload, PLAN_ANALYSIS_QUEUE_NAME, PlanAnalysisJobQueuePayload } from "@shipguard/shared";
import { logger } from "./structured-logger";
import { Worker as BullMqWorker } from "bullmq";
import { AnalysisJobProcessor } from "./analysis/analysis-job-processor";
import { PlanAnalysisProcessor } from "./analysis/plan-analysis-processor";
import { IssueToPlanEngine } from "./analysis/issue-to-plan-engine";
import { LlmAnalysisEngine } from "./analysis/llm-analysis-engine";
import { GitHubAppPrContextClient } from "./github/github-app-pr-context-client";
import { GitHubAppCheckPublisher } from "./github/github-check-publisher";
import { DeepSeekLlmGateway } from "./llm/deepseek-llm-gateway";
import { PrismaWorkerStore } from "./persistence/prisma-worker-store";
import { redisOptionsFromUrl } from "./queues/redis-options";
import { validateWorkerEnvironment } from "./env-validation";

const STARTED_AT = Date.now();
const CPU_START = process.cpuUsage();
const HR_START = process.hrtime.bigint();

/** 已处理 job 总数 */
let jobsProcessed = 0;

/** 构建 Prometheus text format 指标 */
function buildMetrics(): string {
  const lines: string[] = [];

  // 进程启动时间（秒）
  const uptimeSeconds = (Date.now() - STARTED_AT) / 1000;
  lines.push(`# HELP process_uptime_seconds Process uptime in seconds`);
  lines.push(`# TYPE process_uptime_seconds gauge`);
  lines.push(`process_uptime_seconds ${uptimeSeconds.toFixed(2)}`);

  // 内存使用
  const mem = process.memoryUsage();
  lines.push(`# HELP process_memory_bytes Process memory usage in bytes`);
  lines.push(`# TYPE process_memory_bytes gauge`);
  lines.push(`process_memory_bytes{type="rss"} ${mem.rss}`);
  lines.push(`process_memory_bytes{type="heap_used"} ${mem.heapUsed}`);
  lines.push(`process_memory_bytes{type="heap_total"} ${mem.heapTotal}`);
  lines.push(`process_memory_bytes{type="external"} ${mem.external}`);

  // CPU 使用率
  const cpu = process.cpuUsage(CPU_START);
  const elapsedNs = Number(process.hrtime.bigint() - HR_START);
  const cpuUser = (cpu.user / 1000) / (elapsedNs / 1e6) * 100;
  const cpuSystem = (cpu.system / 1000) / (elapsedNs / 1e6) * 100;
  lines.push(`# HELP process_cpu_percent CPU usage percentage since startup`);
  lines.push(`# TYPE process_cpu_percent gauge`);
  lines.push(`process_cpu_percent{mode="user"} ${cpuUser.toFixed(2)}`);
  lines.push(`process_cpu_percent{mode="system"} ${cpuSystem.toFixed(2)}`);

  // 已处理 job 计数器
  lines.push(`# HELP worker_jobs_processed_total Total jobs processed by worker`);
  lines.push(`# TYPE worker_jobs_processed_total counter`);
  lines.push(`worker_jobs_processed_total ${jobsProcessed}`);

  // 服务运行状态
  lines.push(`# HELP shipguard_up ShipGuard service is running (1=up)`);
  lines.push(`# TYPE shipguard_up gauge`);
  lines.push(`shipguard_up{service="shipguard_worker"} 1`);

  return lines.join("\n") + "\n";
}

/** 轻量 HTTP 健康检查 + Prometheus 指标服务器 */
function startHealthServer(port: number): void {
  const server = createServer((req, res) => {
    if (req.url === "/metrics") {
      res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" });
      res.end(buildMetrics());
      return;
    }

    // 默认 healthz
    const uptimeSeconds = Math.floor((Date.now() - STARTED_AT) / 1000);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      data: { status: "ok", service: "shipguard_worker", uptime_seconds: uptimeSeconds }
    }));
  });
  server.listen(port, () => {
    logger.info("Worker", "Health check server listening", { port });
  });
}

/** 递增已处理 job 计数器 */
export function incrementJobsProcessed(): void {
  jobsProcessed++;
}

async function bootstrap(): Promise<void> {
  validateWorkerEnvironment();

  // 启动健康检查 HTTP 服务器
  const healthPort = Number(process.env.WORKER_HEALTH_PORT ?? "3010");
  startHealthServer(healthPort);

  const store = new PrismaWorkerStore();
  await store.connect();

  // 启动时将当前 running 状态的 job 重置回 queued，防止僵尸 job
  const resetCount = await store.resetRunningJobsToQueued();
  if (resetCount > 0) {
    logger.info("Worker", "Reset running jobs to queued", { resetCount });
  }

  const llmGateway = new DeepSeekLlmGateway();

  const processor = new AnalysisJobProcessor(
    store,
    new GitHubAppPrContextClient(),
    new LlmAnalysisEngine(llmGateway),
    new GitHubAppCheckPublisher()
  );
  const worker = new BullMqWorker<AnalysisJobQueuePayload>(
    ANALYSIS_QUEUE_NAME,
    async (job) => {
      await processor.process(job.data);
      incrementJobsProcessed();
    },
    {
      connection: redisOptionsFromUrl(
        process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0"
      ),
      concurrency: Number(process.env.WORKER_CONCURRENCY ?? "2")
    }
  );

  const planProcessor = new PlanAnalysisProcessor(
    store,
    new IssueToPlanEngine(llmGateway)
  );
  const planWorker = new BullMqWorker<PlanAnalysisJobQueuePayload>(
    PLAN_ANALYSIS_QUEUE_NAME,
    async (job) => {
      await planProcessor.process(job.data);
      incrementJobsProcessed();
    },
    {
      connection: redisOptionsFromUrl(
        process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0"
      ),
      concurrency: 1
    }
  );

  const shutdown = async () => {
    logger.info("Worker", "Graceful shutdown initiated");
    await Promise.all([worker.close(), planWorker.close()]);
    await store.disconnect();
    logger.info("Worker", "Shutdown complete");
  };

  process.on("SIGINT", async () => {
    await shutdown();
    process.exit(0);
  });
  process.on("SIGTERM", async () => {
    await shutdown();
    process.exit(0);
  });
}

void bootstrap();
