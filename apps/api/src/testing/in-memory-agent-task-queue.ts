import { AgentTaskQueuePayload } from "@shipguard/shared";
import { AgentTaskQueue } from "../queues/agent-task-queue.port";

export class InMemoryAgentTaskQueue implements AgentTaskQueue {
  readonly jobs: Array<{ jobId: string; payload: AgentTaskQueuePayload }> = [];

  async enqueueAgentTask(payload: AgentTaskQueuePayload): Promise<void> {
    if (this.jobs.some((job) => job.jobId === payload.agent_task_id)) {
      return;
    }
    this.jobs.push({
      jobId: payload.agent_task_id,
      payload
    });
  }
}
