import { PlanAnalysisJobQueuePayload } from "@shipguard/shared";

export const PLAN_ANALYSIS_QUEUE = Symbol("PLAN_ANALYSIS_QUEUE");

export interface PlanAnalysisQueue {
  enqueue(payload: PlanAnalysisJobQueuePayload): Promise<void>;
}
