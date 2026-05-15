import { Module } from "@nestjs/common";
import { DeliveryWorkflowController } from "./delivery-workflow.controller";
import { WorkflowEngineService } from "./workflow-engine.service";

@Module({
  controllers: [DeliveryWorkflowController],
  providers: [WorkflowEngineService],
  exports: [WorkflowEngineService],
})
export class DeliveryWorkflowModule {}
