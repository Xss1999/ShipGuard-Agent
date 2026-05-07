import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { AGENT_TASK_QUEUE_NAME, AgentTaskQueuePayload } from "@shipguard/shared";
import { Queue } from "bullmq";
import { AgentTaskQueue } from "./agent-task-queue.port";
import { redisOptionsFromUrl } from "./redis-options";

@Injectable()
export class BullMqAgentTaskQueue implements AgentTaskQueue, OnModuleDestroy {
  private queue?: Queue<AgentTaskQueuePayload>;

  async enqueueAgentTask(payload: AgentTaskQueuePayload): Promise<void> {
    await this.getQueue().add("run-agent-task", payload, {
      jobId: payload.agent_task_id,
      attempts: 1,
      removeOnComplete: 100,
      removeOnFail: 500
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
  }

  private getQueue(): Queue<AgentTaskQueuePayload> {
    if (!this.queue) {
      const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0";
      this.queue = new Queue<AgentTaskQueuePayload>(AGENT_TASK_QUEUE_NAME, {
        connection: redisOptionsFromUrl(redisUrl)
      });
    }
    return this.queue;
  }
}
