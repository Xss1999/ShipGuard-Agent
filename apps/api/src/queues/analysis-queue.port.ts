import { AnalysisJobQueuePayload } from "@shipguard/shared";

export const ANALYSIS_QUEUE = Symbol("ANALYSIS_QUEUE");

export interface AnalysisQueue {
  enqueueAnalysisJob(payload: AnalysisJobQueuePayload): Promise<void>;
}

