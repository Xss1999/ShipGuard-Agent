import { Injectable } from "@nestjs/common";
import { NotificationPayload } from "@shipguard/shared";
import { NotificationPort } from "./notification.port";
import { logger } from "../common/structured-logger";

@Injectable()
export class SlackNotificationService implements NotificationPort {
  private readonly webhookUrl: string | undefined;

  constructor() {
    this.webhookUrl = process.env.SLACK_WEBHOOK_URL?.trim() || undefined;
  }

  async send(payload: NotificationPayload): Promise<void> {
    if (!this.webhookUrl) {
      logger.info("SlackNotification", "SLACK_WEBHOOK_URL not configured, skipping notification", { title: payload.title });
      return;
    }

    const color = payload.severity === "critical" ? "#FF0000" : payload.severity === "warning" ? "#FFA500" : "#36A64F";
    const blocks: any[] = [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*[${payload.type.toUpperCase()}]* ${payload.title}`
        }
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: payload.message
        }
      }
    ];

    if (payload.url) {
      blocks.push({
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "View Details" },
            url: payload.url
          }
        ]
      });
    }

    const response = await fetch(this.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attachments: [{ color, blocks }] })
    });

    if (!response.ok) {
      logger.error("SlackNotification", "Failed to send Slack notification", { status: response.status, statusText: response.statusText });
    }
  }
}
