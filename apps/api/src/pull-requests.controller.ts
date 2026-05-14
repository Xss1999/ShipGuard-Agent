import { Controller, Get, Inject, NotFoundException, Param, Query, Req } from "@nestjs/common";
import { RequirePermission } from "./authz/rbac.guard";
import { PullRequestDetailDto, PullRequestListItemDto } from "@shipguard/shared";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import { toAnalysisReportDto } from "./analysis-jobs.controller";
import {
  PullRequestRecord,
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

@Controller()
export class PullRequestsController {
  constructor(@Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore) {}

  @Get("/api/v1/repositories/:repoId/pull-requests")
  @RequirePermission("report:read")
  async list(
    @Param("repoId") repositoryId: string,
    @Query() query: { cursor?: string; limit?: string },
    @Req() request: Request
  ): Promise<unknown> {
    const limit = Math.min(Math.max(parseInt(query.limit ?? "50", 10) || 50, 1), 200);
    const result = await this.store.listPullRequestsByRepository(
      repositoryId,
      { cursor: query.cursor, limit }
    );

    return apiOk(
      {
        items: result.items.map(toPullRequestListItemDto),
        next_cursor: result.next_cursor,
        has_more: result.has_more
      },
      request
    );
  }

  @Get("/api/v1/pull-requests/:prId")
  @RequirePermission("report:read")
  async get(
    @Param("prId") pullRequestId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const pullRequest = await this.store.getPullRequest(pullRequestId);
    if (!pullRequest) {
      throw new NotFoundException("Pull request not found");
    }

    return apiOk(toPullRequestDetailDto(pullRequest), request);
  }

  @Get("/api/v1/pull-requests/:prId/latest-report")
  @RequirePermission("report:read")
  async getLatestReport(
    @Param("prId") pullRequestId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const report = await this.store.getLatestAnalysisReportByPullRequest(
      pullRequestId
    );
    if (!report) {
      throw new NotFoundException("Analysis report not found");
    }

    return apiOk(toAnalysisReportDto(report), request);
  }
}

function toPullRequestListItemDto(
  pullRequest: PullRequestRecord
): PullRequestListItemDto {
  return {
    id: pullRequest.id,
    provider_pr_number: pullRequest.number,
    title: pullRequest.title,
    author: pullRequest.authorLogin ?? null,
    state: pullRequest.state,
    head_sha: pullRequest.headSha ?? null,
    risk_level: pullRequest.latestRiskLevel ?? null,
    latest_report_id: pullRequest.latestReportId ?? null,
    updated_at: pullRequest.updatedAt?.toISOString() ?? null
  };
}

function toPullRequestDetailDto(
  pullRequest: PullRequestRecord
): PullRequestDetailDto {
  return {
    id: pullRequest.id,
    repository_id: pullRequest.repositoryId,
    number: pullRequest.number,
    title: pullRequest.title,
    description: pullRequest.description ?? null,
    author: pullRequest.authorLogin ?? null,
    state: pullRequest.state,
    base_branch: pullRequest.baseBranch,
    head_branch: pullRequest.headBranch,
    head_sha: pullRequest.headSha ?? null,
    changed_files_count: pullRequest.changedFilesCount ?? null,
    additions: pullRequest.additions ?? null,
    deletions: pullRequest.deletions ?? null
  };
}
