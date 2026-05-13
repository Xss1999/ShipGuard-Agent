import { Injectable } from "@nestjs/common";
import { NotificationPayload } from "@shipguard/shared";
import { NotificationPort } from "./notification.port";
import { logger } from "../common/structured-logger";

/** 根据 severity 返回 Slack attachment 颜色和 emoji */
function severityStyle(severity: string): { color: string; emoji: string } {
  switch (severity) {
    case "critical":
      return { color: "#FF0000", emoji: "🔴" };
    case "error":
    case "high":
      return { color: "#E01E5A", emoji: "🚨" };
    case "warning":
    case "medium":
      return { color: "#FFA500", emoji: "⚠️" };
    case "info":
    case "low":
      return { color: "#36A64F", emoji: "✅" };
    default:
      return { color: "#439FE0", emoji: "ℹ️" };
  }
}

/** 通知类型到友好名称 */
function typeLabel(type: string): string {
  const labels: Record<string, string> = {
    report_ready: "Report Ready",
    high_risk_pr: "High Risk PR",
    blocker_finding: "Blocker Finding",
    plan_ready: "Plan Ready",
    rule_violation: "Rule Violation",
    test: "Test Notification"
  };
  return labels[type] ?? type;
}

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

    const { color, emoji } = severityStyle(payload.severity);
    const label = typeLabel(payload.type);

    const blocks: any[] = [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: `${emoji} ${label}`,
          emoji: true
        }
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${payload.title}*`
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

    // 添加 severity badge
    blocks.push({
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `*Severity:* \`${payload.severity.toUpperCase()}\``
        }
      ]
    });

    // 添加操作按钮
    if (payload.url) {
      blocks.push({
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "View Details", emoji: true },
            url: payload.url,
            style: (payload.severity === "critical") ? "danger" : "primary"
          }
        ]
      });
    }

    // 添加 footer
    blocks.push({
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `_ShipGuard Agent • ${new Date().toISOString()}_`
        }
      ]
    });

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
