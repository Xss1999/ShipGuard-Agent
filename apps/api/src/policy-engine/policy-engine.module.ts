import { Module } from "@nestjs/common";
import { PolicyEngineController } from "./policy-engine.controller";
import { PolicyEngineService } from "./policy-engine.service";
import { PolicyEvaluatorService } from "./policy-evaluator.service";

@Module({
  controllers: [PolicyEngineController],
  providers: [PolicyEngineService, PolicyEvaluatorService],
  exports: [PolicyEngineService, PolicyEvaluatorService],
})
export class PolicyEngineModule {}
