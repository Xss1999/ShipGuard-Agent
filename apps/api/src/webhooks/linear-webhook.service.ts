import {
  Inject,
  Injectable,
  Logger,
  Optional,
} from "@nestjs/common";
import { LINEAR_PROVIDER, PlanSource } from "@shipguard/shared";
import { stableId } from "../ids";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
} from "../persistence/shipguard-store.port";
import {
  PLAN_ANALYSIS_QUEUE,
  PlanAnalysisQueue,
} from "../queues/plan-analysis-queue.port";

/** Linear webhook 中可触发计划分析的事件 action */
const ANALYZABLE_ISSUE_ACTIONS = new Set(["create", "update"]);

export interface LinearWebhookEnvelope {
  deliveryId: string;
  eventType: string;
  action: string | null;
  payload: Record<string, unknown>;
}

export interface LinearWebhookResult {
  duplicate: boolean;
  processed: boolean;
}

@Injectable()
export class LinearWebhookService {
  private readonly logger = new Logger(LinearWebhookService.name);

  constructor(
    @Inject(SHIPGUARD_STORE)
    private readonly store: ShipGuardStore,
    @Optional()
    @Inject(PLAN_ANALYSIS_QUEUE)
    private readonly planAnalysisQueue?: PlanAnalysisQueue
  ) {}

  async handle(envelope: LinearWebhookEnvelope): Promise<LinearWebhookResult> {
    // 幂等：通过 deliveryId 去重
    const event = await this.store.createWebhookEventIfNew({
      id: stableId("wh", envelope.deliveryId),
      provider: LINEAR_PROVIDER,
      deliveryId: envelope.deliveryId,
      eventType: envelope.eventType,
      action: envelope.action ?? null,
      payload: envelope.payload,
    });

    if (!event.created) {
      return { duplicate: true, processed: false };
    }

    let organizationId: string | null = null;

    // 处理 Issue 事件
    if (
      envelope.eventType === "Issue" &&
      envelope.action &&
      ANALYZABLE_ISSUE_ACTIONS.has(envelope.action)
    ) {
      const payload = envelope.payload;

      // 从 payload 中提取数据
      const issueData = (payload.data ?? payload) as Record<string, unknown>;
      const issueId = String(issueData.id ?? "");
      const issueTitle = String(issueData.title ?? "");
      const issueUrl = String(issueData.url ?? "");

      // Linear 的 organizationId（Linear 侧的 ID）
      const linearOrgId =
        typeof payload.organizationId === "string"
          ? payload.organizationId
          : String(issueData.teamId ?? "");

      // 构造 ShipGuard 内部的 ID
      organizationId = stableId("org", `linear_${linearOrgId}`);
      const repositoryId = stableId("repo", `linear_${linearOrgId}`);
      const planId = stableId("plan", issueId);

      try {
        // 创建或更新工程计划
        await this.store.upsertEngineeringPlan({
          id: planId,
          organizationId,
          repositoryId,
          sourceType: "linear_issue" as PlanSource,
          sourceId: issueId,
          sourceUrl: issueUrl || null,
          status: "draft",
          requirementSummary: issueTitle || "Untitled Linear Issue",
        });

        // 入队计划分析任务
        await this.planAnalysisQueue?.enqueue({
          plan_id: planId,
          organization_id: organizationId,
          repository_id: repositoryId,
          source_type: "linear_issue",
          source_id: issueId,
        });

        // 记录审计日志
        await this.store.appendAuditLog({
          organizationId,
          actorType: "linear",
          action: "engineering_plan.created",
          resourceType: "engineering_plan",
          resourceId: planId,
          metadata: {
            delivery_id: envelope.deliveryId,
            issue_id: issueId,
            issue_title: issueTitle,
            linear_org_id: linearOrgId,
          },
        });
      } catch (err) {
        this.logger.error(
          `Failed to process Linear Issue event: ${(err as Error).message}`,
          (err as Error).stack
        );
        // 不抛出异常，避免 webhook 返回 500 导致 Linear 重试
      }
    }

    await this.store.markWebhookProcessed(envelope.deliveryId);
    return { duplicate: false, processed: organizationId !== null };
  }
}
