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

@Controller()
export class ReportsController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get("/api/v1/orgs/:orgId/reports")
  @RequirePermission("report:read")
  async listReports(
    @Param("orgId") orgId: string,
    @Query("risk_level") riskLevel?: string,
    @Query("repository_id") repositoryId?: string,
    @Query("recommendation") recommendation?: string,
    @Query("finding_severity") findingSeverity?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("search") search?: string,
    @Query("sort") sort?: string,
    @Query("cursor") cursor?: string,
    @Query("limit") limitStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = Math.min(Math.max(parseInt(limitStr ?? "20", 10) || 20, 1), 100);
    const validSort = sort === "risk" ? "risk" : "newest";
    const validRisk = riskLevel ?? undefined;
    const validRec = recommendation ?? undefined;
    const validRepo = repositoryId ?? undefined;
    const validFindSev = findingSeverity ?? undefined;
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    const validSearch = search?.trim() || undefined;
    const validCursor = cursor?.trim() || undefined;

    const result = await this.store.listAnalysisReports(orgId, {
      riskLevel: validRisk,
      repositoryId: validRepo,
      recommendation: validRec,
      findingSeverity: validFindSev,
      from: fromDate && Number.isFinite(fromDate.getTime()) ? fromDate : undefined,
      to: toDate && Number.isFinite(toDate.getTime()) ? toDate : undefined,
      search: validSearch,
      sort: validSort,
      cursor: validCursor,
      limit
    });

    return apiOk(
      {
        items: result.items.map(toReportListItem),
        next_cursor: result.next_cursor,
        has_more: result.has_more
      },
      request!
    );
  }
}

function toReportListItem(row: any) {
  return {
    id: row.id,
    organization_id: row.organizationId,
    repository_id: row.repositoryId,
    pull_request_id: row.pullRequestId,
    head_sha: row.headSha,
    risk_level: row.riskLevel,
    recommendation: row.recommendation,
    summary: row.summary,
    findings: row.findings,
    generated_at: row.generatedAt instanceof Date ? row.generatedAt.toISOString() : row.generatedAt,
    pull_request_number: row.pullRequestNumber,
    pull_request_title: row.pullRequestTitle,
    pull_request_author: row.pullRequestAuthor,
    pull_request_state: row.pullRequestState,
    repository_full_name: row.repositoryFullName,
    finding_count: row.findingCount,
    has_feedback: row.hasFeedback
  };
}
