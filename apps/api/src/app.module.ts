import { Module } from "@nestjs/common";
import { ApiExceptionFilter } from "./common/api-exception.filter";
import { OrganizationsController } from "./organizations.controller";
import { RepositoriesController } from "./repositories.controller";
import { PrismaShipGuardStore } from "./persistence/prisma/prisma-shipguard-store";
import { PrismaService } from "./persistence/prisma/prisma.service";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { GitHubWebhookController } from "./webhooks/github-webhook.controller";
import { APP_FILTER } from "@nestjs/core";

@Module({
  controllers: [
    GitHubWebhookController,
    OrganizationsController,
    RepositoriesController
  ],
  providers: [
    PrismaService,
    PrismaShipGuardStore,
    {
      provide: SHIPGUARD_STORE,
      useExisting: PrismaShipGuardStore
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

