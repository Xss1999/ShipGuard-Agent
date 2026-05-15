import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { ApiExceptionFilter } from "./common/api-exception.filter";
import { AgentTasksController } from "./agent-tasks.controller";
import { AnalysisJobsController } from "./analysis-jobs.controller";
import { ReportAccessController } from "./authz/report-access.controller";
import { UsersController } from "./users.controller";
import { ReportFeedbackController } from "./report-feedback.controller";
import { HealthController } from "./health.controller";
import { OrganizationsController } from "./organizations.controller";
import { OpsController } from "./ops.controller";
import { PullRequestsController } from "./pull-requests.controller";
import { RepositoriesController } from "./repositories.controller";
import { GitHubPrService } from "./github-pr.service";
import { ReleaseAnalysisService } from "./release-analysis.service";
import { ReleaseGateService } from "./release-gate.service";
import { RollbackPlanService } from "./rollback-plan.service";
import { MonitoringPlanService } from "./monitoring-plan.service";
import { ReleasesController } from "./releases.controller";
import { FeatureFlagService } from "./feature-flags/feature-flag.service";
import { LaunchDarklyProvider, NoOpFeatureFlagProvider } from "./feature-flags/launchdarkly-provider";
import { FEATURE_FLAG_PROVIDER } from "./feature-flags/feature-flag.provider";
import { DebtRadarController } from "./tech-debt-radar/debt-radar.controller";
import { DebtScanner } from "./tech-debt-radar/debt-scanner";
import { RefactorPlannerService } from "./refactor-planner/refactor-planner.service";
import { RefactorPlannerController } from "./refactor-planner/refactor-planner.controller";
import { DepMaintenanceController } from "./dependency-maintenance/dep-maintenance.controller";
import { DepScanner } from "./dependency-maintenance/dep-scanner";
import { DepUpgradeService } from "./dependency-maintenance/dep-upgrade.service";
// T24: Delivery Graph
import { DeliveryGraphController } from "./delivery-graph/delivery-graph.controller";
import { GraphBuilderService } from "./delivery-graph/graph-builder.service";
import { GraphQueryService } from "./delivery-graph/graph-query.service";
// T25: Autonomous Delivery Workflow
import { DeliveryWorkflowController } from "./delivery-workflow/delivery-workflow.controller";
import { WorkflowEngineService } from "./delivery-workflow/workflow-engine.service";
// T27: Enterprise Governance
import { EnterpriseController } from "./enterprise/enterprise.controller";
// T28: Controlled Auto-Merge
import { AutoMergeController } from "./auto-merge/auto-merge.controller";
import { AutoMergeEngineService } from "./auto-merge/auto-merge-engine.service";
import { AutoMergeConfigService } from "./auto-merge/auto-merge-config.service";
import { SsoService } from "./enterprise/sso.service";
import { CustomRbacService } from "./enterprise/custom-rbac.service";
import { AuditExportService } from "./enterprise/audit-export.service";
import { ComplianceService } from "./enterprise/compliance.service";
import { LlmConfigService } from "./enterprise/llm-config.service";
// T29: Organization-wide Engineering Intelligence
import { IntelligenceController } from "./intelligence/intelligence.controller";
import { IntelligenceService } from "./intelligence/intelligence.service";
// F32: Multi-Environment Promotion Engine
import { AutopilotModule } from "./autopilot/autopilot.module";
import {
  GITHUB_REPO_PERMISSION_CHECKER,
  GitHubAppRepoPermissionChecker
} from "./authz/github-repo-permission-checker";
import {
  getConfiguredInternalApiToken,
  InternalApiGuard,
  SHIPGUARD_INTERNAL_API_TOKEN
} from "./common/internal-api.guard";
import {
  RATE_LIMITER,
  RATE_LIMIT_CONFIGS,
  RateLimitGuard,
  createRateLimitLimiter,
  createRateLimitConfigs
} from "./common/rate-limit.guard";
import { PrismaShipGuardStore } from "./persistence/prisma/prisma-shipguard-store";
import { PrismaService } from "./persistence/prisma/prisma.service";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { ANALYSIS_QUEUE } from "./queues/analysis-queue.port";
import { AGENT_TASK_QUEUE } from "./queues/agent-task-queue.port";
import { PLAN_ANALYSIS_QUEUE } from "./queues/plan-analysis-queue.port";
import { BullMqAnalysisQueue } from "./queues/bullmq-analysis-queue";
import { BullMqAgentTaskQueue } from "./queues/bullmq-agent-task-queue";
import { BullMqPlanAnalysisQueue } from "./queues/bullmq-plan-analysis-queue";
import { GitHubWebhookController } from "./webhooks/github-webhook.controller";
import {
  APP_FILTER,
  APP_GUARD,
  APP_INTERCEPTOR
} from "@nestjs/core";
import { RbacGuard } from "./authz/rbac.guard";
import { MembersController } from "./members.controller";
import { RulesController } from "./rules.controller";
import { FindingFeedbackController } from "./finding-feedback.controller";
import { TeamMemoryController } from "./team-memory.controller";
import { AnalyticsController } from "./analytics.controller";
import { ReportsController } from "./reports.controller";
import { ReportSessionsController } from "./report-sessions.controller";
import { AuditLogController } from "./audit-log.controller";
import { PlansController } from "./plans.controller";
import { GitHubSourceProvider } from "./integrations/github-source-provider";
import { JiraSourceProvider } from "./integrations/jira-source-provider";
import { JiraClient } from "./integrations/jira-client";
import { LinearClient } from "./integrations/linear-client";
import { LinearSourceProvider } from "./integrations/linear-source-provider";
import { SOURCE_PROVIDER_REGISTRY, SourceProviderRegistry } from "./integrations/source-provider.port";
import { LinearWebhookController } from "./webhooks/linear-webhook.controller";
import { LinearWebhookService } from "./webhooks/linear-webhook.service";
import { ReleaseGateWebhookController } from "./webhooks/release-gate-webhook.controller";
import { NOTIFICATION_PORT } from "./notifications/notification.port";
import { LoggingNotificationService } from "./notifications/logging-notification.service";
import { SlackNotificationService } from "./notifications/slack-notification.service";
import { NotificationService } from "./notifications/notification.service";
import { RuleCandidateGenerator } from "./rule-candidate-generator.service";
import { RuleCandidateBatchScannerService } from "./rule-candidate-batch-scanner.service";
import { MemoryCrystallizer } from "./memory-crystallizer.service";
import { NotificationConfigController } from "./notification-config.controller";
import { MetricsController } from "./metrics.controller";
import { ExportController } from "./export.controller";
import { PrometheusClient } from "./observability/prometheus-client";
import { SentryClient } from "./observability/sentry-client";
import { ObservabilityService } from "./observability/observability.service";
import { MetricsStore } from "./observability/metrics-store";
import { HttpMetricsInterceptor } from "./common/http-metrics.interceptor";
import { JiraWebhookController } from "./webhooks/jira-webhook.controller";
import { JiraWebhookService } from "./webhooks/jira-webhook.service";
import { StaleJobSweeper } from "./scheduler/stale-job-sweeper";
import { ShipGuardCommandHandler } from "./commands/shipguard-command-handler";
import { PolicyEngineController } from "./policy-engine/policy-engine.controller";
import { PolicyEngineService } from "./policy-engine/policy-engine.service";
import { PolicyEvaluatorService } from "./policy-engine/policy-evaluator.service";

