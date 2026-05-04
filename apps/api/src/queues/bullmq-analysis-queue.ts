import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { ANALYSIS_QUEUE_NAME, AnalysisJobQueuePayload } from "@shipguard/shared";
import { Queue } from "bullmq";
import { AnalysisQueue } from "./analysis-queue.port";
import { redisOptionsFromUrl } from "./redis-options";

@Injectable()
export class BullMqAnalysisQueue implements AnalysisQueue, OnModuleDestroy {
  private queue?: Queue<AnalysisJobQueuePayload>;

  async enqueueAnalysisJob(payload: AnalysisJobQueuePayload): Promise<void> {
    await this.getQueue().add("analyze-pr", payload, {
      jobId: payload.analysis_job_id,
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

  private getQueue(): Queue<AnalysisJobQueuePayload> {
    if (!this.queue) {
      const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379/0";
      this.queue = new Queue<AnalysisJobQueuePayload>(ANALYSIS_QUEUE_NAME, {
        connection: redisOptionsFromUrl(redisUrl)
      });
    }
    return this.queue;
  }
}
