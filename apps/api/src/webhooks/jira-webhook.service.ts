import { Inject, Injectable, Optional } from "@nestjs/common";
import { PlanSource } from "@shipguard/shared";
import { stableId } from "../ids";
import { PLAN_ANALYSIS_QUEUE, PlanAnalysisQueue } from "../queues/plan-analysis-queue.port";
import { SHIPGUARD_STORE, ShipGuardStore } from "../persistence/shipguard-store.port";

@Injectable()
export class JiraWebhookService {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Optional()
    @Inject(PLAN_ANALYSIS_QUEUE)
    private readonly planAnalysisQueue?: PlanAnalysisQueue
  ) {}

  /**
   * 处理 Jira issue 事件（issue_created / issue_updated）
   *
   * 触发工程计划分析管道：创建/更新 plan 并加入 plan analysis 队列
   */
  async handleIssueEvent(
    eventType: string,
    issueKey: string,
    issueTitle: string,
    organizationId: string
  ): Promise<void> {
    // 从 issue key 提取 project key（例如 "PROJ-123" -> "PROJ"）
    const projectKey = issueKey.split("-")[0] ?? issueKey;
    // 注意: orgId 由 project key 推导，不同 Jira 实例使用相同 project key 会导致 orgId 碰撞
    // 这是当前阶段的简化设计，后续需接入真实组织映射
    const orgId = organizationId || stableId("org", projectKey);
    const repoId = stableId("repo", `${projectKey}_jira`);

    // 创建或更新工程计划
    const planId = stableId("plan", issueKey);
    await this.store.upsertEngineeringPlan({
      id: planId,
      organizationId: orgId,
      repositoryId: repoId,
      sourceType: "jira_issue" as PlanSource,
      sourceId: issueKey,
      sourceUrl: `${process.env.JIRA_INSTANCE_URL ?? ""}/browse/${issueKey}`,
      status: "draft",
      requirementSummary: issueTitle || `Jira issue: ${issueKey}`
    });

    // 加入 plan analysis 队列
    await this.planAnalysisQueue?.enqueue({
      plan_id: planId,
      organization_id: orgId,
      repository_id: repoId,
      source_type: "jira_issue",
      source_id: issueKey
    });
  }
}
