import "dotenv/config";
import { createServer } from "node:http";
import { ANALYSIS_QUEUE_NAME, AnalysisJobQueuePayload, PLAN_ANALYSIS_QUEUE_NAME, PlanAnalysisJobQueuePayload } from "@shipguard/shared";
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

const STARTED_AT = Date.now();

/** 轻量 HTTP 健康检查服务器 — 供 Docker healthcheck 使用 */
function startHealthServer(port: number): void {
  const server = createServer((_req, res) => {
    const uptimeSeconds = Math.floor((Date.now() - STARTED_AT) / 1000);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      data: { status: "ok", service: "shipguard_worker", uptime_seconds: uptimeSeconds }
    }));
  });
  server.listen(port, () => {
    console.log(`[Worker] Health check server listening on port ${port}`);
  });
}

async function bootstrap(): Promise<void> {
  // 启动健康检查 HTTP 服务器
  const healthPort = Number(process.env.WORKER_HEALTH_PORT ?? "3010");
  startHealthServer(healthPort);

  const store = new PrismaWorkerStore();
  await store.connect();

  // 启动时将当前 running 状态的 job 重置回 queued，防止僵尸 job
  const resetCount = await store.resetRunningJobsToQueued();
  if (resetCount > 0) {
    console.log(
      `[Worker Startup] 已将 ${resetCount} 个 running 状态的 job 重置回 queued`
    );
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
    },
    {
      connection: redisOptionsFromUrl(
        process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0"
      ),
      concurrency: 1
    }
  );

  const shutdown = async () => {
    await Promise.all([worker.close(), planWorker.close()]);
    await store.disconnect();
  };

  process.on("SIGINT", () => {
    void shutdown().then(() => process.exit(0));
  });
  process.on("SIGTERM", () => {
    void shutdown().then(() => process.exit(0));
  });
}

void bootstrap();
