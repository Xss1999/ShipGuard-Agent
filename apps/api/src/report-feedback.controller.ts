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
import {
  REPORT_FEEDBACK_LABELS,
  ReportFeedbackLabel,
  ReportFeedbackRating
} from "@shipguard/shared";

interface SubmitFeedbackBody {
  rating: string;
  github_login?: string;
  comment?: string;
  labels?: string[];
}
import { RequirePermission } from "./authz/rbac.guard";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

const VALID_RATINGS: ReportFeedbackRating[] = [
  "accurate",
  "partially_useful",
  "incorrect"
];

@Controller()
export class ReportFeedbackController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  @Post("/api/v1/reports/:reportId/feedback")
  @RequirePermission("report:feedback")
  async submitFeedback(
    @Param("reportId") reportId: string,
    @Body() body: SubmitFeedbackBody,
    @Req() request: Request
  ): Promise<unknown> {
    if (!VALID_RATINGS.includes(body.rating as ReportFeedbackRating)) {
      throw new NotFoundException("Invalid rating");
    }

    const comment = body.comment?.slice(0, 2000) ?? null;
    const labels = normalizeLabels(body.labels);
    const githubLogin = body.github_login ?? "anonymous";

    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    const feedback = await this.store.createReportFeedback({
      reportId,
      githubLogin,
      rating: body.rating as ReportFeedbackRating,
      comment,
      labels
    });

    if (!feedback) {
      throw new NotFoundException("Report not found");
    }

    await this.store.appendAuditLog({
      organizationId: report.organizationId,
      actorType: "internal",
      action: "report_feedback_submitted",
      resourceType: "analysis_report",
      resourceId: reportId,
      metadata: {
        rating: body.rating,
        has_comment: Boolean(body.comment),
        labels
      }
    });

    return apiOk(feedback, request);
  }

  @Get("/api/v1/reports/:reportId/feedback-summary")
  @RequirePermission("report:feedback")
  async getFeedbackSummary(
    @Param("reportId") reportId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const report = await this.store.getAnalysisReport(reportId);
    if (!report) {
      throw new NotFoundException("Report not found");
    }

    const summary = await this.store.getReportFeedbackSummary(reportId);
    return apiOk(summary, request);
  }
}

function normalizeLabels(value: unknown): ReportFeedbackLabel[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const allowed = new Set<string>(REPORT_FEEDBACK_LABELS);
  return value
    .filter(
      (label): label is ReportFeedbackLabel =>
        typeof label === "string" && allowed.has(label)
    )
    .slice(0, 10);
}
