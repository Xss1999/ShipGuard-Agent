import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Param,
  Post,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { RequirePermission } from "./authz/rbac.guard";
import { PrismaService } from "./persistence/prisma/prisma.service";
import { NOTIFICATION_PORT } from "./notifications/notification.port";
import { NotificationPort } from "./notifications/notification.port";
import { logger } from "./common/structured-logger";

/** 通知配置 DTO */
interface NotificationConfigDto {
  slack_webhook_url: string;
  enabled_types: Record<string, boolean>;
}

const DEFAULT_CONFIG: NotificationConfigDto = {
  slack_webhook_url: "",
  enabled_types: {
    high_risk_pr: true,
    blocker_finding: true,
    report_ready: true,
    plan_ready: true,
    rule_violation: false
  }
};

@Controller()
export class NotificationConfigController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(NOTIFICATION_PORT) private readonly notifier: NotificationPort
  ) {}

  @Get("/api/v1/orgs/:orgId/notifications/config")
  @RequirePermission("report:read")
  async getConfig(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const config = await this.loadConfig(orgId);
    return apiOk(config, request);
  }

  @Patch("/api/v1/orgs/:orgId/notifications/config")
  @RequirePermission("repo:rules")
  async updateConfig(
    @Param("orgId") orgId: string,
    @Body() body: Partial<NotificationConfigDto>,
    @Req() request: Request
  ): Promise<unknown> {
    const current = await this.loadConfig(orgId);

    // 合并更新
    if (typeof body.slack_webhook_url === "string") {
      current.slack_webhook_url = body.slack_webhook_url;
    }
    if (body.enabled_types && typeof body.enabled_types === "object") {
      current.enabled_types = { ...current.enabled_types, ...body.enabled_types };
    }

    // 持久化到 notification_configs 表
    await this.upsertConfig(orgId, current);

    return apiOk(current, request);
  }

  /** 测试 Slack 通知 — 发送一条测试消息验证 Webhook 配置 */
  @Post("/api/v1/orgs/:orgId/notifications/test")
  @RequirePermission("repo:rules")
  async testNotification(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const config = await this.loadConfig(orgId);
    if (!config.slack_webhook_url) {
      return apiOk({ sent: false, reason: "slack_webhook_url not configured" }, request);
    }

    try {
      await this.notifier.send({
        type: "test",
        organizationId: orgId,
        title: "ShipGuard Test Notification",
        message: `This is a test notification from ShipGuard.\nOrganization: ${orgId}\nTime: ${new Date().toISOString()}`,
        severity: "info",
        url: undefined
      });
      logger.info("NotificationConfig", "Test notification sent", { orgId });
      return apiOk({ sent: true }, request);
    } catch (error) {
      logger.error("NotificationConfig", "Test notification failed", {
        orgId,
        error: error instanceof Error ? error.message : String(error)
      });
      return apiOk({ sent: false, reason: error instanceof Error ? error.message : "Unknown error" }, request);
    }
  }

  private async loadConfig(orgId: string): Promise<NotificationConfigDto> {
    try {
      const row = await (this.prisma as any).notificationConfig.findUnique({
        where: { organization_id: orgId }
      });
      if (!row) return { ...DEFAULT_CONFIG };
      return {
        slack_webhook_url: row.slack_webhook_url ?? "",
        enabled_types: row.enabled_types ?? { ...DEFAULT_CONFIG.enabled_types }
      };
    } catch {
      // 表不存在时回退到默认值
      return { ...DEFAULT_CONFIG };
    }
  }

  private async upsertConfig(orgId: string, config: NotificationConfigDto): Promise<void> {
    await (this.prisma as any).notificationConfig.upsert({
      where: { organization_id: orgId },
      update: {
        slack_webhook_url: config.slack_webhook_url,
        enabled_types: config.enabled_types
      },
      create: {
        id: `nc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        organization_id: orgId,
        slack_webhook_url: config.slack_webhook_url,
        enabled_types: config.enabled_types
      }
    });
  }
}
