import { Injectable } from "@nestjs/common";
import { NotificationPayload } from "@shipguard/shared";
import { NotificationPort } from "./notification.port";
import { logger } from "../common/structured-logger";

@Injectable()
export class LoggingNotificationService implements NotificationPort {
  async send(payload: NotificationPayload): Promise<void> {
    logger.info("Notification", `${payload.title}: ${payload.message}`, {
      severity: payload.severity,
      type: payload.type,
      url: payload.url
    });
  }
}
