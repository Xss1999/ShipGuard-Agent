import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req
} from "@nestjs/common";
import { Request } from "express";
import { randomUUID } from "node:crypto";
import { apiOk } from "./common/api-response";
import { ReleaseAnalysisService } from "./release-analysis.service";
import { ReleaseGateService } from "./release-gate.service";
import { RollbackPlanService } from "./rollback-plan.service";
import { MonitoringPlanService } from "./monitoring-plan.service";
import { RequirePermission } from "./authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

@Controller()
export class ReleasesController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly analysisService: ReleaseAnalysisService,
    private readonly gateService: ReleaseGateService,
    private readonly rollbackPlanService: RollbackPlanService
  ) {}

  @Post("/api/v1/orgs/:orgId/releases")
  @RequirePermission("report:write")
  async create(
    @Param("orgId") orgId: string,
    @Body() body: {
      repository_id: string;
      version_tag: string;
      target_branch?: string;
      head_sha?: string;
      release_type?: string;
      included_pr_ids?: string[];
    },
    @Req() request: Request
  ): Promise<unknown> {
    if (!body?.repository_id || !body?.version_tag) {
      throw new NotFoundException("repository_id and version_tag are required");
    }

    const release = await this.analysisService.createRelease(
      orgId,
      body.repository_id,
      {
        versionTag: body.version_tag,
        targetBranch: body.target_branch,
        headSha: body.head_sha,
        releaseType: body.release_type,
        includedPrIds: body.included_pr_ids
      }
    );

    await this.store.appendAuditLog({
      organizationId: orgId,
      actorType: "internal",
      action: "release_created",
      resourceType: "release",
      resourceId: release.id,
      metadata: {
        version_tag: release.versionTag,
        repository_id: body.repository_id
      }
    });

    return apiOk(toReleaseDto(release), request);
  }

  @Get("/api/v1/orgs/:orgId/releases")
  @RequirePermission("report:read")
  async listByOrg(
    @Param("orgId") orgId: string,
    @Query() query: { repository_id?: string; status?: string; cursor?: string; limit?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const limit = Math.min(Math.max(parseInt(query.limit ?? "50", 10) || 50, 1), 200);
    const result = await this.store.listReleasesByOrganization(
      orgId,
      { repositoryId: query.repository_id, status: query.status },
      { cursor: query.cursor, limit }
    );
    return apiOk({
      items: result.items.map(toReleaseDto),
      next_cursor: result.next_cursor,
      has_more: result.has_more
    }, request);
  }

  @Get("/api/v1/releases/:releaseId")
  @RequirePermission("report:read")
  async get(
    @Param("releaseId") releaseId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const release = await this.store.getRelease(releaseId);
    if (!release) {
      throw new NotFoundException("Release not found");
    }
    return apiOk(toReleaseDto(release), request);
  }

  @Post("/api/v1/releases/:releaseId/analyze")
  @RequirePermission("report:write")
  async analyze(
    @Param("releaseId") releaseId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const { report, rolloutPlan } = await this.analysisService.analyzeRelease(releaseId);

    await this.store.appendAuditLog({
      organizationId: report.organizationId,
      actorType: "internal",
      action: "release_analyzed",
      resourceType: "release",
      resourceId: releaseId,
      metadata: {
        risk_level: report.riskLevel,
        recommendation: report.releaseRecommendation
      }
    });

    return apiOk({
      report: toReleaseReportDto(report),
      rollout_plan: toRolloutPlanDto(rolloutPlan)
    }, request);
  }

  @Get("/api/v1/releases/:releaseId/report")
  @RequirePermission("report:read")
  async getReport(
    @Param("releaseId") releaseId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const report = await this.store.getReleaseReport(releaseId);
    if (!report) {
      throw new NotFoundException("Release report not found. Run analyze first.");
    }
    return apiOk(toReleaseReportDto(report), request);
  }

  @Get("/api/v1/releases/:releaseId/rollout-plan")
  @RequirePermission("report:read")
  async getRolloutPlan(
    @Param("releaseId") releaseId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const plan = await this.store.getRolloutPlan(releaseId);
    if (!plan) {
      throw new NotFoundException("Rollout plan not found. Run analyze first.");
    }
    return apiOk(toRolloutPlanDto(plan), request);
  }

  @Get("/api/v1/releases/:releaseId/rollback-plan")
  @RequirePermission("report:read")
  async getRollbackPlanEndpoint(
    @Param("releaseId") releaseId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const plan = await this.rollbackPlanService.getRollbackPlan(releaseId);
    if (!plan) {
      throw new NotFoundException("Rollback plan not found. Run analyze first.");
    }
    return apiOk({
      id: plan.id,
      release_id: plan.releaseId,
      organization_id: plan.organizationId,
      code_rollback: plan.codeRollback,
      config_rollback: plan.configRollback,
      feature_flag_rollback: plan.featureFlagRollback,
      database_rollback: plan.databaseRollback,
      data_repair: plan.dataRepair,
      verification_steps: plan.verificationSteps,
      owners: plan.owners,
      estimated_minutes: plan.estimatedMinutes,
      risks: plan.risks,
      created_at: plan.createdAt?.toISOString?.() ?? null,
      updated_at: plan.updatedAt?.toISOString?.() ?? null
    }, request);
  }

  @Get("/api/v1/releases/:releaseId/release-gate-status")
  @RequirePermission("report:read")
  async getGateStatus(
    @Param("releaseId") releaseId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const release = await this.store.getRelease(releaseId);
    if (!release) {
      throw new NotFoundException("Release not found");
    }

    let gateStatus;
    try {
      gateStatus = await this.gateService.checkGateStatus(releaseId);
    } catch (err: any) {
      throw new NotFoundException(err?.message ?? "Unable to check gate status");
    }

    // 追加审计日志
    await this.gateService.appendGateCheckAuditLog(release, gateStatus);

    return apiOk(gateStatus, request);
  }
}

