import { AGENT_TASK_QUEUE_NAME, AgentTaskQueuePayload } from "@shipguard/shared";
import { Worker } from "bullmq";
import { AgentTaskProcessor } from "./agent-task-processor";
import { AgentRegistry } from "./agent-registry";
import { GitHubAppWorkspaceClient } from "./github-workspace-client";
import { OpenCodeCliAdapter } from "./opencode-adapter";
import { PrismaAgentRunnerStore } from "./persistence/prisma-agent-runner-store";
import { logger } from "./structured-logger";

async function main(): Promise<void> {
  if (process.env.OPENCODE_ENABLED !== "true") {
    logger.info("AgentRunner", "Disabled: OPENCODE_ENABLED is not true");
    setInterval(() => undefined, 60_000);
    return;
  }

  const sandboxRoot =
    process.env.AGENT_SANDBOX_ROOT ?? "/tmp/shipguard-agent-runs";
  const store = new PrismaAgentRunnerStore();
  await store.connect();

  // 创建 Agent Registry 并注册 adapter
  const registry = new AgentRegistry();
  const openCodeAdapter = new OpenCodeCliAdapter();
  registry.register(openCodeAdapter);
  registry.setDefault(openCodeAdapter);

  logger.info("AgentRunner", `Agent registry initialized: ${registry.list().join(", ")}`);

  const processor = new AgentTaskProcessor(
    store,
    new GitHubAppWorkspaceClient(sandboxRoot),
    registry,
    {
      sandboxRoot,
      maxPatchBytes: Number(process.env.AGENT_MAX_PATCH_BYTES ?? 262_144),
      runtimeSeconds: Number(process.env.OPENCODE_MAX_RUNTIME_SECONDS ?? 900)
    }
  );

  const worker = new Worker<AgentTaskQueuePayload>(
    AGENT_TASK_QUEUE_NAME,
    async (job) => {
      await processor.process(job.data);
    },
    {
      connection: redisOptionsFromUrl(process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0"),
      concurrency: 1
    }
  );

  process.on("SIGTERM", async () => {
    await worker.close();
    await store.disconnect();
    process.exit(0);
  });

  logger.info("AgentRunner", `Consuming queue: ${AGENT_TASK_QUEUE_NAME}`);
}

void main().catch((error) => {
  logger.error("AgentRunner", "Fatal error", { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});

function redisOptionsFromUrl(redisUrl: string): {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db?: number;
} {
  const parsed = new URL(redisUrl);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    username: parsed.username || undefined,
    password: parsed.password || undefined,
    db: parsed.pathname ? Number(parsed.pathname.slice(1) || 0) : 0
  };
}
