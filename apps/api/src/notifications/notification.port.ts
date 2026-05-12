import { NotificationPayload } from "@shipguard/shared";

export const NOTIFICATION_PORT = Symbol("NOTIFICATION_PORT");

export interface NotificationPort {
  send(payload: NotificationPayload): Promise<void>;
}