function toReleaseDto(r: any): unknown {
  return {
    id: r.id,
    organization_id: r.organizationId,
    repository_id: r.repositoryId,
    version_tag: r.versionTag,
    target_branch: r.targetBranch,
    head_sha: r.headSha,
    status: r.status,
    release_type: r.releaseType,
    included_pr_ids: r.includedPrIds ?? [],
    release_recommendation: r.releaseRecommendation,
    risk_summary: r.riskSummary,
    created_by: r.createdBy,
    released_at: r.releasedAt?.toISOString?.() ?? null,
    rolled_back_at: r.rolledBackAt?.toISOString?.() ?? null,
    created_at: r.createdAt?.toISOString?.() ?? null,
    updated_at: r.updatedAt?.toISOString?.() ?? null
  };
}

function toReleaseReportDto(r: any): unknown {
  return {
    id: r.id,
    organization_id: r.organizationId,
    repository_id: r.repositoryId,
    release_id: r.releaseId,
    risk_level: r.riskLevel,
    release_recommendation: r.releaseRecommendation,
    included_prs: r.includedPrs ?? [],
    migration_risks: r.migrationRisks ?? [],
    feature_flag_recommendations: r.featureFlagRecommendations ?? [],
    monitoring_plan: r.monitoringPlan ?? [],
    risk_justification: r.riskJustification,
    source_refs: r.sourceRefs ?? [],
    generated_at: r.generatedAt?.toISOString?.() ?? null,
    created_at: r.createdAt?.toISOString?.() ?? null,
    updated_at: r.updatedAt?.toISOString?.() ?? null
  };
}

function toRolloutPlanDto(r: any): unknown {
  return {
    id: r.id,
    organization_id: r.organizationId,
    repository_id: r.repositoryId,
    release_id: r.releaseId,
    rollout_strategy: r.rolloutStrategy,
    rollout_steps: r.rolloutSteps ?? [],
    rollback_steps: r.rollbackSteps ?? [],
    approval_requirements: r.approvalRequirements ?? [],
    rollback_triggers: r.rollbackTriggers ?? [],
    estimated_duration_minutes: r.estimatedDurationMinutes,
    uncertainty_notes: r.uncertaintyNotes ?? [],
    created_at: r.createdAt?.toISOString?.() ?? null,
    updated_at: r.updatedAt?.toISOString?.() ?? null
  };
}
