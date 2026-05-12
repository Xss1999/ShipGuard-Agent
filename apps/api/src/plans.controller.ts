import {
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Body,
  BadRequestException,
  NotFoundException,
  ForbiddenException
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { RequirePermission } from "./authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";
import { PLAN_ANALYSIS_QUEUE, PlanAnalysisQueue } from "./queues/plan-analysis-queue.port";
import type { EngineeringPlanDto, PlanSource, PlanStatus } from "@shipguard/shared";
import { PLAN_STATUSES } from "@shipguard/shared";

@Controller()
export class PlansController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Inject(PLAN_ANALYSIS_QUEUE) private readonly planAnalysisQueue: PlanAnalysisQueue
  ) {}

  @Get("/api/v1/orgs/:orgId/plans")
  @RequirePermission("report:read")
  async listPlans(
    @Param("orgId") orgId: string,
    @Query("status") status?: string,
    @Query("source_type") sourceType?: string,
    @Query("cursor") cursor?: string,
    @Query("limit") limitStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = Math.min(Math.max(parseInt(limitStr ?? "20", 10) || 20, 1), 100);
    const result = await this.store.listEngineeringPlansByOrganization(
      orgId,
      {
        status: status as PlanStatus | undefined,
        sourceType: sourceType as PlanSource | undefined
      },
      { cursor: cursor || undefined, limit }
    );
    return apiOk({
      items: result.items.map(toPlanDto),
      next_cursor: result.next_cursor,
      has_more: result.has_more
    }, request!);
  }

  @Get("/api/v1/plans/:planId")
  @RequirePermission("report:read")
  async getPlan(
    @Param("planId") planId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const plan = await this.store.getEngineeringPlan(planId);
    if (!plan) {
      return apiOk(null, request!);
    }
    return apiOk(toPlanDto(plan), request!);
  }

  @Patch("/api/v1/plans/:planId/status")
  @RequirePermission("repo:rules")
  async updatePlanStatus(
    @Param("planId") planId: string,
    @Body() body: { status: string },
    @Req() request?: Request
  ): Promise<unknown> {
    const validStatuses: PlanStatus[] = ["adopted", "dismissed"];
    if (!validStatuses.includes(body.status as PlanStatus)) {
      throw new BadRequestException(`Invalid status. Must be one of: ${validStatuses.join(", ")}`);
    }

    const plan = await this.store.getEngineeringPlan(planId);
    if (!plan) {
      throw new NotFoundException(`Plan not found: ${planId}`);
    }
    if (plan.status !== "ready") {
      throw new BadRequestException(`Plan status must be 'ready' to adopt/dismiss, current status: ${plan.status}`);
    }

    const updated = await this.store.updateEngineeringPlanStatus(planId, body.status as PlanStatus);
    return apiOk(toPlanDto(updated!), request!);
  }

  @Post("/api/v1/plans/:planId/re-analyze")
  @RequirePermission("repo:rules")
  async reAnalyzePlan(
    @Param("planId") planId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const plan = await this.store.getEngineeringPlan(planId);
    if (!plan) {
      throw new NotFoundException(`Plan not found: ${planId}`);
    }
    if (plan.status === "analyzing") {
      throw new BadRequestException("Plan is already being analyzed");
    }

    await this.store.updateEngineeringPlanStatus(planId, "draft");

    await this.planAnalysisQueue.enqueue({
      plan_id: plan.id,
      organization_id: plan.organizationId,
      repository_id: plan.repositoryId,
      source_type: plan.sourceType,
      source_id: plan.sourceId
    });

    const updated = await this.store.getEngineeringPlan(planId);
    return apiOk(toPlanDto(updated!), request!);
  }
}

function toPlanDto(plan: any): EngineeringPlanDto {
  return {
    id: plan.id,
    organization_id: plan.organizationId,
    repository_id: plan.repositoryId,
    source_type: plan.sourceType,
    source_id: plan.sourceId,
    source_url: plan.sourceUrl,
    status: plan.status,
    requirement_summary: plan.requirementSummary,
    clarifying_questions: plan.clarifyingQuestions ?? [],
    affected_modules: plan.affectedModules ?? [],
    risk_paths: plan.riskPaths ?? [],
    relevant_history: plan.relevantHistory ?? [],
    recommended_steps: plan.recommendedSteps ?? [],
    test_plan: plan.testPlan ?? [],
    owner_suggestions: plan.ownerSuggestions ?? [],
    agent_suitability: plan.agentSuitability ?? null,
    uncertainty_notes: plan.uncertaintyNotes ?? [],
    source_refs: plan.sourceRefs ?? [],
    plan_version: plan.planVersion,
    created_at: plan.createdAt?.toISOString?.() ?? new Date().toISOString(),
    updated_at: plan.updatedAt?.toISOString?.() ?? new Date().toISOString()
  };
}
