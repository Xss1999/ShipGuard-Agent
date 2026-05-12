import {
  Body,
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards
} from "@nestjs/common";
import {
  AnalysisJobDetailDto,
  AnalysisReportDto,
  GithubCheckRunDto,
  FindingStatus
} from "@shipguard/shared";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { RequirePermission } from "./authz/rbac.guard";
import { ANALYSIS_QUEUE, AnalysisQueue } from "./queues/analysis-queue.port";
import {
  AnalysisJobRecord,
  AnalysisReportRecord,
  GithubCheckRunRecord,
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

interface ManualAnalysisJobBody {
  reason?: string;
  mode?: string;
}

@Controller()
export class AnalysisJobsController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Inject(ANALYSIS_QUEUE) private readonly queue: AnalysisQueue
  ) {}

  @Post("/api/v1/pull-requests/:prId/analysis-jobs")
  async createManual(
    @Param("prId") pullRequestId: string,
    @Body() body: ManualAnalysisJobBody,
    @Req() request: Request
  ): Promise<unknown> {
    const result = await this.store.createManualAnalysisJob({
      pullRequestId,
      triggerRef: body.reason ?? "manual_rerun",
      mode: body.mode ?? "full"
    });

    if (!result) {
      throw new NotFoundException("Pull request not found");
    }

    if (result.analysisJobCreated) {
      await this.queue.enqueueAnalysisJob({
        analysis_job_id: result.analysisJob.id,
        organization_id: result.analysisJob.organizationId,
        repository_id: result.analysisJob.repositoryId,
        pull_request_id: result.analysisJob.pullRequestId,
        head_sha: result.analysisJob.headSha ?? null
      });
    }

    await this.store.appendAuditLog({
      organizationId: result.analysisJob.organizationId,
      actorType: "internal",
      action: "manual_rerun_requested",
      resourceType: "pull_request",
      resourceId: result.analysisJob.pullRequestId,
      metadata: {
        analysis_job_id: result.analysisJob.id,
        analysis_job_created: result.analysisJobCreated,
        trigger_ref: body.reason ?? "manual_rerun"
      }
    });

    return apiOk(toAnalysisJobDetailDto(result.analysisJob), request);
  }

  @Get("/api/v1/analysis-jobs/:jobId")
  async get(
    @Param("jobId") analysisJobId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const analysisJob = await this.store.getAnalysisJob(analysisJobId);
    if (!analysisJob) {
      throw new NotFoundException("Analysis job not found");
    }

    return apiOk(toAnalysisJobDetailDto(analysisJob), request);
  }

  @Get("/api/v1/analysis-jobs/:jobId/report")
  async getReport(
    @Param("jobId") analysisJobId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const report = await this.store.getAnalysisReportByAnalysisJob(
      analysisJobId
    );
    if (!report) {
      throw new NotFoundException("Analysis report not found");
    }

    return apiOk(toAnalysisReportDto(report), request);
  }

  @Get("/api/v1/reports/:reportId")
  async getReportById(
    @Param("reportId") reportId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new NotFoundException("Analysis report not found");
    }

    return apiOk(toAnalysisReportDto(report), request);
  }

  @Get("/api/v1/reports/:reportId/github-check")
  async getGithubCheckForReport(
    @Param("reportId") reportId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const checkRun = await this.store.getGithubCheckRunByReport(reportId);
    if (!checkRun) {
      throw new NotFoundException("GitHub Check run not found");
    }

    return apiOk(toGithubCheckRunDto(checkRun), request);
  }

  /** 更新报告中指定 finding 的状态 */
  @Patch("/api/v1/reports/:reportId/findings/:findingIndex/status")
  @RequirePermission("report:feedback")
  async updateFindingStatus(
    @Param("reportId") reportId: string,
    @Param("findingIndex") findingIndexStr: string,
    @Body() body: { status: string },
    @Req() request: Request
  ): Promise<unknown> {
    // 只允许这三种状态变更
    const validStatuses: FindingStatus[] = ["acknowledged", "dismissed", "fixed"];
    if (!validStatuses.includes(body.status as FindingStatus)) {
      throw new BadRequestException(
        `Invalid status. Must be one of: ${validStatuses.join(", ")}`
      );
    }
    const findingIndex = parseInt(findingIndexStr, 10);
    if (isNaN(findingIndex) || findingIndex < 0) {
      throw new BadRequestException("Invalid finding index");
    }
    const updated = await this.store.updateFindingStatus(
      reportId,
      findingIndex,
      body.status as FindingStatus
    );
    if (!updated) {
      throw new NotFoundException("Report or finding not found");
    }
    return apiOk(toAnalysisReportDto(updated), request);
  }
}

export function toAnalysisJobDetailDto(
  analysisJob: AnalysisJobRecord
): AnalysisJobDetailDto {
  return {
    id: analysisJob.id,
    status: analysisJob.status,
    head_sha: analysisJob.headSha ?? null,
    retry_count: analysisJob.retryCount,
    started_at: analysisJob.startedAt?.toISOString() ?? null,
    finished_at: analysisJob.finishedAt?.toISOString() ?? null,
    error_code: analysisJob.errorCode ?? null,
    error_message: analysisJob.errorMessage ?? null,
    context_version: analysisJob.contextVersion ?? null
  };
}

export function toGithubCheckRunDto(
  checkRun: GithubCheckRunRecord
): GithubCheckRunDto {
  return {
    id: checkRun.id,
    organization_id: checkRun.organizationId,
    repository_id: checkRun.repositoryId,
    pull_request_id: checkRun.pullRequestId,
    analysis_job_id: checkRun.analysisJobId,
    analysis_report_id: checkRun.analysisReportId,
    head_sha: checkRun.headSha ?? null,
    check_run_id: checkRun.checkRunId ?? null,
    status: checkRun.status,
    conclusion: checkRun.conclusion ?? null,
    details_url: checkRun.detailsUrl,
    publish_error: checkRun.publishError ?? null,
    retry_count: checkRun.retryCount,
    published_at: checkRun.publishedAt?.toISOString() ?? null
  };
}

export function toAnalysisReportDto(
  report: AnalysisReportRecord
): AnalysisReportDto {
  return {
    id: report.id,
    organization_id: report.organizationId,
    repository_id: report.repositoryId,
    pull_request_id: report.pullRequestId,
    analysis_job_id: report.analysisJobId,
    head_sha: report.headSha ?? null,
    evidence_pack_version: report.evidencePackVersion,
    summary: report.summary,
    risk_level: report.riskLevel,
    recommendation: report.recommendation,
    findings: report.findings,
    missing_tests: report.missingTests,
    evidence_pack: report.evidencePack,
    prompt_versions: report.promptVersions,
    model_info: report.modelInfo,
    validation_errors: report.validationErrors,
    uncertainty_notes: report.uncertaintyNotes ?? [],
    generated_at: report.generatedAt.toISOString()
  };
}
