import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { RequirePermission } from "./authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";
import type { EngineeringPlanDto, PlanSource, PlanStatus } from "@shipguard/shared";

@Controller()
export class PlansController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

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
