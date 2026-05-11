import { Module } from "@nestjs/common";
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
import { BullMqAnalysisQueue } from "./queues/bullmq-analysis-queue";
import { BullMqAgentTaskQueue } from "./queues/bullmq-agent-task-queue";
import { GitHubWebhookController } from "./webhooks/github-webhook.controller";
import {
  APP_FILTER,
  APP_GUARD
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
import { RuleCandidateGenerator } from "./rule-candidate-generator.service";

@Module({
  controllers: [
    GitHubWebhookController,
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
    PlansController
  ],
  providers: [
    PrismaService,
    PrismaShipGuardStore,
    BullMqAnalysisQueue,
    BullMqAgentTaskQueue,
    RuleCandidateGenerator,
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
      provide: GITHUB_REPO_PERMISSION_CHECKER,
      useClass: GitHubAppRepoPermissionChecker
    },
    {
      provide: "GITHUB_WEBHOOK_SECRET",
      useValue: process.env.GITHUB_WEBHOOK_SECRET ?? "test_webhook_secret"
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
    }
  ]
})
export class AppModule {}

