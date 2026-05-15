import { Global, Module } from "@nestjs/common";
import { BullMqAnalysisQueue } from "./bullmq-analysis-queue";
import { BullMqAgentTaskQueue } from "./bullmq-agent-task-queue";
import { BullMqPlanAnalysisQueue } from "./bullmq-plan-analysis-queue";
import { ANALYSIS_QUEUE } from "./analysis-queue.port";
import { AGENT_TASK_QUEUE } from "./agent-task-queue.port";
import { PLAN_ANALYSIS_QUEUE } from "./plan-analysis-queue.port";

@Global()
@Module({
  providers: [
    BullMqAnalysisQueue,
    BullMqAgentTaskQueue,
    BullMqPlanAnalysisQueue,
    { provide: ANALYSIS_QUEUE, useExisting: BullMqAnalysisQueue },
    { provide: AGENT_TASK_QUEUE, useExisting: BullMqAgentTaskQueue },
    { provide: PLAN_ANALYSIS_QUEUE, useExisting: BullMqPlanAnalysisQueue },
  ],
  exports: [ANALYSIS_QUEUE, AGENT_TASK_QUEUE, PLAN_ANALYSIS_QUEUE],
})
export class QueuesModule {}
