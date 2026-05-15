import { Module } from "@nestjs/common";
import { AutoMergeController } from "./auto-merge.controller";
import { AutoMergeConfigService } from "./auto-merge-config.service";
import { AutoMergeEngineService } from "./auto-merge-engine.service";

@Module({
  controllers: [AutoMergeController],
  providers: [AutoMergeConfigService, AutoMergeEngineService],
})
export class AutoMergeModule {}