@Module({
  imports: [ScheduleModule.forRoot(), AutopilotModule],
  controllers: [
    GitHubWebhookController,
    JiraWebhookController,
    LinearWebhookController,
    HealthController,
    OrganizationsController,
    OpsController,
    RepositoriesController,
    PullRequestsController,
    AnalysisJobsController,
    AgentTasksController,
    ReportAccessController,
    ReportFeedbackController,
    UsersController,
    MembersController,
    RulesController,
    FindingFeedbackController,
    TeamMemoryController,
    AnalyticsController,
    ReportsController,
    ReportSessionsController,
    AuditLogController,
    PlansController,
    NotificationConfigController,
    ExportController,
    MetricsController,
    ReleasesController,
    ReleaseGateWebhookController,
    // Phase B 模块控制器直接注册
    DebtRadarController,
    RefactorPlannerController,
    DepMaintenanceController,
    // Phase B: Policy-as-Code Engine (T26)
    PolicyEngineController,
    // Phase C Wave 1
    DeliveryGraphController,
    // T25: Autonomous Delivery Workflow
    DeliveryWorkflowController,
    EnterpriseController,
    // Phase D: Controlled Auto-Merge (T28)
    AutoMergeController,
    // Phase C Wave 2: Organization-wide Engineering Intelligence (T29)
    IntelligenceController,
  ],
  providers: [
    PrismaService,
    PrismaShipGuardStore,
    GitHubPrService,
    ReleaseAnalysisService,
    ReleaseGateService,
    RollbackPlanService,
    MonitoringPlanService,
    BullMqAnalysisQueue,
    BullMqAgentTaskQueue,
    BullMqPlanAnalysisQueue,
    RuleCandidateGenerator,
    RuleCandidateBatchScannerService,
    MemoryCrystallizer,
    StaleJobSweeper,
    ShipGuardCommandHandler,
    GitHubSourceProvider,
    JiraSourceProvider,
    JiraWebhookService,
    LinearWebhookService,
    LinearSourceProvider,
    LoggingNotificationService,
    SlackNotificationService,
    NotificationService,
    ObservabilityService,
    MetricsStore,
    HttpMetricsInterceptor,
    // Phase A: Feature Flag (T13)
    FeatureFlagService,
    {
      provide: FEATURE_FLAG_PROVIDER,
      useFactory: () => {
        const sdkKey = process.env.LAUNCHDARKLY_SDK_KEY?.trim();
        if (sdkKey) {
          return new LaunchDarklyProvider(sdkKey, process.env.LAUNCHDARKLY_ENVIRONMENT ?? "production");
        }
        return new NoOpFeatureFlagProvider();
      }
    },
    // Phase B: Tech Debt Radar (T23)
    DebtScanner,
    // Phase B: Refactor Planner (T22)
    RefactorPlannerService,
    // Phase B: Dependency Maintenance (T21)
    DepScanner,
    DepUpgradeService,
    // Phase C: Delivery Graph (T24)
    GraphBuilderService,
    GraphQueryService,
    // Phase C: Autonomous Delivery Workflow (T25)
    WorkflowEngineService,
    // Phase C: Enterprise Governance (T27)
    SsoService,
    CustomRbacService,
    AuditExportService,
    ComplianceService,
    LlmConfigService,
    // Phase B: Policy-as-Code Engine (T26)
    PolicyEngineService,
    PolicyEvaluatorService,
    // Phase D: Controlled Auto-Merge (T28)
    AutoMergeEngineService,
    AutoMergeConfigService,
    // Phase C Wave 2: Organization-wide Engineering Intelligence (T29)
    IntelligenceService,
    // 端口绑定
    {
      provide: SHIPGUARD_STORE,
      useExisting: PrismaShipGuardStore
    },
    {
      provide: ANALYSIS_QUEUE,
      useExisting: BullMqAnalysisQueue
    },
    {
      provide: AGENT_TASK_QUEUE,
      useExisting: BullMqAgentTaskQueue
    },
    {
      provide: PLAN_ANALYSIS_QUEUE,
      useExisting: BullMqPlanAnalysisQueue
    },
    {
      provide: SOURCE_PROVIDER_REGISTRY,
      useFactory: (github: GitHubSourceProvider, jira: JiraSourceProvider, linear: LinearSourceProvider) => {
        const registry = new SourceProviderRegistry();
        registry.register(github);
        registry.register(jira);
        registry.register(linear);
        return registry;
      },
      inject: [GitHubSourceProvider, JiraSourceProvider, LinearSourceProvider]
    },
    {
      provide: NOTIFICATION_PORT,
      useFactory: (slack: SlackNotificationService, logging: LoggingNotificationService) => {
        return process.env.SLACK_WEBHOOK_URL?.trim() ? slack : logging;
      },
      inject: [SlackNotificationService, LoggingNotificationService]
    },
    {
      provide: GITHUB_REPO_PERMISSION_CHECKER,
      useClass: GitHubAppRepoPermissionChecker
    },
    {
      provide: "GITHUB_WEBHOOK_SECRET",
      useValue: process.env.GITHUB_WEBHOOK_SECRET ?? "test_webhook_secret"
    },
    {
      provide: "JIRA_WEBHOOK_SECRET",
      useValue: process.env.JIRA_WEBHOOK_SECRET ?? ""
    },
    {
      provide: JiraClient,
      useFactory: () => {
        const instanceUrl = process.env.JIRA_INSTANCE_URL?.trim() ?? "";
        const userEmail = process.env.JIRA_USER_EMAIL?.trim() ?? "";
        const apiToken = process.env.JIRA_API_TOKEN?.trim() ?? "";
        return new JiraClient({ instanceUrl, userEmail, apiToken });
      }
    },
    {
      provide: LinearClient,
      useFactory: () => {
        const apiKey = process.env.LINEAR_API_KEY?.trim();
        if (!apiKey) return null;
        return new LinearClient(apiKey);
      }
    },
    {
      provide: "LINEAR_WEBHOOK_SECRET",
      useValue: process.env.LINEAR_WEBHOOK_SECRET ?? ""
    },
    {
      provide: SHIPGUARD_INTERNAL_API_TOKEN,
      useValue: getConfiguredInternalApiToken(
        process.env.NODE_ENV,
        process.env.SHIPGUARD_INTERNAL_API_TOKEN
      )
    },
    {
      provide: RATE_LIMITER,
      useFactory: createRateLimitLimiter
    },
    {
      provide: RATE_LIMIT_CONFIGS,
      useFactory: createRateLimitConfigs
    },
    {
      provide: PrometheusClient,
      useFactory: () => {
        const url = process.env.PROMETHEUS_URL?.trim();
        return new PrometheusClient(url ?? null);
      }
    },
    {
      provide: SentryClient,
      useFactory: () => {
        const dsn = process.env.SENTRY_DSN?.trim();
        return new SentryClient(dsn ?? null);
      }
    },
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard
    },
    {
      provide: APP_GUARD,
      useClass: InternalApiGuard
    },
    {
      provide: APP_GUARD,
      useClass: RbacGuard
    },
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpMetricsInterceptor
    }
  ]
})
export class AppModule {}

