import { Injectable } from "@nestjs/common";
import {
  AgentTaskQueuePayload,
  AnalysisJobQueuePayload,
  PlanAnalysisJobQueuePayload
} from "@shipguard/shared";
import { AgentTaskQueue } from "./agent-task-queue.port";
import { AnalysisQueue } from "./analysis-queue.port";
import { PlanAnalysisQueue } from "./plan-analysis-queue.port";

@Injectable()
export class InMemoryAnalysisQueue implements AnalysisQueue {
  readonly jobs: Array<{ jobId: string; payload: AnalysisJobQueuePayload }> = [];

  async enqueueAnalysisJob(payload: AnalysisJobQueuePayload): Promise<void> {
    if (this.jobs.some((job) => job.jobId === payload.analysis_job_id)) {
      return;
    }
    this.jobs.push({ jobId: payload.analysis_job_id, payload });
  }
}

@Injectable()
export class InMemoryAgentTaskQueue implements AgentTaskQueue {
  readonly jobs: Array<{ jobId: string; payload: AgentTaskQueuePayload }> = [];

  async enqueueAgentTask(payload: AgentTaskQueuePayload): Promise<void> {
    if (this.jobs.some((job) => job.jobId === payload.agent_task_id)) {
      return;
    }
    this.jobs.push({ jobId: payload.agent_task_id, payload });
  }
}

@Injectable()
export class InMemoryPlanAnalysisQueue implements PlanAnalysisQueue {
  readonly jobs: Array<{ jobId: string; payload: PlanAnalysisJobQueuePayload }> = [];

  async enqueue(payload: PlanAnalysisJobQueuePayload): Promise<void> {
    if (this.jobs.some((job) => job.jobId === payload.plan_id)) {
      return;
    }
    this.jobs.push({ jobId: payload.plan_id, payload });
  }
}
