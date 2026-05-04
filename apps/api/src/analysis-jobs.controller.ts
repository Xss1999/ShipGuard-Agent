import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req
} from "@nestjs/common";
import { AnalysisJobDetailDto, AnalysisReportDto } from "@shipguard/shared";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { ANALYSIS_QUEUE, AnalysisQueue } from "./queues/analysis-queue.port";
import {
  AnalysisJobRecord,
  AnalysisReportRecord,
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

    await this.queue.enqueueAnalysisJob({
      analysis_job_id: result.analysisJob.id,
      organization_id: result.analysisJob.organizationId,
      repository_id: result.analysisJob.repositoryId,
      pull_request_id: result.analysisJob.pullRequestId,
      head_sha: result.analysisJob.headSha ?? null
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
    generated_at: report.generatedAt.toISOString()
  };
}
