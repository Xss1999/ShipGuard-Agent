import { Module } from "@nestjs/common";
import { ReleasesModule } from "../releases/releases.module";
import { HealthController } from "../health.controller";
import { OrganizationsController } from "../organizations.controller";
import { OpsController } from "../ops.controller";
import { RepositoriesController } from "../repositories.controller";
import { PullRequestsController } from "../pull-requests.controller";
import { ReportAccessController } from "../authz/report-access.controller";
import { ReportFeedbackController } from "../report-feedback.controller";
import { UsersController } from "../users.controller";
import { MembersController } from "../members.controller";
import { RulesController } from "../rules.controller";
import { FindingFeedbackController } from "../finding-feedback.controller";
import { TeamMemoryController } from "../team-memory.controller";
import { AnalyticsController } from "../analytics.controller";
import { ReportsController } from "../reports.controller";
import { ReportSessionsController } from "../report-sessions.controller";
import { AuditLogController } from "../audit-log.controller";
import { PlansController } from "../plans.controller";
import { NotificationConfigController } from "../notification-config.controller";
import { ExportController } from "../export.controller";
import { MetricsController } from "../metrics.controller";
import { AnalysisJobsController } from "../analysis-jobs.controller";
import { AgentTasksController } from "../agent-tasks.controller";
import { RuleCandidateGenerator } from "../rule-candidate-generator.service";
import { RuleCandidateBatchScannerService } from "../rule-candidate-batch-scanner.service";
import { MemoryCrystallizer } from "../memory-crystallizer.service";
import { StaleJobSweeper } from "../scheduler/stale-job-sweeper";

@Module({
  imports: [ReleasesModule],
  controllers: [
    HealthController,
    OrganizationsController,
    OpsController,
    RepositoriesController,
    PullRequestsController,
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
    AnalysisJobsController,
    AgentTasksController,
  ],
  providers: [
    RuleCandidateGenerator,
    RuleCandidateBatchScannerService,
    MemoryCrystallizer,
    StaleJobSweeper,
  ],
})
export class CoreModule {}
