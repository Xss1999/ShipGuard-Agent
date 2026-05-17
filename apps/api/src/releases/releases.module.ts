import { Module } from "@nestjs/common";
import { FeatureFlagModule } from "../feature-flags/feature-flag.module";
import { ReleasesController } from "../releases.controller";
import { ReleaseGateWebhookController } from "../webhooks/release-gate-webhook.controller";
import { ReleaseAnalysisService } from "../release-analysis.service";
import { ReleaseGateService } from "../release-gate.service";
import { RollbackPlanService } from "../rollback-plan.service";
import { MonitoringPlanService } from "../monitoring-plan.service";
import { GitHubPrService } from "../github-pr.service";
import { getConfiguredInternalApiToken, SHIPGUARD_INTERNAL_API_TOKEN } from "../common/internal-api.guard";

@Module({
  imports: [FeatureFlagModule],
  controllers: [ReleasesController, ReleaseGateWebhookController],
  providers: [
    ReleaseAnalysisService,
    ReleaseGateService,
    RollbackPlanService,
    MonitoringPlanService,
    GitHubPrService,
    {
      provide: SHIPGUARD_INTERNAL_API_TOKEN,
      useFactory: () =>
        getConfiguredInternalApiToken(
          process.env.NODE_ENV,
          process.env.SHIPGUARD_INTERNAL_API_TOKEN,
        ),
    },
  ],
  exports: [ReleaseGateService, GitHubPrService],
})
export class ReleasesModule {}
