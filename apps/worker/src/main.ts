import "dotenv/config";
import { ANALYSIS_QUEUE_NAME, AnalysisJobQueuePayload } from "@shipguard/shared";
import { Worker as BullMqWorker } from "bullmq";
import { AnalysisJobProcessor } from "./analysis/analysis-job-processor";
import { LlmAnalysisEngine } from "./analysis/llm-analysis-engine";
import { GitHubAppPrContextClient } from "./github/github-app-pr-context-client";
import { GitHubAppCheckPublisher } from "./github/github-check-publisher";
import { DeepSeekLlmGateway } from "./llm/deepseek-llm-gateway";
import { PrismaWorkerStore } from "./persistence/prisma-worker-store";
import { redisOptionsFromUrl } from "./queues/redis-options";

async function bootstrap(): Promise<void> {
  const store = new PrismaWorkerStore();
  await store.connect();

  const processor = new AnalysisJobProcessor(
    store,
    new GitHubAppPrContextClient(),
    new LlmAnalysisEngine(new DeepSeekLlmGateway()),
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

  const shutdown = async () => {
    await worker.close();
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
