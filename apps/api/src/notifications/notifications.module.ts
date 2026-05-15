import { Global, Module } from "@nestjs/common";
import { LoggingNotificationService } from "./logging-notification.service";
import { SlackNotificationService } from "./slack-notification.service";
import { NotificationService } from "./notification.service";
import { NOTIFICATION_PORT } from "./notification.port";

@Global()
@Module({
  providers: [
    LoggingNotificationService,
    SlackNotificationService,
    NotificationService,
    {
      provide: NOTIFICATION_PORT,
      useFactory: (slack: SlackNotificationService, logging: LoggingNotificationService) => {
        return process.env.SLACK_WEBHOOK_URL?.trim() ? slack : logging;
      },
      inject: [SlackNotificationService, LoggingNotificationService],
    },
  ],
  exports: [NotificationService, NOTIFICATION_PORT],
})
export class NotificationsModule {}
