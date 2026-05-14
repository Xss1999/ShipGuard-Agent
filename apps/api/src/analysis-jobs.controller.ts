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
  FindingStatus,
  FIX_CATEGORIES_LIST,
  AgentTaskType,
  TEST_TYPE_LIST
} from "@shipguard/shared";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { RequirePermission } from "./authz/rbac.guard";
import { ANALYSIS_QUEUE, AnalysisQueue } from "./queues/analysis-queue.port";
import { AGENT_TASK_QUEUE, AgentTaskQueue } from "./queues/agent-task-queue.port";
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
    @Inject(ANALYSIS_QUEUE) private readonly queue: AnalysisQueue,
    @Inject(AGENT_TASK_QUEUE) private readonly agentTaskQueue: AgentTaskQueue
  ) {}

  @Post("/api/v1/pull-requests/:prId/analysis-jobs")
  @RequirePermission("report:write")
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
  @RequirePermission("report:read")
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
  @RequirePermission("report:read")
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
  @RequirePermission("report:read")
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
  @RequirePermission("report:read")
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

  /** 触发低风险 finding 的自动修复 */
  @Post("/api/v1/analysis-jobs/:jobId/auto-fix")
  @RequirePermission("agent:create")
  async triggerAutoFix(
    @Param("jobId") jobId: string,
    @Body() body: { finding_ids?: string[]; fix_categories?: string[] },
    @Req() request: Request
  ): Promise<unknown> {
    // 1. 获取 analysis job
    const analysisJob = await this.store.getAnalysisJob(jobId);
    if (!analysisJob) {
      throw new NotFoundException("Analysis job not found");
    }

    // 2. 获取 report 和 findings
    const report = await this.store.getAnalysisReportByAnalysisJob(jobId);
    if (!report) {
      throw new NotFoundException("Analysis report not found");
    }

    const findings = (report.findings ?? []) as Array<{
      id?: string;
      severity: string;
      category: string;
      title: string;
      file_path: string | null;
      recommendation: string | null;
    }>;

    // 3. 过滤：只处理 severity <= medium 的 finding
    const eligibleFindings = findings.filter((f) => {
      // 只修复 low 和 medium severity
      if (f.severity !== "low" && f.severity !== "medium") {
        return false;
      }
      // 如果指定了 finding_ids，则进一步过滤
      if (body.finding_ids && body.finding_ids.length > 0) {
        const findingId = f.id ?? `${report.id}-finding-${findings.indexOf(f)}`;
        return body.finding_ids.includes(findingId);
      }
      return true;
    });

    if (eligibleFindings.length === 0) {
      throw new BadRequestException("No eligible findings for auto-fix");
    }

    // 如果指定了 fix_categories，验证它们
    if (body.fix_categories && body.fix_categories.length > 0) {
      const invalid = body.fix_categories.filter(
        (c) => !FIX_CATEGORIES_LIST.includes(c as typeof FIX_CATEGORIES_LIST[number])
      );
      if (invalid.length > 0) {
        throw new BadRequestException(
          `Invalid fix categories: ${invalid.join(", ")}`
        );
      }
    }

    const results: unknown[] = [];

    // 4. 对每个符合条件的 finding 创建 AutoFixRun 和 AgentTask
    for (const finding of eligibleFindings) {
      const fixCategory = body.fix_categories?.[0] ?? "lint_fix";
      const findingId = finding.id ?? `${report.id}-${findings.indexOf(finding)}`;

      // a. 创建 AutoFixRun 记录
      const autoFixRun = await this.store.createAutoFixRun({
        id: `afr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        organizationId: report.organizationId,
        findingId,
        analysisReportId: report.id,
        agentTaskId: null,
        fixCategory,
        status: "queued",
        patchRef: null,
        verificationResult: null,
        draftPrUrl: null,
      });

      // b. 创建 AgentTask
      const instructions = `Auto-fix finding: ${finding.title}\nCategory: ${finding.category}\nSeverity: ${finding.severity}\nFile: ${finding.file_path ?? "N/A"}\nRecommendation: ${finding.recommendation ?? "N/A"}\n\nFix the issue described above. Do not change any logic or behavior.`;
      
      const agentTaskResult = await this.store.createAgentTask({
        reportId: report.id,
        taskType: "implement_fix" as AgentTaskType,
        source: {
          finding_id: findingId,
          fix_category: fixCategory,
          auto_fix_run_id: autoFixRun.id,
        },
        instructions,
        provider: "opencode_cli",
      });

      if (agentTaskResult?.task) {
        // 关联 AutoFixRun 到 AgentTask
        await this.store.updateAutoFixRunStatus(autoFixRun.id, "queued", {
          agentTaskId: agentTaskResult.task.id,
        });

        // c. 入队
        await this.agentTaskQueue.enqueueAgentTask({
          agent_task_id: agentTaskResult.task.id,
          organization_id: report.organizationId,
          repository_id: report.repositoryId,
          pull_request_id: report.pullRequestId,
          report_id: report.id,
          head_sha: report.headSha ?? null,
        });
      }

      results.push({
        auto_fix_run_id: autoFixRun.id,
        finding_id: findingId,
        status: autoFixRun.status,
      });
    }

    return apiOk({ auto_fix_runs: results }, request);
  }

  /** 根据 finding 自动生成测试代码 */
  @Post("/api/v1/findings/:findingId/generate-test")
  @RequirePermission("agent:create")
  async generateTest(
    @Param("findingId") findingId: string,
    @Body() body: { test_types?: string[]; framework?: string },
    @Req() request: Request
  ): Promise<unknown> {
    // 1. 解析 findingId — 格式: "{reportId}-finding-{index}"
    const parsed = findingId.match(/^(.+)-finding-(\d+)$/);
    if (!parsed) {
      throw new BadRequestException("Invalid finding ID format. Expected: {reportId}-finding-{index}");
    }
    const reportId = parsed[1];
    const findingIndex = parseInt(parsed[2], 10);

    // 2. 获取 report
    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    // 3. 获取 finding
    const findings = (report.findings ?? []) as Array<{
      id?: string;
      severity: string;
      category: string;
      title: string;
      file_path: string | null;
      recommendation: string | null;
    }>;
    const finding = findings[findingIndex];
    if (!finding) {
      throw new NotFoundException("Finding not found at specified index");
    }

    // 4. 确认是 test_gap 类型（或至少允许）
    // 不强制，但 warn（通过 response 提示）

    // 5. 验证测试类型
    const testTypes = body.test_types && body.test_types.length > 0
      ? body.test_types.filter((t) => TEST_TYPE_LIST.includes(t as typeof TEST_TYPE_LIST[number]))
      : ["regression", "edge_case"];

    if (testTypes.length === 0) {
      throw new BadRequestException("No valid test types specified");
    }

    const framework = body.framework ?? "jest";

    // 6. 创建 TestGenerationRun 记录
    const testRunId = `tgr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const testRun = await this.store.createTestGenerationRun({
      id: testRunId,
      organizationId: report.organizationId,
      findingId,
      analysisReportId: report.id,
      agentTaskId: null,
      testTypes: testTypes as import("@shipguard/shared").TestType[],
      framework,
      status: "queued",
      testCode: null,
      testResult: null,
      coverageReport: null,
    });

    // 7. 构建 AgentTask instructions
    const instructions = [
      "You are a test generation agent. Generate test code for the following finding.",
      "",
      `Title: ${finding.title}`,
      `Category: ${finding.category}`,
      `Severity: ${finding.severity}`,
      `File: ${finding.file_path ?? "N/A"}`,
      `Recommendation: ${finding.recommendation ?? "N/A"}`,
      "",
      `Test types: ${testTypes.join(", ")}`,
      `Framework: ${framework}`,
      "",
      "Generate runnable test code that covers the scenarios described in the finding.",
      "Follow existing test patterns in the project.",
      "Output the test files in the project repository.",
    ].join("\n");

    // 8. 创建 AgentTask
    const agentTaskResult = await this.store.createAgentTask({
      reportId: report.id,
      taskType: "add_test" as AgentTaskType,
      source: {
        finding_id: findingId,
        test_types: testTypes,
        framework,
        test_generation_run_id: testRunId,
      },
      instructions,
      provider: "opencode_cli",
    });

    if (agentTaskResult?.task) {
      await this.store.updateTestGenerationRun(testRunId, {
        agentTaskId: agentTaskResult.task.id,
      });

      // 9. 入队
      await this.agentTaskQueue.enqueueAgentTask({
        agent_task_id: agentTaskResult.task.id,
        organization_id: report.organizationId,
        repository_id: report.repositoryId,
        pull_request_id: report.pullRequestId,
        report_id: report.id,
        head_sha: report.headSha ?? null,
      });
    }

    return apiOk(
      {
        test_generation_run_id: testRunId,
        finding_id: findingId,
        test_types: testTypes,
        framework,
        status: "queued",
      },
      request
    );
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
