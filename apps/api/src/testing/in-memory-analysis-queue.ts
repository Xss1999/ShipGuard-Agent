import { AnalysisJobQueuePayload } from "@shipguard/shared";
import { AnalysisQueue } from "../queues/analysis-queue.port";

export interface InMemoryQueuedAnalysisJob {
  jobId: string;
  payload: AnalysisJobQueuePayload;
}

export class InMemoryAnalysisQueue implements AnalysisQueue {
  readonly jobs: InMemoryQueuedAnalysisJob[] = [];

  async enqueueAnalysisJob(payload: AnalysisJobQueuePayload): Promise<void> {
    const jobId = payload.analysis_job_id;
    if (this.jobs.some((job) => job.jobId === jobId)) {
      return;
    }
    this.jobs.push({ jobId, payload });
  }
}

