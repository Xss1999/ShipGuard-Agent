import { AGENT_TASK_QUEUE_NAME, AgentTaskQueuePayload } from "@shipguard/shared";
import { Worker } from "bullmq";
import { createServer } from "node:http";
import { AgentTaskProcessor } from "./agent-task-processor";
import { AgentRegistry } from "./agent-registry";
import { DeepSeekApiAdapter } from "./deepseek-adapter";
import { GitHubAppWorkspaceClient } from "./github-workspace-client";
import { OpenCodeCliAdapter } from "./opencode-adapter";
import { PrismaAgentRunnerStore } from "./persistence/prisma-agent-runner-store";
import { logger } from "./structured-logger";
import { validateAgentRunnerEnvironment } from "./env-validation";

const STARTED_AT = Date.now();
const CPU_START = process.cpuUsage();
const HR_START = process.hrtime.bigint();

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

  // 服务运行状态
  lines.push(`# HELP shipguard_up ShipGuard service is running (1=up)`);
  lines.push(`# TYPE shipguard_up gauge`);
  lines.push(`shipguard_up{service="shipguard_agent_runner"} 1`);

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
      data: { status: "ok", service: "shipguard_agent_runner", uptime_seconds: uptimeSeconds }
    }));
  });
  server.listen(port, () => {
    logger.info("AgentRunner", `Health check server listening on port ${port}`);
  });
}

async function main(): Promise<void> {
  validateAgentRunnerEnvironment();

  // 启动健康检查 HTTP 服务器
  const healthPort = Number(process.env.AGENT_RUNNER_HEALTH_PORT ?? "3011");
  startHealthServer(healthPort);

  if (process.env.OPENCODE_ENABLED !== "true") {
    logger.info("AgentRunner", "Disabled: OPENCODE_ENABLED is not true");
    setInterval(() => undefined, 60_000);
    return;
  }

  const sandboxRoot =
    process.env.AGENT_SANDBOX_ROOT ?? "/tmp/shipguard-agent-runs";

  // 等待 Redis 就绪 — 避免容器启动顺序导致的 ENOTFOUND 日志噪音
  const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0";
  await waitForRedis(redisUrl);

  const store = new PrismaAgentRunnerStore();
  await store.connect();

  // 创建 Agent Registry 并注册 adapter
  const registry = new AgentRegistry();
  const openCodeAdapter = new OpenCodeCliAdapter();
  registry.register(openCodeAdapter);
  registry.setDefault(openCodeAdapter);

  // 注册 DeepSeek API adapter（如果 API Key 可用）
  if (process.env.DEEPSEEK_API_KEY) {
    const deepseekAdapter = new DeepSeekApiAdapter();
    registry.register(deepseekAdapter);
  }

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

/** 等待 Redis 可连接，最多重试 30 次（间隔 2s），避免 DNS ENOTFOUND 日志噪音 */
async function waitForRedis(redisUrl: string): Promise<void> {
  const { host, port } = redisOptionsFromUrl(redisUrl);
  const maxRetries = 30;
  const delayMs = 2_000;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const net = await import("node:net");
      await new Promise<void>((resolve, reject) => {
        const socket = new net.Socket();
        const timeout = setTimeout(() => {
          socket.destroy();
          reject(new Error("timeout"));
        }, 3_000);
        socket.connect(port, host, () => {
          clearTimeout(timeout);
          socket.destroy();
          resolve();
        });
        socket.on("error", (err) => {
          clearTimeout(timeout);
          socket.destroy();
          reject(err);
        });
      });
      logger.info("AgentRunner", `Redis at ${host}:${port} is ready`);
      return;
    } catch {
      if (attempt < maxRetries) {
        logger.info("AgentRunner", `Waiting for Redis at ${host}:${port} (attempt ${attempt}/${maxRetries})`);
        await new Promise((r) => setTimeout(r, delayMs));
      } else {
        logger.warn("AgentRunner", `Redis at ${host}:${port} not ready after ${maxRetries} attempts, proceeding anyway`);
      }
    }
  }
}
