import { Injectable } from "@nestjs/common";
import { NotificationPayload } from "@shipguard/shared";
import { NotificationPort } from "./notification.port";

@Injectable()
export class LoggingNotificationService implements NotificationPort {
  async send(payload: NotificationPayload): Promise<void> {
    console.log(`[Notification] [${payload.severity}] [${payload.type}] ${payload.title}: ${payload.message}${payload.url ? ` (${payload.url})` : ""}`);
  }
}
