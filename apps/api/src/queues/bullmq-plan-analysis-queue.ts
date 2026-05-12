import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PLAN_ANALYSIS_QUEUE_NAME, PlanAnalysisJobQueuePayload } from "@shipguard/shared";
import { Queue } from "bullmq";
import { PlanAnalysisQueue } from "./plan-analysis-queue.port";
import { redisOptionsFromUrl } from "./redis-options";

@Injectable()
export class BullMqPlanAnalysisQueue implements PlanAnalysisQueue, OnModuleDestroy {
  private queue?: Queue<PlanAnalysisJobQueuePayload>;

  async enqueue(payload: PlanAnalysisJobQueuePayload): Promise<void> {
    await this.getQueue().add("analyze-plan", payload, {
      jobId: payload.plan_id,
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 5_000
      },
      removeOnComplete: 100,
      removeOnFail: 500
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
  }

  private getQueue(): Queue<PlanAnalysisJobQueuePayload> {
    if (!this.queue) {
      const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0";
      this.queue = new Queue<PlanAnalysisJobQueuePayload>(PLAN_ANALYSIS_QUEUE_NAME, {
        connection: redisOptionsFromUrl(redisUrl)
      });
    }
    return this.queue;
  }
}
