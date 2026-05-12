import { Injectable, Inject, Optional } from "@nestjs/common";
import { NotificationPayload } from "@shipguard/shared";
import { NotificationPort, NOTIFICATION_PORT } from "./notification.port";

@Injectable()
export class NotificationService implements NotificationPort {
  constructor(
    @Optional() @Inject(NOTIFICATION_PORT) private readonly delegate?: NotificationPort
  ) {}

  async send(payload: NotificationPayload): Promise<void> {
    if (this.delegate) {
      await this.delegate.send(payload);
    } else {
      console.log(`[Notification] [${payload.severity}] [${payload.type}] ${payload.title}: ${payload.message}`);
    }
  }
}
