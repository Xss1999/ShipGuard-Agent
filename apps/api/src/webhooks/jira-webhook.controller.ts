import {
  Body,
  Controller,
  Headers,
  Inject,
  Post,
  Req,
  UnauthorizedException
} from "@nestjs/common";
import { Request } from "express";
import { timingSafeEqual } from "node:crypto";
import { JIRA_PROVIDER } from "@shipguard/shared";
import { apiOk } from "../common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "../persistence/shipguard-store.port";
import { stableId } from "../ids";
import { JiraWebhookService } from "./jira-webhook.service";

/** Jira webhook 负载中的 issue 信息 */
interface JiraWebhookPayload {
  /** 事件类型，例如 "jira:issue_created"、"jira:issue_updated" */
  webhookEvent?: string;
  /** 事件时间戳（用作 delivery id） */
  timestamp?: number;
  /** 受影响的 issue */
  issue?: {
    id?: string;
    key?: string;
    fields?: {
      summary?: string;
      issuetype?: { name?: string };
    };
    self?: string;
  };
  /** 触发事件的用户 */
  user?: {
    displayName?: string;
    emailAddress?: string;
  };
}

/** 常量时间字符串比较，防止时序侧信道攻击 */
function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    // 长度不一致时比较自身，避免长度泄露
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/** 需要触发分析的事件类型 */
const ANALYZABLE_EVENTS = new Set([
  "jira:issue_created",
  "jira:issue_updated"
]);

@Controller("/webhooks/jira")
export class JiraWebhookController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Inject("JIRA_WEBHOOK_SECRET") private readonly webhookSecret: string,
    private readonly jiraWebhookService: JiraWebhookService
  ) {}

  @Post()
  async receive(
    @Req() request: Request,
    @Body() body: JiraWebhookPayload,
    @Headers("x-jira-webhook-secret") secret: string | undefined
  ): Promise<unknown> {
    // 验证 webhook secret — 未配置时拒绝所有请求
    if (!this.webhookSecret) {
      throw new UnauthorizedException("Jira webhook secret not configured");
    }
    if (typeof secret !== "string" || !timingSafeCompare(this.webhookSecret, secret)) {
      throw new UnauthorizedException("Invalid Jira webhook secret");
    }

    const eventType = body.webhookEvent ?? "unknown";
    const issueKey = body.issue?.key ?? null;
    const issueTitle = body.issue?.fields?.summary ?? "";
    const deliveryId = String(body.timestamp ?? Date.now());

    // 存储 webhook 事件（防重）
    const event = await this.store.createWebhookEventIfNew({
      id: stableId("wh", `jira_${deliveryId}`),
      provider: JIRA_PROVIDER,
      deliveryId,
      eventType,
      action: eventType,
      payload: body
    });

    if (!event.created) {
      return apiOk(
        { received: true, duplicate: true },
        request
      );
    }

    // 处理可分析的事件
    if (issueKey && ANALYZABLE_EVENTS.has(eventType)) {
      await this.jiraWebhookService.handleIssueEvent(
        eventType,
        issueKey,
        issueTitle,
        /* organizationId 留空，由 service 根据 project key 推导 */ ""
      );
    }

    await this.store.markWebhookProcessed(deliveryId);
    return apiOk(
      {
        received: true,
        issue_key: issueKey,
        event_type: eventType
      },
      request
    );
  }
}
