import {
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Body,
  NotFoundException,
  BadRequestException,
  Req,
  Query
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import { RefactorPlannerService } from "./refactor-planner.service";
import type { RefactorPlanDto } from "@shipguard/shared";
import type { RefactorPlanRecord } from "../persistence/shipguard-store.port";

@Controller()
export class RefactorPlannerController {
  constructor(
    private readonly refactorPlanner: RefactorPlannerService
  ) {}

  /** 创建重构计划 */
  @Post("/api/v1/orgs/:orgId/repos/:repoId/refactor-plans")
  @RequirePermission("repo:rules")
  async createPlan(
    @Param("orgId") orgId: string,
    @Param("repoId") repoId: string,
    @Body() body: { goal: string; target_modules: string[] },
    @Req() request?: Request
  ): Promise<unknown> {
    if (!body.goal || typeof body.goal !== "string" || body.goal.trim().length === 0) {
      throw new BadRequestException("goal is required");
    }
    if (
      !body.target_modules ||
      !Array.isArray(body.target_modules) ||
      body.target_modules.length === 0
    ) {
      throw new BadRequestException("target_modules must be a non-empty array");
    }
    if (body.target_modules.some((m) => typeof m !== "string" || m.trim().length === 0)) {
      throw new BadRequestException("all target_modules entries must be non-empty strings");
    }

    const plan = await this.refactorPlanner.createPlan(
      orgId,
      repoId,
      {
        goal: body.goal.trim(),
        target_modules: body.target_modules.map((m) => m.trim())
      },
      (request as any)?.actor?.userId
    );

    return apiOk(toPlanDto(plan), request!);
  }

  /** 查看重构计划 */
  @Get("/api/v1/refactor-plans/:planId")
  @RequirePermission("report:read")
  async getPlan(
    @Param("planId") planId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const plan = await this.refactorPlanner.getPlan(planId);
    if (!plan) {
      return apiOk(null, request!);
    }
    return apiOk(toPlanDto(plan), request!);
  }

  /** 列出仓库的重构计划 */
  @Get("/api/v1/repos/:repoId/refactor-plans")
  @RequirePermission("report:read")
  async listPlans(
    @Param("repoId") repoId: string,
    @Query("limit") limitStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = Math.min(Math.max(parseInt(limitStr ?? "20", 10) || 20, 1), 100);
    const plans = await this.refactorPlanner.listPlans(repoId, limit);
    return apiOk({ items: plans.map(toPlanDto) }, request!);
  }

  /** 审批计划 */
  @Post("/api/v1/refactor-plans/:planId/approve")
  @RequirePermission("repo:rules")
  async approvePlan(
    @Param("planId") planId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    await this.refactorPlanner.approvePlan(planId);
    const plan = await this.refactorPlanner.getPlan(planId);
    return apiOk(toPlanDto(plan!), request!);
  }

  /** 取消计划 */
  @Post("/api/v1/refactor-plans/:planId/cancel")
  @RequirePermission("repo:rules")
  async cancelPlan(
    @Param("planId") planId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    await this.refactorPlanner.cancelPlan(planId);
    const plan = await this.refactorPlanner.getPlan(planId);
    return apiOk(toPlanDto(plan!), request!);
  }
}

function toPlanDto(plan: RefactorPlanRecord): RefactorPlanDto {
  return {
    id: plan.id,
    organization_id: plan.organizationId,
    repository_id: plan.repositoryId,
    goal: plan.goal,
    target_modules: plan.targetModules as string[],
    phases: plan.phases as RefactorPlanDto["phases"],
    compatibility_boundaries: plan.compatibilityBoundaries as string[],
    risk_paths: plan.riskPaths as string[],
    owner_suggestions: plan.ownerSuggestions as string[],
    status: plan.status,
    created_by: plan.createdBy,
    created_at: plan.createdAt?.toISOString?.() ?? new Date().toISOString(),
    updated_at: plan.updatedAt?.toISOString?.() ?? new Date().toISOString()
  };
}
