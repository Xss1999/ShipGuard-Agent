import { Module } from "@nestjs/common";
import { GitHubWebhookController } from "./github-webhook.controller";
import { JiraWebhookController } from "./jira-webhook.controller";
import { LinearWebhookController } from "./linear-webhook.controller";
import { JiraWebhookService } from "./jira-webhook.service";
import { LinearWebhookService } from "./linear-webhook.service";
import { ShipGuardCommandHandler } from "../commands/shipguard-command-handler";

@Module({
  controllers: [GitHubWebhookController, JiraWebhookController, LinearWebhookController],
  providers: [
    JiraWebhookService,
    LinearWebhookService,
    ShipGuardCommandHandler,
    {
      provide: "GITHUB_WEBHOOK_SECRET",
      useValue: process.env.GITHUB_WEBHOOK_SECRET ?? "test_webhook_secret",
    },
    {
      provide: "JIRA_WEBHOOK_SECRET",
      useValue: process.env.JIRA_WEBHOOK_SECRET ?? "",
    },
    {
      provide: "LINEAR_WEBHOOK_SECRET",
      useValue: process.env.LINEAR_WEBHOOK_SECRET ?? "",
    },
  ],
})
export class WebhooksModule {}
