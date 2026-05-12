import { Injectable, Inject, Optional } from "@nestjs/common";
import { NotificationPayload } from "@shipguard/shared";
import { NotificationPort, NOTIFICATION_PORT } from "./notification.port";
import { logger } from "../common/structured-logger";

@Injectable()
export class NotificationService implements NotificationPort {
  constructor(
    @Optional() @Inject(NOTIFICATION_PORT) private readonly delegate?: NotificationPort
  ) {}

  async send(payload: NotificationPayload): Promise<void> {
    if (this.delegate) {
      await this.delegate.send(payload);
    } else {
      logger.info("Notification", `${payload.title}: ${payload.message}`, {
        severity: payload.severity,
        type: payload.type
      });
    }
  }
}
