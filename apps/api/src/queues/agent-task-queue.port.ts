import { AgentTaskQueuePayload } from "@shipguard/shared";

export const AGENT_TASK_QUEUE = Symbol("AGENT_TASK_QUEUE");

export interface AgentTaskQueue {
  enqueueAgentTask(payload: AgentTaskQueuePayload): Promise<void>;
}
