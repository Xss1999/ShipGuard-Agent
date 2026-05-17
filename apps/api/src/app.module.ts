import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";

// @Global infrastructure modules
import { PersistenceModule } from "./persistence/persistence.module";
import { QueuesModule } from "./queues/queues.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { ObservabilityModule } from "./observability/observability.module";
import { IntegrationsModule } from "./integrations/integrations.module";
import { AuthzModule } from "./authz/authz.module";

// Feature modules (existing - activate)
import { FeatureFlagModule } from "./feature-flags/feature-flag.module";
import { RefactorPlannerModule } from "./refactor-planner/refactor-planner.module";
import { DebtRadarModule } from "./tech-debt-radar/debt-radar.module";
import { DepMaintenanceModule } from "./dependency-maintenance/dep-maintenance.module";

// Feature modules (existing - fix)
import { AutopilotModule } from "./autopilot/autopilot.module";

// Feature modules (new)
import { WebhooksModule } from "./webhooks/webhooks.module";
import { ReleasesModule } from "./releases/releases.module";
import { EnterpriseModule } from "./enterprise/enterprise.module";
import { IntelligenceModule } from "./intelligence/intelligence.module";
import { PolicyEngineModule } from "./policy-engine/policy-engine.module";
import { AutoMergeModule } from "./auto-merge/auto-merge.module";
import { DeliveryGraphModule } from "./delivery-graph/delivery-graph.module";
import { DeliveryWorkflowModule } from "./delivery-workflow/delivery-workflow.module";
import { CoreModule } from "./core/core.module";

// APP-level bindings
import { ApiExceptionFilter } from "./common/api-exception.filter";
import {
  getConfiguredInternalApiToken,
  InternalApiGuard,
  SHIPGUARD_INTERNAL_API_TOKEN,
} from "./common/internal-api.guard";
import {
  RATE_LIMITER,
  RATE_LIMIT_CONFIGS,
  RateLimitGuard,
  createRateLimitLimiter,
  createRateLimitConfigs,
} from "./common/rate-limit.guard";
import { RbacGuard } from "./authz/rbac.guard";
import { HttpMetricsInterceptor } from "./common/http-metrics.interceptor";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    // @Global infrastructure
    PersistenceModule,
    QueuesModule,
    NotificationsModule,
    ObservabilityModule,
    IntegrationsModule,
    AuthzModule,
    // Feature modules
    FeatureFlagModule,
    RefactorPlannerModule,
    DebtRadarModule,
    DepMaintenanceModule,
    AutopilotModule,
    WebhooksModule,
    ReleasesModule,
    EnterpriseModule,
    IntelligenceModule,
    PolicyEngineModule,
    AutoMergeModule,
    DeliveryGraphModule,
    DeliveryWorkflowModule,
    CoreModule,
  ],
  controllers: [],
  providers: [
    { provide: RATE_LIMITER, useFactory: createRateLimitLimiter },
    { provide: RATE_LIMIT_CONFIGS, useFactory: createRateLimitConfigs },
    {
      provide: SHIPGUARD_INTERNAL_API_TOKEN,
      useFactory: () =>
        getConfiguredInternalApiToken(
          process.env.NODE_ENV,
          process.env.SHIPGUARD_INTERNAL_API_TOKEN,
        ),
    },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: InternalApiGuard },
    { provide: APP_GUARD, useClass: RbacGuard },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: HttpMetricsInterceptor },
  ],
})
export class AppModule {}
