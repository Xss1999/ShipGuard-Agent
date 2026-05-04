import { Module } from "@nestjs/common";
import { ApiExceptionFilter } from "./common/api-exception.filter";
import { AnalysisJobsController } from "./analysis-jobs.controller";
import { OrganizationsController } from "./organizations.controller";
import { PullRequestsController } from "./pull-requests.controller";
import { RepositoriesController } from "./repositories.controller";
import { PrismaShipGuardStore } from "./persistence/prisma/prisma-shipguard-store";
import { PrismaService } from "./persistence/prisma/prisma.service";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { ANALYSIS_QUEUE } from "./queues/analysis-queue.port";
import { BullMqAnalysisQueue } from "./queues/bullmq-analysis-queue";
import { GitHubWebhookController } from "./webhooks/github-webhook.controller";
import { APP_FILTER } from "@nestjs/core";

@Module({
  controllers: [
    GitHubWebhookController,
    OrganizationsController,
    RepositoriesController,
    PullRequestsController,
    AnalysisJobsController
  ],
  providers: [
    PrismaService,
    PrismaShipGuardStore,
    BullMqAnalysisQueue,
    {
      provide: SHIPGUARD_STORE,
      useExisting: PrismaShipGuardStore
    },
    {
      provide: ANALYSIS_QUEUE,
      useExisting: BullMqAnalysisQueue
    },
    {
      provide: "GITHUB_WEBHOOK_SECRET",
      useValue: process.env.GITHUB_WEBHOOK_SECRET ?? "test_webhook_secret"
    },
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter
    }
  ]
})
export class AppModule {}

