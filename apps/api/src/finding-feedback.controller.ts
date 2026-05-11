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
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { FINDING_FEEDBACK_LABELS } from "@shipguard/shared";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";
import { RuleCandidateGenerator } from "./rule-candidate-generator.service";

@Controller()
export class FindingFeedbackController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly ruleCandidateGenerator: RuleCandidateGenerator
  ) {}

  @Post("/api/v1/reports/:reportId/findings/:findingIndex/feedback")
  async submitReportFindingFeedback(
    @Param("reportId") reportId: string,
    @Param("findingIndex") findingIndex: string,
    @Body() body: { feedback?: string; finding_title?: string; github_login?: string; comment?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const allowedSet = new Set<string>(FINDING_FEEDBACK_LABELS);
    if (!body.feedback || !allowedSet.has(body.feedback)) {
      throw new NotFoundException(`Invalid feedback. Must be one of: ${FINDING_FEEDBACK_LABELS.join(", ")}`);
    }

    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    const findings = report.findings ?? [];
    let idx: number;
    let resolvedTitle: string | undefined;

    if (findingIndex.startsWith("finding_")) {
      const byId = findings.findIndex((f: any) => f.id === findingIndex);
      if (byId === -1) {
        throw new NotFoundException("Finding not found by ID");
      }
      idx = byId;
      resolvedTitle = findings[byId]?.title;
    } else {
      idx = parseInt(findingIndex, 10);
      if (isNaN(idx) || idx < 0) {
        throw new NotFoundException("findingIndex must be a non-negative number or a finding ID");
      }
    }

    const finding = findings[idx];
    const findingTitle = body.finding_title ?? resolvedTitle ?? finding?.title ?? `Finding #${idx}`;

    const comment = body.comment?.slice(0, 2000) ?? null;
    const githubLogin = body.github_login ?? "anonymous";

    const record = await this.store.createFindingFeedback({
      reportId,
      findingIndex: idx,
      findingTitle,
      feedback: body.feedback,
      githubLogin,
      comment
    });

    await this.store.appendAuditLog({
      organizationId: report.organizationId,
      actorType: "internal",
      action: "finding_feedback_submitted",
      resourceType: "analysis_report",
      resourceId: reportId,
      metadata: {
        finding_index: idx,
        feedback: body.feedback,
        has_comment: Boolean(body.comment)
      }
    });

    this.ruleCandidateGenerator.generateFromFeedback(
      report.organizationId,
      reportId,
      idx,
      body.feedback
    ).catch(() => {});

    return apiOk(
      {
        id: record.id,
        report_id: record.reportId,
        finding_index: record.findingIndex,
        finding_title: record.findingTitle,
        feedback: record.feedback,
        github_login: record.githubLogin,
        comment: record.comment,
        created_at: record.createdAt.toISOString()
      },
      request
    );
  }

  @Get("/api/v1/reports/:reportId/finding-feedback-summary")
  async getSummary(
    @Param("reportId") reportId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    const summary = await this.store.getFindingFeedbackSummary(reportId);
    return apiOk(summary, request);
  }
}
