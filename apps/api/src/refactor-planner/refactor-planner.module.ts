import { Module } from "@nestjs/common";
import { RefactorPlannerService } from "./refactor-planner.service";
import { RefactorPlannerController } from "./refactor-planner.controller";

@Module({
  controllers: [RefactorPlannerController],
  providers: [RefactorPlannerService],
  exports: [RefactorPlannerService]
})
export class RefactorPlannerModule {}
