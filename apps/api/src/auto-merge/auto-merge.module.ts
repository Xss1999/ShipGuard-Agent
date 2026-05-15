import { Module } from "@nestjs/common";
import { AutoMergeController } from "./auto-merge.controller";
import { AutoMergeConfigService } from "./auto-merge-config.service";
import { AutoMergeEngineService } from "./auto-merge-engine.service";
import { PolicyEngineModule } from "../policy-engine/policy-engine.module";

@Module({
  imports: [PolicyEngineModule],
  controllers: [AutoMergeController],
  providers: [AutoMergeConfigService, AutoMergeEngineService],
})
export class AutoMergeModule {}
