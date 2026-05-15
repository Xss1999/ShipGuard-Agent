import { Injectable } from "@nestjs/common";
import { CreateReportSessionInput, RepositorySettingsDto, RISK_LEVELS, MERGE_RECOMMENDATIONS, ReportSessionDto, AuditLogDto } from "@shipguard/shared";
import type {
  FindingBreakdownDto,
  FindingFeedbackSummaryDto,
  PilotFeedbackSummaryDto,
  PilotPrItemDto,
  PilotSummaryDto,
  PlanSource,
  PlanStatus,
  ReportFeedbackLabel,
  RiskSummaryDto,
  ValueReportDto
} from "@shipguard/shared";
import { randomUUID } from "node:crypto";
import { joinStableId, stableId } from "../../ids";
import {
  AgentPatchRecord,
  AgentTaskRecord,
  AnalysisReportRecord,
  AuditLogRecord,
  CreateAgentTaskPersistenceInput,
  CreateMemberInput,
  CreateRuleInput,
  CreateTeamMemoryInput,
  DebtRadarSnapshotRecord,
  DeliveryEdgeRecord,
  DeliveryNodeRecord,
  DeliveryWorkflowRecord,
  DependencyScanRunRecord,
  EngineeringPlanRecord,
  FindingFeedbackRecord,
  GithubCheckRunRecord,
  GitHubInstallationRecord,
  InstallationSyncInput,
  CreateReleaseInput,
  CreateReleaseReportInput,
  CreateRolloutPlanInput,
  RefactorPlanRecord,
  BugFixRunRecord,
  ReleaseRecord,
  ReleaseReportRecord,
  RolloutPlanRecord,
  ManualAnalysisJobInput,
  OrganizationMemberRecord,
  OrganizationRecord,
  ReportAccessContext,
  ReportFeedbackDto,
  ReportFeedbackRating,
  ReportFeedbackSummaryDto,
  PullRequestSyncResult,
  PullRequestSyncInput,
  PullRequestRecord,
  RepositoryRecord,
  RuleRecord,
  RuleVersionRecord,
  SandboxRunRecord,
  ShipGuardStore,
  TeamMemoryRecord,
  TeamMemoryVersionRecord,
  TestGenerationRunRecord,
  UpdateMemberRoleInput,
  UpdateRuleInput,
  UpdateTeamMemoryInput,
  UpsertEngineeringPlanInput,
  UserRecord,
  WorkflowStepExecutionRecord,
  UserUpsertInput,
  WebhookEventRecord
} from "../shipguard-store.port";
import { PrismaService } from "./prisma.service";

const TERMINAL_JOB_STATUSES = ["succeeded", "failed", "cancelled"];
const ACTIVE_AGENT_TASK_STATUSES = ["queued", "running", "completed"];

@Injectable()
export class PrismaShipGuardStore implements ShipGuardStore {
  constructor(private readonly prisma: PrismaService) {}

  async createWebhookEventIfNew(
    event: WebhookEventRecord
  ): Promise<{ created: boolean; event: WebhookEventRecord }> {
    const existing = await (this.prisma as any).webhookEvent.findUnique({
      where: { deliveryId: event.deliveryId }
    });
    if (existing) {
      return { created: false, event };
    }

    await (this.prisma as any).webhookEvent.create({
      data: {
        id: event.id,
        organizationId: event.organizationId ?? null,
        provider: event.provider,
        deliveryId: event.deliveryId,
        eventType: event.eventType,
        action: event.action ?? null,
        payload: event.payload as object,
        error: event.error ?? null
      }
    });
    return { created: true, event };
  }

  async markWebhookProcessed(deliveryId: string): Promise<void> {
    await (this.prisma as any).webhookEvent.update({
      where: { deliveryId },
      data: { processedAt: new Date() }
    });
  }

  async syncInstallation(input: InstallationSyncInput): Promise<void> {
    await (this.prisma as any).organization.upsert({
      where: { id: input.organization.id },
      create: {
        id: input.organization.id,
        name: input.organization.name,
        slug: input.organization.slug,
        plan: input.organization.plan ?? "free"
      },
      update: {
        name: input.organization.name,
        slug: input.organization.slug
      }
    });

    await (this.prisma as any).githubInstallation.upsert({
      where: {
        providerInstallationId: BigInt(input.installation.providerInstallationId)
      },
      create: {
        id: input.installation.id,
        organizationId: input.installation.organizationId,
        providerInstallationId: BigInt(input.installation.providerInstallationId),
        accountLogin: input.installation.accountLogin,
        accountType: input.installation.accountType,
        permissions: input.installation.permissions,
        repositorySelection: input.installation.repositorySelection
      },
      update: {
        accountLogin: input.installation.accountLogin,
        accountType: input.installation.accountType,
        permissions: input.installation.permissions,
        repositorySelection: input.installation.repositorySelection,
        suspendedAt: null
      }
    });

    for (const repository of input.repositories) {
      await this.upsertRepository(repository);
    }
  }

  async disableInstallation(providerInstallationId: number): Promise<void> {
    await (this.prisma as any).githubInstallation.updateMany({
      where: { providerInstallationId: BigInt(providerInstallationId) },
      data: { suspendedAt: new Date() }
    });
  }

  async syncPullRequest(input: PullRequestSyncInput): Promise<PullRequestSyncResult> {
    await (this.prisma as any).organization.upsert({
      where: { id: input.organization.id },
      create: {
        id: input.organization.id,
        name: input.organization.name,
        slug: input.organization.slug,
        plan: "free"
      },
      update: {
        name: input.organization.name,
        slug: input.organization.slug
      }
    });
    await this.upsertRepository(input.repository);

    await (this.prisma as any).pullRequest.upsert({
      where: {
        repositoryId_number: {
          repositoryId: input.pullRequest.repositoryId,
          number: input.pullRequest.number
        }
      },
      create: this.toPullRequestData(input.pullRequest),
      update: this.toPullRequestData(input.pullRequest)
    });

    return this.upsertAnalysisJob(input.analysisJob);
  }

  async appendAuditLog(record: AuditLogRecord): Promise<void> {
    await (this.prisma as any).auditLog.create({
      data: {
        id: stableId("audit", `${record.action}_${Date.now()}`),
        organizationId: record.organizationId ?? null,
        actorUserId: record.actorUserId ?? null,
        actorType: record.actorType,
        action: record.action,
        resourceType: record.resourceType,
        resourceId: record.resourceId ?? null,
        metadata: record.metadata ?? {}
      }
    });
  }

  async listOrganizations(): Promise<any[]> {
    return (this.prisma as any).organization.findMany({
      take: 200,
      where: { deletedAt: null },
      orderBy: { slug: "asc" }
    });
  }

  async listRepositoriesByOrganization(
    organizationId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: RepositoryRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const where: Record<string, unknown> = { organizationId, isActive: true };
    if (pagination?.cursor) {
      where.name = { gt: pagination.cursor };
    }
    const rows = await (this.prisma as any).repository.findMany({
      where,
      orderBy: { name: "asc" },
      take: limit + 1
    });
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = sliced.map((r: any) => this.toRepositoryRecord(r));
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].name : null;
    return { items, next_cursor: nextCursor, has_more: hasMore };
  }

  async getRepository(repositoryId: string): Promise<RepositoryRecord | null> {
    const repository = await (this.prisma as any).repository.findUnique({
      where: { id: repositoryId }
    });
    return repository ? this.toRepositoryRecord(repository) : null;
  }

  async findRepositoryByProviderRepoId(providerRepoId: number): Promise<RepositoryRecord | null> {
    const repository = await (this.prisma as any).repository.findFirst({
      where: { providerRepoId: BigInt(providerRepoId) }
    });
    return repository ? this.toRepositoryRecord(repository) : null;
  }

  async getGitHubInstallation(installationId: string): Promise<GitHubInstallationRecord | null> {
    const installation = await (this.prisma as any).githubInstallation.findUnique({
      where: { id: installationId }
    });
    if (!installation) return null;
    return {
      id: installation.id,
      organizationId: installation.organizationId,
      providerInstallationId: Number(installation.providerInstallationId),
      accountLogin: installation.accountLogin,
      accountType: installation.accountType,
      permissions: installation.permissions ?? {},
      repositorySelection: installation.repositorySelection ?? null,
      suspendedAt: installation.suspendedAt ?? null
    };
  }

  async updateRepositorySettings(
    repositoryId: string,
    settings: RepositorySettingsDto
  ): Promise<RepositoryRecord | null> {
    const existing = await (this.prisma as any).repository.findUnique({
      where: { id: repositoryId }
    });
    if (!existing) {
      return null;
    }
    const repository = await (this.prisma as any).repository.update({
      where: { id: repositoryId },
      data: { settings }
    });
    return this.toRepositoryRecord(repository);
  }

  async listPullRequestsByRepository(
    repositoryId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: any[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const where: Record<string, unknown> = { repositoryId };
    if (pagination?.cursor) {
      where.updatedAt = { lt: new Date(pagination.cursor) };
    }
    const rows = await (this.prisma as any).pullRequest.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: limit + 1
    });
    const enriched = await this.attachLatestReportRisk(rows);
    const hasMore = enriched.length > limit;
    const items = hasMore ? enriched.slice(0, limit) : enriched;
    const lastItem = items[items.length - 1];
    const nextCursor = hasMore && lastItem?.updatedAt ? lastItem.updatedAt.toISOString() : null;
    return { items, next_cursor: nextCursor, has_more: hasMore };
  }

  async getPullRequest(pullRequestId: string): Promise<any | null> {
    const pullRequest = await (this.prisma as any).pullRequest.findUnique({
      where: { id: pullRequestId }
    });
    if (!pullRequest) {
      return null;
    }
    return (await this.attachLatestReportRisk([pullRequest]))[0] ?? null;
  }

  async findPullRequestByNumber(repositoryId: string, number: number): Promise<PullRequestRecord | null> {
    const pullRequest = await (this.prisma as any).pullRequest.findFirst({
      where: { repositoryId, number }
    });
    if (!pullRequest) {
      return null;
    }
    const enriched = await this.attachLatestReportRisk([pullRequest]);
    return enriched[0] ?? null;
  }

  async getAnalysisJob(analysisJobId: string): Promise<any | null> {
    return (this.prisma as any).analysisJob.findUnique({
      where: { id: analysisJobId }
    });
  }

  async getAnalysisReportByAnalysisJob(
    analysisJobId: string
  ): Promise<AnalysisReportRecord | null> {
    const report = await (this.prisma as any).analysisReport.findUnique({
      where: { analysisJobId }
    });
    return report ? this.toAnalysisReportRecord(report) : null;
  }

  async getAnalysisReport(reportId: string): Promise<AnalysisReportRecord | null> {
    const report = await (this.prisma as any).analysisReport.findUnique({
      where: { id: reportId }
    });
    return report ? this.toAnalysisReportRecord(report) : null;
  }

  async getLatestAnalysisReportByPullRequest(
    pullRequestId: string
  ): Promise<AnalysisReportRecord | null> {
    const pullRequest = await (this.prisma as any).pullRequest.findUnique({
      where: { id: pullRequestId }
    });
    if (!pullRequest) {
      return null;
    }

    const report = pullRequest.latestReportId
      ? await (this.prisma as any).analysisReport.findUnique({
          where: { id: pullRequest.latestReportId }
        })
      : await (this.prisma as any).analysisReport.findFirst({
          where: { pullRequestId },
          orderBy: { generatedAt: "desc" }
        });

    return report ? this.toAnalysisReportRecord(report) : null;
  }

  async listAnalysisReports(
    organizationId: string,
    filters: {
      riskLevel?: string;
      repositoryId?: string;
      recommendation?: string;
      findingSeverity?: string;
      from?: Date;
      to?: Date;
      search?: string;
      sort?: "newest" | "risk";
      cursor?: string;
      limit?: number;
    }
  ): Promise<{
    items: any[];
    next_cursor: string | null;
    has_more: boolean;
  }> {
    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 100);
    const where: Record<string, unknown> = { organizationId };

    if (filters.riskLevel) {
      where.riskLevel = filters.riskLevel;
    }
    if (filters.repositoryId) {
      where.repositoryId = filters.repositoryId;
    }
    if (filters.recommendation) {
      where.recommendation = filters.recommendation;
    }
    if (filters.from || filters.to) {
      const generatedAt: Record<string, Date> = {};
      if (filters.from) generatedAt.gte = filters.from;
      if (filters.to) generatedAt.lte = filters.to;
      where.generatedAt = generatedAt;
    }
    if (filters.findingSeverity) {
      where.findings = {
        path: "$[*].severity",
        array_contains: filters.findingSeverity
      };
    }
    if (filters.search) {
      const prIds = await (this.prisma as any).pullRequest.findMany({
        take: 200,
        where: { title: { contains: filters.search, mode: "insensitive" } },
        select: { id: true }
      });
      where.pullRequestId = { in: prIds.map((pr: any) => pr.id) };
    }
    if (filters.cursor) {
      const cursorDate = new Date(filters.cursor);
      const existingDate = (where.generatedAt as Record<string, Date>) ?? {};
      where.generatedAt = { ...existingDate, lt: cursorDate };
    }

    const RISK_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
    const orderBy =
      filters.sort === "risk"
        ? { riskLevel: "desc" as const }
        : { generatedAt: "desc" as const };

    const rows = await (this.prisma as any).analysisReport.findMany({
      where,
      orderBy,
      take: limit + 1,
      select: {
        id: true,
        organizationId: true,
        repositoryId: true,
        pullRequestId: true,
        headSha: true,
        riskLevel: true,
        recommendation: true,
        summary: true,
        findings: true,
        generatedAt: true,
        pullRequest: { select: { number: true, title: true, authorLogin: true, state: true } },
        repository: { select: { fullName: true } }
      }
    });

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;

    const reportIds = sliced.map((r: any) => r.id);
    const feedbackRows = reportIds.length > 0
      ? await (this.prisma as any).reportFeedback.findMany({
          take: 200,
          where: { analysisReportId: { in: reportIds } },
          select: { analysisReportId: true }
        })
      : [];
    const feedbackSet = new Set(feedbackRows.map((f: any) => f.analysisReportId));

    const items = sliced.map((row: any) => {
      const findings: any[] = Array.isArray(row.findings) ? row.findings : [];
      return {
        id: row.id,
        organizationId: row.organizationId,
        repositoryId: row.repositoryId,
        pullRequestId: row.pullRequestId,
        headSha: row.headSha,
        riskLevel: row.riskLevel,
        recommendation: row.recommendation,
        summary: row.summary,
        findings: findings,
        generatedAt: row.generatedAt,
        pullRequestNumber: row.pullRequest?.number ?? null,
        pullRequestTitle: row.pullRequest?.title ?? null,
        pullRequestAuthor: row.pullRequest?.authorLogin ?? null,
        pullRequestState: row.pullRequest?.state ?? null,
        repositoryFullName: row.repository?.fullName ?? null,
        findingCount: findings.length,
        hasFeedback: feedbackSet.has(row.id)
      };
    });

    const lastItem = sliced[sliced.length - 1];
    const nextCursor =
      hasMore && lastItem?.generatedAt
        ? lastItem.generatedAt.toISOString()
        : null;

    return { items, next_cursor: nextCursor, has_more: hasMore };
  }

  async getGithubCheckRunByReport(
    reportId: string
  ): Promise<GithubCheckRunRecord | null> {
    const checkRun = await (this.prisma as any).githubCheckRun.findUnique({
      where: { analysisReportId: reportId }
    });
    return checkRun ? this.toGithubCheckRunRecord(checkRun) : null;
  }

  async getReportAccessContext(
    reportId: string
  ): Promise<ReportAccessContext | null> {
    const report = await this.getAnalysisReport(reportId);
    if (!report) {
      return null;
    }

    const repository = await (this.prisma as any).repository.findUnique({
      where: { id: report.repositoryId }
    });
    if (!repository?.githubInstallationId) {
      return null;
    }

    const installation = await (this.prisma as any).githubInstallation.findUnique({
      where: { id: repository.githubInstallationId }
    });
    if (!installation) {
      return null;
    }

    return {
      report,
      repository: {
        id: repository.id,
        organizationId: repository.organizationId,
        githubInstallationId: repository.githubInstallationId,
        provider: repository.provider,
        providerRepoId: Number(repository.providerRepoId),
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        primaryLanguage: repository.primaryLanguage,
        isActive: repository.isActive
      },
      installation: {
        id: installation.id,
        organizationId: installation.organizationId,
        providerInstallationId: Number(installation.providerInstallationId),
        accountLogin: installation.accountLogin,
        accountType: installation.accountType,
        permissions: installation.permissions,
        repositorySelection: installation.repositorySelection,
        suspendedAt: installation.suspendedAt
      }
    };
  }

  async createManualAnalysisJob(
    input: ManualAnalysisJobInput
  ): Promise<PullRequestSyncResult | null> {
    const pullRequest = await (this.prisma as any).pullRequest.findUnique({
      where: { id: input.pullRequestId }
    });
    if (!pullRequest) {
      return null;
    }

    const existingActiveManualJob = await (this.prisma as any).analysisJob.findFirst({
      where: {
        pullRequestId: pullRequest.id,
        headSha: pullRequest.headSha,
        triggerType: "manual",
        status: { notIn: TERMINAL_JOB_STATUSES }
      }
    });
    if (existingActiveManualJob) {
      return {
        analysisJob: this.toAnalysisJobRecord(existingActiveManualJob),
        analysisJobCreated: false,
        supersededJobIds: []
      };
    }

    return this.upsertAnalysisJob({
      id: joinStableId("job", [
        pullRequest.id,
        pullRequest.headSha ?? "unknown",
        "manual",
        randomUUID()
      ]),
      organizationId: pullRequest.organizationId,
      repositoryId: pullRequest.repositoryId,
      pullRequestId: pullRequest.id,
      triggerType: "manual",
      triggerRef: input.triggerRef,
      mode: input.mode,
      status: "queued",
      priority: 100,
      headSha: pullRequest.headSha,
      retryCount: 0
    });
  }

  async createReportFeedback(input: {
    reportId: string;
    githubLogin: string;
    rating: ReportFeedbackRating;
    comment?: string | null;
    labels?: ReportFeedbackLabel[];
  }): Promise<ReportFeedbackDto | null> {
    const report = await (this.prisma as any).analysisReport.findUnique({
      where: { id: input.reportId }
    });
    if (!report) return null;

    const id = stableId("feedback", `${input.reportId}_${input.githubLogin}_${Date.now()}`);
    const rating = input.rating;
    const labels = input.labels ?? [];

    await (this.prisma as any).reportFeedback.create({
      data: {
        id,
        organizationId: report.organizationId,
        repositoryId: report.repositoryId,
        pullRequestId: report.pullRequestId,
        analysisReportId: input.reportId,
        githubLogin: input.githubLogin,
        rating,
        comment: input.comment ?? null,
        labels
      }
    });

    return {
      id,
      report_id: input.reportId,
      github_login: input.githubLogin,
      rating,
      comment: input.comment ?? null,
      labels,
      created_at: new Date().toISOString()
    };
  }

  async getReportFeedbackSummary(reportId: string): Promise<ReportFeedbackSummaryDto> {
    const feedbacks = await (this.prisma as any).reportFeedback.findMany({
      take: 200,
      where: { analysisReportId: reportId }
    });

    const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
    for (const fb of feedbacks) {
      if (fb.rating === "accurate") ratings.accurate++;
      else if (fb.rating === "partially_useful") ratings.partially_useful++;
      else if (fb.rating === "incorrect") ratings.incorrect++;
    }

    return {
      total: feedbacks.length,
      ratings
    };
  }

  async getAlphaMetrics(since: Date) {
    const [jobs, checkPublishFailures, feedbacks] = await Promise.all([
      (this.prisma as any).analysisJob.findMany({
        take: 200,
        where: { createdAt: { gte: since } },
        select: { status: true }
      }),
      (this.prisma as any).githubCheckRun.count({
        where: {
          status: "publish_failed",
          createdAt: { gte: since }
        }
      }),
      (this.prisma as any).reportFeedback.findMany({
        take: 200,
        where: { createdAt: { gte: since } },
        select: { rating: true }
      })
    ]);

    const succeeded = jobs.filter((job: any) => job.status === "succeeded").length;
    const failed = jobs.filter((job: any) => job.status === "failed").length;
    const running = jobs.filter((job: any) => job.status === "running").length;
    const queued = jobs.filter((job: any) => job.status === "queued").length;
    const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
    for (const feedback of feedbacks) {
      if (feedback.rating === "accurate") ratings.accurate += 1;
      if (feedback.rating === "partially_useful") ratings.partially_useful += 1;
      if (feedback.rating === "incorrect") ratings.incorrect += 1;
    }

    return {
      windowHours: windowHoursSince(since),
      jobs: {
        total: jobs.length,
        succeeded,
        failed,
        running,
        queued,
        successRate: jobs.length === 0 ? 0 : succeeded / jobs.length
      },
      githubChecks: {
        publishFailed: checkPublishFailures
      },
      feedback: {
        total: feedbacks.length,
        ratings
      }
    };
  }

  async getPilotPullRequests(since: Date): Promise<PilotPrItemDto[]> {
    const pullRequests = await (this.prisma as any).pullRequest.findMany({
      take: 200,
      where: { updatedAt: { gte: since } },
      orderBy: { updatedAt: "desc" }
    });
    if (pullRequests.length === 0) {
      return [];
    }

    const pullRequestIds = pullRequests.map((pullRequest: any) => pullRequest.id);
    const repositoryIds = [
      ...new Set<string>(
        pullRequests.map((pullRequest: any) => pullRequest.repositoryId)
      )
    ];
    const [repositories, jobs, reports] = await Promise.all([
      (this.prisma as any).repository.findMany({
        take: 200,
        where: { id: { in: repositoryIds } }
      }),
      (this.prisma as any).analysisJob.findMany({
        take: 200,
        where: { pullRequestId: { in: pullRequestIds } },
        orderBy: { createdAt: "desc" }
      }),
      (this.prisma as any).analysisReport.findMany({
        take: 200,
        where: { pullRequestId: { in: pullRequestIds } },
        orderBy: { generatedAt: "desc" }
      })
    ]);

    const repositoriesById = new Map<string, any>(
      repositories.map((repository: any) => [repository.id, repository])
    );
    const jobsByPullRequestId = groupBy(jobs, "pullRequestId");
    const reportsByPullRequestId = groupBy(reports, "pullRequestId");
    const reportIds = reports.map((report: any) => report.id);
    const [checkRuns, feedbacks] = await Promise.all([
      reportIds.length > 0
        ? (this.prisma as any).githubCheckRun.findMany({
            take: 200,
            where: { analysisReportId: { in: reportIds } }
          })
        : [],
      reportIds.length > 0
        ? (this.prisma as any).reportFeedback.findMany({
            take: 200,
            where: { analysisReportId: { in: reportIds } }
          })
        : []
    ]);
    const checkRunsByReportId = new Map<string, any>(
      checkRuns.map((checkRun: any) => [checkRun.analysisReportId, checkRun])
    );
    const feedbacksByReportId = groupBy(feedbacks, "analysisReportId");

    return pullRequests.flatMap((pullRequest: any) => {
      const repository = repositoriesById.get(pullRequest.repositoryId);
      if (!repository) {
        return [];
      }
      const latestReport = latestReportForPullRequest(
        pullRequest,
        reportsByPullRequestId.get(pullRequest.id) ?? []
      );
      const latestJob = (jobsByPullRequestId.get(pullRequest.id) ?? [])[0] ?? null;
      const checkRun = latestReport
        ? checkRunsByReportId.get(latestReport.id) ?? null
        : null;
      const feedbackSummary = summarizeFeedback(
        latestReport ? feedbacksByReportId.get(latestReport.id) ?? [] : []
      );

      return [
        {
          repository: {
            id: repository.id,
            full_name: repository.fullName
          },
          pull_request: {
            id: pullRequest.id,
            number: pullRequest.number,
            title: pullRequest.title,
            state: pullRequest.state,
            author: pullRequest.authorLogin ?? null,
            head_sha: pullRequest.headSha ?? null,
            updated_at: pullRequest.updatedAt?.toISOString?.() ?? null
          },
          latest_job: latestJob
            ? {
                id: latestJob.id,
                status: latestJob.status,
                error_code: latestJob.errorCode ?? null,
                error_message: latestJob.errorMessage ?? null
              }
            : null,
          latest_report: latestReport
            ? {
                id: latestReport.id,
                risk_level: latestReport.riskLevel,
                recommendation: latestReport.recommendation,
                generated_at: latestReport.generatedAt.toISOString()
              }
            : null,
          github_check: checkRun
            ? {
                check_run_id:
                  checkRun.checkRunId === null ? null : Number(checkRun.checkRunId),
                status: checkRun.status,
                conclusion: checkRun.conclusion,
                details_url: checkRun.detailsUrl,
                publish_error: checkRun.publishError
              }
            : null,
          feedback: {
            total: feedbackSummary.total,
            ratings: feedbackSummary.ratings,
            has_feedback: feedbackSummary.total > 0,
            labels: feedbackSummary.labels
          }
        }
      ];
    });
  }

  async getPilotFeedbackSummary(
    since: Date
  ): Promise<PilotFeedbackSummaryDto> {
    const reports = await (this.prisma as any).analysisReport.findMany({
      take: 200,
      where: { generatedAt: { gte: since } },
      select: {
        id: true,
        riskLevel: true,
        missingTests: true
      }
    });
    const reportIds = reports.map((report: any) => report.id);
    const feedbacks =
      reportIds.length > 0
        ? await (this.prisma as any).reportFeedback.findMany({
            take: 200,
            where: {
              analysisReportId: { in: reportIds },
              createdAt: { gte: since }
            },
            select: {
              analysisReportId: true,
              rating: true,
              labels: true
            }
          })
        : [];

    return buildPilotFeedbackSummary(reports, feedbacks);
  }

  async getPilotSummary(since: Date): Promise<PilotSummaryDto> {
    const [prs, alphaMetrics, feedback] = await Promise.all([
      this.getPilotPullRequests(since),
      this.getAlphaMetrics(since),
      this.getPilotFeedbackSummary(since)
    ]);

    return {
      window_hours: windowHoursSince(since),
      prs: {
        total: prs.length,
        with_reports: prs.filter((pr) => pr.latest_report !== null).length,
        with_feedback: prs.filter((pr) => pr.feedback.has_feedback).length
      },
      jobs: {
        total: alphaMetrics.jobs.total,
        succeeded: alphaMetrics.jobs.succeeded,
        failed: alphaMetrics.jobs.failed,
        running: alphaMetrics.jobs.running,
        queued: alphaMetrics.jobs.queued,
        success_rate: alphaMetrics.jobs.successRate
      },
      github_checks: {
        publish_failed: alphaMetrics.githubChecks.publishFailed
      },
      feedback
    };
  }

  async createAgentTask(input: CreateAgentTaskPersistenceInput): Promise<{
    task: AgentTaskRecord;
    created: boolean;
  } | null> {
    const report = await (this.prisma as any).analysisReport.findUnique({
      where: { id: input.reportId }
    });
    if (!report) {
      return null;
    }

    const candidates = await (this.prisma as any).agentTask.findMany({
      take: 200,
      where: {
        analysisReportId: input.reportId,
        taskType: input.taskType,
        headSha: report.headSha,
        status: { in: ACTIVE_AGENT_TASK_STATUSES }
      },
      include: { patch: true, sandboxRun: true },
      orderBy: { createdAt: "desc" }
    });
    const existing = candidates.find(
      (candidate: any) => jsonStable(candidate.source) === jsonStable(input.source)
    );
    if (existing) {
      return {
        task: this.toAgentTaskRecord(existing),
        created: false
      };
    }

    const provider = input.provider ?? "opencode_cli";

    const externalAgent = await (this.prisma as any).externalAgent.upsert({
      where: {
        organizationId_provider: {
          organizationId: report.organizationId,
          provider
        }
      },
      create: {
        id: stableId("agent", `${report.organizationId}_${provider}`),
        organizationId: report.organizationId,
        provider,
        displayName: provider === "opencode_cli" ? "OpenCode CLI" : provider,
        enabled: process.env.OPENCODE_ENABLED === "true",
        command: process.env.OPENCODE_COMMAND ?? "opencode",
        model: process.env.OPENCODE_MODEL ?? null,
        maxRuntimeSeconds: Number(process.env.OPENCODE_MAX_RUNTIME_SECONDS ?? 900)
      },
      update: {
        command: process.env.OPENCODE_COMMAND ?? "opencode",
        model: process.env.OPENCODE_MODEL ?? null,
        maxRuntimeSeconds: Number(process.env.OPENCODE_MAX_RUNTIME_SECONDS ?? 900)
      }
    });

    const task = await (this.prisma as any).agentTask.create({
      data: {
        id: joinStableId("agent_task", [
          report.id,
          input.taskType,
          report.headSha ?? "unknown",
          randomUUID()
        ]),
        organizationId: report.organizationId,
        repositoryId: report.repositoryId,
        pullRequestId: report.pullRequestId,
        analysisReportId: report.id,
        externalAgentId: externalAgent.id,
        provider,
        status: "queued",
        taskType: input.taskType,
        source: input.source,
        instructions: input.instructions,
        headSha: report.headSha,
        arbitrationGroupId: input.arbitrationGroupId ?? null
      },
      include: { patch: true, sandboxRun: true }
    });

    return {
      task: this.toAgentTaskRecord(task),
      created: true
    };
  }

  async getAgentTask(taskId: string): Promise<AgentTaskRecord | null> {
    const task = await (this.prisma as any).agentTask.findUnique({
      where: { id: taskId },
      include: { patch: true, sandboxRun: true }
    });
    return task ? this.toAgentTaskRecord(task) : null;
  }

  async listAgentTasksByReport(
    reportId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: AgentTaskRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const where: Record<string, unknown> = { analysisReportId: reportId };
    if (pagination?.cursor) {
      where.createdAt = { lt: new Date(pagination.cursor) };
    }
    const rows = await (this.prisma as any).agentTask.findMany({
      where,
      include: { patch: true, sandboxRun: true },
      orderBy: { createdAt: "desc" },
      take: limit + 1
    });
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = sliced.map((task: any) => this.toAgentTaskRecord(task));
    const lastItem = items[items.length - 1];
    const nextCursor = hasMore && lastItem?.createdAt ? lastItem.createdAt.toISOString() : null;
    return { items, next_cursor: nextCursor, has_more: hasMore };
  }

  async listAgentTasksByOrg(
    organizationId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: AgentTaskRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const where: Record<string, unknown> = { organizationId };
    if (pagination?.cursor) {
      where.createdAt = { lt: new Date(pagination.cursor) };
    }
    const rows = await (this.prisma as any).agentTask.findMany({
      where,
      include: { patch: true, sandboxRun: true },
      orderBy: { createdAt: "desc" },
      take: limit + 1
    });
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = sliced.map((task: any) => this.toAgentTaskRecord(task));
    const lastItem = items[items.length - 1];
    const nextCursor = hasMore && lastItem?.createdAt ? lastItem.createdAt.toISOString() : null;
    return { items, next_cursor: nextCursor, has_more: hasMore };
  }

  async cancelAgentTask(taskId: string): Promise<AgentTaskRecord | null> {
    return this.transitionAgentTask(taskId, {
      status: "cancelled",
      cancelledAt: new Date()
    });
  }

  async approveAgentTask(taskId: string): Promise<AgentTaskRecord | null> {
    return this.transitionAgentTask(taskId, {
      status: "approved",
      approvedAt: new Date()
    });
  }

  async rejectAgentTask(taskId: string): Promise<AgentTaskRecord | null> {
    return this.transitionAgentTask(taskId, {
      status: "rejected",
      rejectedAt: new Date()
    });
  }

  async upsertUser(input: UserUpsertInput): Promise<UserRecord> {
    const id = stableId("user", `${input.provider}_${input.providerUserId}`);
    const user = await (this.prisma as any).user.upsert({
      where: { id },
      create: {
        id,
        email: input.email,
        name: input.name ?? null,
        avatarUrl: input.avatarUrl ?? null,
        provider: input.provider,
        providerUserId: input.providerUserId
      },
      update: {
        email: input.email,
        name: input.name ?? null,
        avatarUrl: input.avatarUrl ?? null
      }
    });
    return this.toUserRecord(user);
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const user = await (this.prisma as any).user.findFirst({
      where: { email }
    });
    return user ? this.toUserRecord(user) : null;
  }

  async listOrganizationMembers(organizationId: string): Promise<OrganizationMemberRecord[]> {
    const members = await (this.prisma as any).organizationMember.findMany({
      take: 200,
      where: { organizationId },
      include: { user: true },
      orderBy: { createdAt: "asc" }
    });
    return members.map((m: any) => this.toOrganizationMemberRecord(m));
  }

  async addOrganizationMember(input: CreateMemberInput): Promise<OrganizationMemberRecord> {
    const id = stableId("member", `${input.organizationId}_${input.userId}`);
    const member = await (this.prisma as any).organizationMember.upsert({
      where: {
        organizationId_userId: {
          organizationId: input.organizationId,
          userId: input.userId
        }
      },
      create: {
        id,
        organizationId: input.organizationId,
        userId: input.userId,
        role: input.role
      },
      update: {
        role: input.role
      },
      include: { user: true }
    });
    return this.toOrganizationMemberRecord(member);
  }

  async updateOrganizationMemberRole(input: UpdateMemberRoleInput): Promise<OrganizationMemberRecord> {
    const member = await (this.prisma as any).organizationMember.update({
      where: { id: input.memberId },
      data: { role: input.role },
      include: { user: true }
    });
    return this.toOrganizationMemberRecord(member);
  }

  async removeOrganizationMember(memberId: string): Promise<void> {
    await (this.prisma as any).organizationMember.delete({
      where: { id: memberId }
    });
  }

  async getOrganizationMember(organizationId: string, userId: string): Promise<OrganizationMemberRecord | null> {
    const member = await (this.prisma as any).organizationMember.findUnique({
      where: {
        organizationId_userId: { organizationId, userId }
      },
      include: { user: true }
    });
    return member ? this.toOrganizationMemberRecord(member) : null;
  }

  async listOrganizationsForUser(userId: string): Promise<(OrganizationRecord & { role: string })[]> {
    const memberships = await (this.prisma as any).organizationMember.findMany({
      take: 200,
      where: { userId },
      include: { organization: true }
    });
    return memberships.map((m: any) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      plan: m.organization.plan,
      role: m.role
    }));
  }

  async createRule(input: CreateRuleInput): Promise<RuleRecord> {
    const id = stableId("rule", `${input.organizationId}_${Date.now()}`);
    const rule = await (this.prisma as any).rule.create({
      data: {
        id,
        organizationId: input.organizationId,
        name: input.name,
        description: input.description,
        ruleType: input.ruleType ?? "custom_natural_language",
        severity: input.severity ?? "medium",
        enabled: input.enabled ?? true,
        source: input.source ?? "manual",
        autoSource: input.autoSource ?? null,
        scope: input.scope ?? {},
        currentVersion: 1,
        createdBy: input.createdBy ?? null,
        updatedBy: input.createdBy ?? null
      }
    });
    if (input.content) {
      await (this.prisma as any).ruleVersion.create({
        data: {
          id: stableId("rv", `${id}_v1`),
          ruleId: id,
          version: 1,
          content: input.content
        }
      });
    }
    return this.toRuleRecord(rule, input.content ?? null);
  }

  async getRule(ruleId: string): Promise<RuleRecord | null> {
    const rule = await (this.prisma as any).rule.findUnique({
      where: { id: ruleId },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } }
    });
    if (!rule) return null;
    return this.toRuleRecord(rule, rule.versions?.[0]?.content ?? null);
  }

  async listRulesByOrganization(organizationId: string, filters?: { source?: string }): Promise<RuleRecord[]> {
    const where: Record<string, unknown> = { organizationId };
    if (filters?.source) where.source = filters.source;
    const rules = await (this.prisma as any).rule.findMany({
      take: 200,
      where,
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
      orderBy: { createdAt: "desc" }
    });
    return rules.map((r: any) => this.toRuleRecord(r, r.versions?.[0]?.content ?? null));
  }

  async updateRule(input: UpdateRuleInput): Promise<RuleRecord | null> {
    const existing = await (this.prisma as any).rule.findUnique({
      where: { id: input.ruleId }
    });
    if (!existing) return null;

    const data: Record<string, unknown> = {
      updatedBy: input.updatedBy ?? null
    };
    if (input.name !== undefined) data.name = input.name;
    if (input.description !== undefined) data.description = input.description;
    if (input.severity !== undefined) data.severity = input.severity;
    if (input.enabled !== undefined) data.enabled = input.enabled;
    if (input.scope !== undefined) data.scope = input.scope;

    if (input.content !== undefined) {
      data.currentVersion = existing.currentVersion + 1;
    }

    const rule = await (this.prisma as any).rule.update({
      where: { id: input.ruleId },
      data,
      include: { versions: { orderBy: { version: "desc" }, take: 1 } }
    });

    if (input.content !== undefined) {
      await (this.prisma as any).ruleVersion.create({
        data: {
          id: stableId("rv", `${input.ruleId}_v${rule.currentVersion}`),
          ruleId: input.ruleId,
          version: rule.currentVersion,
          content: input.content
        }
      });
    }

    return this.toRuleRecord(rule, input.content ?? rule.versions?.[0]?.content ?? null);
  }

  async getLatestRuleVersion(ruleId: string): Promise<RuleVersionRecord | null> {
    const version = await (this.prisma as any).ruleVersion.findFirst({
      where: { ruleId },
      orderBy: { version: "desc" }
    });
    return version ? this.toRuleVersionRecord(version) : null;
  }

  async appendRuleVersion(input: { ruleId: string; version: number; content: string }): Promise<RuleVersionRecord> {
    const rv = await (this.prisma as any).ruleVersion.create({
      data: {
        id: stableId("rv", `${input.ruleId}_v${input.version}`),
        ruleId: input.ruleId,
        version: input.version,
        content: input.content
      }
    });
    return this.toRuleVersionRecord(rv);
  }

  private async upsertRepository(repository: RepositoryRecord): Promise<void> {
    await (this.prisma as any).repository.upsert({
      where: {
        provider_providerRepoId: {
          provider: repository.provider,
          providerRepoId: BigInt(repository.providerRepoId)
        }
      },
      create: {
        id: repository.id,
        organizationId: repository.organizationId,
        githubInstallationId: repository.githubInstallationId,
        provider: repository.provider,
        providerRepoId: BigInt(repository.providerRepoId),
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        primaryLanguage: repository.primaryLanguage,
        isActive: repository.isActive
      },
      update: {
        organizationId: repository.organizationId,
        githubInstallationId: repository.githubInstallationId,
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        primaryLanguage: repository.primaryLanguage,
        isActive: repository.isActive
      }
    });
  }

  private toRepositoryRecord(repository: any): RepositoryRecord {
    return {
      id: repository.id,
      organizationId: repository.organizationId,
      githubInstallationId: repository.githubInstallationId,
      provider: repository.provider,
      providerRepoId: Number(repository.providerRepoId),
      owner: repository.owner,
      name: repository.name,
      fullName: repository.fullName,
      defaultBranch: repository.defaultBranch,
      primaryLanguage: repository.primaryLanguage,
      isActive: repository.isActive,
      settings: repository.settings
    };
  }

  private toUserRecord(user: any): UserRecord {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      provider: user.provider,
      providerUserId: user.providerUserId
    };
  }

  private toOrganizationMemberRecord(member: any): OrganizationMemberRecord {
    return {
      id: member.id,
      organizationId: member.organizationId,
      userId: member.userId,
      role: member.role,
      userEmail: member.user?.email ?? null,
      userName: member.user?.name ?? null,
      userAvatarUrl: member.user?.avatarUrl ?? null,
      createdAt: member.createdAt,
      updatedAt: member.updatedAt
    };
  }

  private toRuleRecord(rule: any, latestContent: string | null): RuleRecord {
    return {
      id: rule.id,
      organizationId: rule.organizationId,
      name: rule.name,
      description: rule.description,
      ruleType: rule.ruleType,
      severity: rule.severity,
      enabled: rule.enabled,
      source: rule.source ?? "manual",
      autoSource: rule.autoSource ?? null,
      scope: rule.scope ?? {},
      currentVersion: rule.currentVersion,
      createdBy: rule.createdBy,
      updatedBy: rule.updatedBy,
      latestContent,
      createdAt: rule.createdAt,
      updatedAt: rule.updatedAt
    };
  }

  private toRuleVersionRecord(rv: any): RuleVersionRecord {
    return {
      id: rv.id,
      ruleId: rv.ruleId,
      version: rv.version,
      content: rv.content,
      createdAt: rv.createdAt
    };
  }

  private async upsertAnalysisJob(
    analysisJob: PullRequestSyncInput["analysisJob"]
  ): Promise<PullRequestSyncResult> {
    const existing = await (this.prisma as any).analysisJob.findUnique({
      where: { id: analysisJob.id }
    });

    const superseded = await (this.prisma as any).analysisJob.findMany({
      take: 200,
      where: {
        pullRequestId: analysisJob.pullRequestId,
        id: { not: analysisJob.id },
        headSha: { not: analysisJob.headSha },
        status: { notIn: TERMINAL_JOB_STATUSES }
      }
    });

    if (superseded.length > 0) {
      await (this.prisma as any).analysisJob.updateMany({
        where: {
          id: { in: superseded.map((job: any) => job.id) }
        },
        data: {
          status: "cancelled",
          supersededByJobId: analysisJob.id,
          finishedAt: new Date()
        }
      });
    }

    const persisted = await (this.prisma as any).analysisJob.upsert({
      where: { id: analysisJob.id },
      create: {
        id: analysisJob.id,
        organizationId: analysisJob.organizationId,
        repositoryId: analysisJob.repositoryId,
        pullRequestId: analysisJob.pullRequestId,
        triggerType: analysisJob.triggerType,
        triggerRef: analysisJob.triggerRef,
        mode: analysisJob.mode,
        status: analysisJob.status,
        priority: analysisJob.priority,
        headSha: analysisJob.headSha,
        retryCount: analysisJob.retryCount
      },
      update: {
        triggerType: analysisJob.triggerType,
        triggerRef: analysisJob.triggerRef,
        mode: analysisJob.mode,
        priority: analysisJob.priority,
        headSha: analysisJob.headSha
      }
    });

    return {
      analysisJob: this.toAnalysisJobRecord(persisted),
      analysisJobCreated: !existing,
      supersededJobIds: superseded.map((job: any) => job.id)
    };
  }

  private toPullRequestData(pullRequest: PullRequestSyncInput["pullRequest"]) {
    return {
      id: pullRequest.id,
      organizationId: pullRequest.organizationId,
      repositoryId: pullRequest.repositoryId,
      provider: pullRequest.provider,
      providerPrId: BigInt(pullRequest.providerPrId),
      number: pullRequest.number,
      title: pullRequest.title,
      description: pullRequest.description,
      authorLogin: pullRequest.authorLogin,
      state: pullRequest.state,
      baseBranch: pullRequest.baseBranch,
      headBranch: pullRequest.headBranch,
      baseSha: pullRequest.baseSha,
      headSha: pullRequest.headSha,
      changedFilesCount: pullRequest.changedFilesCount,
      additions: pullRequest.additions,
      deletions: pullRequest.deletions,
      openedAt: pullRequest.openedAt,
      closedAt: pullRequest.closedAt,
      mergedAt: pullRequest.mergedAt
    };
  }

  private toAnalysisJobRecord(analysisJob: any) {
    return {
      id: analysisJob.id,
      organizationId: analysisJob.organizationId,
      repositoryId: analysisJob.repositoryId,
      pullRequestId: analysisJob.pullRequestId,
      triggerType: analysisJob.triggerType,
      triggerRef: analysisJob.triggerRef,
      mode: analysisJob.mode,
      status: analysisJob.status,
      priority: analysisJob.priority,
      headSha: analysisJob.headSha,
      contextVersion: analysisJob.contextVersion,
      errorCode: analysisJob.errorCode,
      errorMessage: analysisJob.errorMessage,
      retryCount: analysisJob.retryCount,
      supersededByJobId: analysisJob.supersededByJobId,
      startedAt: analysisJob.startedAt,
      finishedAt: analysisJob.finishedAt,
      createdAt: analysisJob.createdAt,
      updatedAt: analysisJob.updatedAt
    };
  }

  private async attachLatestReportRisk(pullRequests: any[]): Promise<any[]> {
    const latestReportIds = pullRequests
      .map((pullRequest) => pullRequest.latestReportId)
      .filter((id): id is string => typeof id === "string");
    const reports =
      latestReportIds.length > 0
        ? await (this.prisma as any).analysisReport.findMany({
            take: 200,
            where: { id: { in: latestReportIds } }
          })
        : [];
    const reportsById = new Map<string, any>(
      reports.map((report: any) => [report.id, report])
    );

    return pullRequests.map((pullRequest) => {
      const latestReport = pullRequest.latestReportId
        ? reportsById.get(pullRequest.latestReportId)
        : null;
      return {
        ...pullRequest,
        latestRiskLevel: latestReport?.riskLevel ?? null
      };
    });
  }

  /** 更新报告中指定 finding 的状态（JSON 列内修改） */
  async updateFindingStatus(
    reportId: string,
    findingIndex: number,
    status: import("@shipguard/shared").FindingStatus
  ): Promise<AnalysisReportRecord | null> {
    const report = await (this.prisma as any).analysisReport.findUnique({
      where: { id: reportId }
    });
    if (!report) return null;
    const findings = report.findings as any[];
    if (findingIndex < 0 || findingIndex >= findings.length) return null;
    findings[findingIndex] = { ...findings[findingIndex], status };
    const updated = await (this.prisma as any).analysisReport.update({
      where: { id: reportId },
      data: { findings }
    });
    return this.toAnalysisReportRecord(updated);
  }

  private toAnalysisReportRecord(report: any): AnalysisReportRecord {
    return {
      id: report.id,
      organizationId: report.organizationId,
      repositoryId: report.repositoryId,
      pullRequestId: report.pullRequestId,
      analysisJobId: report.analysisJobId,
      headSha: report.headSha,
      evidencePackVersion: report.evidencePackVersion,
      summary: report.summary,
      riskLevel: report.riskLevel,
      recommendation: report.recommendation,
      findings: report.findings,
      missingTests: report.missingTests,
      evidencePack: report.evidencePack,
      promptVersions: report.promptVersions,
      modelInfo: report.modelInfo,
      rawOutputs: report.rawOutputs,
      validationErrors: report.validationErrors,
      uncertaintyNotes: (report.uncertaintyNotes ?? []) as any[],
      generatedAt: report.generatedAt
    };
  }

  private toGithubCheckRunRecord(checkRun: any): GithubCheckRunRecord {
    return {
      id: checkRun.id,
      organizationId: checkRun.organizationId,
      repositoryId: checkRun.repositoryId,
      pullRequestId: checkRun.pullRequestId,
      analysisJobId: checkRun.analysisJobId,
      analysisReportId: checkRun.analysisReportId,
      headSha: checkRun.headSha,
      checkRunId:
        checkRun.checkRunId === null ? null : Number(checkRun.checkRunId),
      status: checkRun.status,
      conclusion: checkRun.conclusion,
      detailsUrl: checkRun.detailsUrl,
      publishError: checkRun.publishError,
      retryCount: checkRun.retryCount,
      publishedAt: checkRun.publishedAt
    };
  }

  private async transitionAgentTask(
    taskId: string,
    data: Record<string, unknown>
  ): Promise<AgentTaskRecord | null> {
    const existing = await (this.prisma as any).agentTask.findUnique({
      where: { id: taskId }
    });
    if (!existing) {
      return null;
    }
    const task = await (this.prisma as any).agentTask.update({
      where: { id: taskId },
      data,
      include: { patch: true, sandboxRun: true }
    });
    return this.toAgentTaskRecord(task);
  }

  private toAgentTaskRecord(task: any): AgentTaskRecord {
    return {
      id: task.id,
      organizationId: task.organizationId,
      repositoryId: task.repositoryId,
      pullRequestId: task.pullRequestId,
      analysisReportId: task.analysisReportId,
      externalAgentId: task.externalAgentId,
      provider: task.provider,
      status: task.status,
      taskType: task.taskType,
      source: task.source ?? {},
      instructions: task.instructions,
      headSha: task.headSha,
      errorCode: task.errorCode,
      errorMessage: task.errorMessage,
      arbitrationGroupId: task.arbitrationGroupId ?? null,
      arbitrationScore: task.arbitrationScore ?? null,
      approvedAt: task.approvedAt,
      rejectedAt: task.rejectedAt,
      cancelledAt: task.cancelledAt,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      patch: task.patch ? toAgentPatchRecord(task.patch) : null,
      sandboxRun: task.sandboxRun ? toSandboxRunRecord(task.sandboxRun) : null
    };
  }

  async createTeamMemory(input: CreateTeamMemoryInput): Promise<TeamMemoryRecord> {
    const id = stableId("tmem", `${input.organizationId}_${Date.now()}`);
    const row = await (this.prisma as any).teamMemory.create({
      data: {
        id,
        organizationId: input.organizationId,
        repoId: input.repoId ?? null,
        scope: input.scope ?? "organization",
        memoryType: input.memoryType,
        content: input.content,
        source: input.source ?? "manual",
        confidence: input.confidence ?? 1.0,
        status: "active",
        currentVersion: 1,
        createdBy: input.createdBy ?? null,
        updatedBy: null
      }
    });
    await (this.prisma as any).teamMemoryVersion.create({
      data: {
        id: stableId("tmemv", `${id}_v1`),
        memoryId: id,
        version: 1,
        content: input.content
      }
    });
    return toTeamMemoryRecord(row, input.content);
  }

  async getTeamMemory(memoryId: string): Promise<TeamMemoryRecord | null> {
    const row = await (this.prisma as any).teamMemory.findUnique({ where: { id: memoryId } });
    if (!row) return null;
    const latestVersion = await this.getLatestTeamMemoryVersion(memoryId);
    return toTeamMemoryRecord(row, latestVersion?.content ?? null);
  }

  async listTeamMemoriesByOrganization(organizationId: string, filters?: { memoryType?: string; status?: string }): Promise<TeamMemoryRecord[]> {
    const where: any = { organizationId };
    if (filters?.memoryType) where.memoryType = filters.memoryType;
    if (filters?.status) where.status = filters.status;
    const rows = await (this.prisma as any).teamMemory.findMany({ take: 200, where, orderBy: { createdAt: "desc" } });
    return rows.map((row: any) => toTeamMemoryRecord(row, row.content));
  }

  async updateTeamMemory(input: UpdateTeamMemoryInput): Promise<TeamMemoryRecord | null> {
    const existing = await (this.prisma as any).teamMemory.findUnique({ where: { id: input.memoryId } });
    if (!existing) return null;

    const data: any = { updatedBy: input.updatedBy ?? null };
    if (input.status !== undefined) data.status = input.status;
    if (input.confidence !== undefined) data.confidence = input.confidence;

    if (input.content !== undefined && input.content !== existing.content) {
      data.content = input.content;
      data.currentVersion = existing.currentVersion + 1;
      await (this.prisma as any).teamMemoryVersion.create({
        data: {
          id: stableId("tmemv", `${input.memoryId}_v${data.currentVersion}`),
          memoryId: input.memoryId,
          version: data.currentVersion,
          content: input.content
        }
      });
    }

    const row = await (this.prisma as any).teamMemory.update({
      where: { id: input.memoryId },
      data
    });
    const latestVersion = await this.getLatestTeamMemoryVersion(input.memoryId);
    return toTeamMemoryRecord(row, latestVersion?.content ?? null);
  }

  async getLatestTeamMemoryVersion(memoryId: string): Promise<TeamMemoryVersionRecord | null> {
    const row = await (this.prisma as any).teamMemoryVersion.findFirst({
      where: { memoryId },
      orderBy: { version: "desc" }
    });
    return row ? toTeamMemoryVersionRecord(row) : null;
  }

  async appendTeamMemoryVersion(input: { memoryId: string; version: number; content: string }): Promise<TeamMemoryVersionRecord> {
    const row = await (this.prisma as any).teamMemoryVersion.create({
      data: {
        id: stableId("tmemv", `${input.memoryId}_v${input.version}`),
        memoryId: input.memoryId,
        version: input.version,
        content: input.content
      }
    });
    return toTeamMemoryVersionRecord(row);
  }

  async createFindingFeedback(input: { reportId: string; findingIndex: number; findingTitle: string; feedback: string; githubLogin: string; comment?: string | null }): Promise<FindingFeedbackRecord> {
    const report = await (this.prisma as any).analysisReport.findUnique({ where: { id: input.reportId } });
    if (!report) throw new Error("Report not found");

    const id = stableId("ffb", `${input.reportId}_${input.findingIndex}_${Date.now()}`);
    const row = await (this.prisma as any).findingFeedback.create({
      data: {
        id,
        organizationId: report.organizationId,
        reportId: input.reportId,
        findingIndex: input.findingIndex,
        findingTitle: input.findingTitle,
        feedback: input.feedback,
        githubLogin: input.githubLogin,
        comment: input.comment ?? null
      }
    });
    return toFindingFeedbackRecord(row);
  }

  async listFindingFeedbackByReport(reportId: string): Promise<FindingFeedbackRecord[]> {
    const rows = await (this.prisma as any).findingFeedback.findMany({
      take: 200,
      where: { reportId },
      orderBy: { createdAt: "asc" }
    });
    return rows.map(toFindingFeedbackRecord);
  }

  async getFindingFeedbackSummary(reportId: string): Promise<FindingFeedbackSummaryDto> {
    const feedbacks = await (this.prisma as any).findingFeedback.findMany({ take: 200, where: { reportId } });
    const byFeedback: Record<string, number> = {};
    for (const fb of feedbacks) {
      byFeedback[fb.feedback] = (byFeedback[fb.feedback] ?? 0) + 1;
    }
    return { total: feedbacks.length, by_feedback: byFeedback };
  }

  async findAcceptedFindingsByCategory(organizationId: string, category: string, filePathPattern: string): Promise<Array<{ reportId: string; findingIndex: number; findingTitle: string; filePath: string | null; severity: string }>> {
    const positiveFeedbacks = await (this.prisma as any).findingFeedback.findMany({
      take: 200,
      where: {
        feedback: { in: ["accepted_recommendation", "useful"] },
      },
      include: {
        report: {
          select: { organizationId: true, findings: true }
        }
      }
    });

    const orgFeedbacks = positiveFeedbacks.filter((fb: any) => fb.report?.organizationId === organizationId);
    const results: Array<{ reportId: string; findingIndex: number; findingTitle: string; filePath: string | null; severity: string }> = [];

    for (const fb of orgFeedbacks) {
      const findings = fb.report?.findings ?? [];
      const finding = findings[fb.findingIndex];
      if (!finding || finding.category !== category) continue;
      const fp = finding.file_path ?? null;
      if (filePathPattern && fp && !fp.includes(filePathPattern)) continue;
      results.push({
        reportId: fb.reportId,
        findingIndex: fb.findingIndex,
        findingTitle: fb.findingTitle,
        filePath: fp,
        severity: finding.severity ?? "medium"
      });
    }
    return results;
  }

  async getRiskSummary(organizationId: string, since: Date): Promise<RiskSummaryDto> {
    const reports = await (this.prisma as any).analysisReport.findMany({
      take: 200,
      where: { organizationId, generatedAt: { gte: since } },
      select: { riskLevel: true, recommendation: true }
    });

    const riskDistribution: Record<string, number> = {};
    for (const level of RISK_LEVELS) riskDistribution[level] = 0;
    const recommendationDistribution: Record<string, number> = {};
    for (const rec of MERGE_RECOMMENDATIONS) recommendationDistribution[rec] = 0;

    let blockerCount = 0;
    let highRiskCount = 0;
    for (const report of reports) {
      const rl = report.riskLevel as string;
      if (rl in riskDistribution) riskDistribution[rl] += 1;
      const rec = report.recommendation as string;
      if (rec in recommendationDistribution) recommendationDistribution[rec] += 1;
      if (rec === "blocker") blockerCount += 1;
      if (rl === "high" || rl === "critical") highRiskCount += 1;
    }

    const prCount = await (this.prisma as any).pullRequest.count({
      where: { organizationId, updatedAt: { gte: since } }
    });

    return {
      window_hours: windowHoursSince(since),
      total_prs: prCount,
      risk_distribution: riskDistribution as any,
      recommendation_distribution: recommendationDistribution as any,
      blocker_pr_count: blockerCount,
      high_risk_pr_count: highRiskCount
    };
  }

  async getFindingBreakdown(organizationId: string, since: Date): Promise<FindingBreakdownDto> {
    const reports = await (this.prisma as any).analysisReport.findMany({
      take: 200,
      where: { organizationId, generatedAt: { gte: since } },
      select: { id: true, findings: true }
    });

    const bySeverity: Record<string, number> = {};
    for (const level of RISK_LEVELS) bySeverity[level] = 0;
    const fileCounts: Record<string, number> = {};
    let totalFindings = 0;

    for (const report of reports) {
      const findings = Array.isArray(report.findings) ? report.findings : [];
      for (const finding of findings) {
        totalFindings += 1;
        const sev = (finding as any).severity as string;
        if (sev in bySeverity) bySeverity[sev] += 1;
        const fp = (finding as any).file_path as string | null;
        if (fp) fileCounts[fp] = (fileCounts[fp] ?? 0) + 1;
      }
    }

    const topFiles = Object.entries(fileCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([file_path, count]) => ({ file_path, count }));

    const reportIds = reports.map((r: any) => r.id);
    const [findingFeedbacks] = await Promise.all([
      reportIds.length > 0
        ? (this.prisma as any).findingFeedback.findMany({
            take: 200,
            where: { reportId: { in: reportIds }, createdAt: { gte: since } },
            select: { feedback: true }
          })
        : []
    ]);

    const findingFeedbackRate = reportIds.length > 0
      ? findingFeedbacks.length / reportIds.length
      : 0;
    const falsePositiveCount = findingFeedbacks.filter(
      (fb: any) => fb.feedback === "false_positive"
    ).length;
    const falsePositiveRate = findingFeedbacks.length > 0
      ? falsePositiveCount / findingFeedbacks.length
      : 0;

    return {
      window_hours: windowHoursSince(since),
      total_findings: totalFindings,
      by_severity: bySeverity as any,
      top_files: topFiles,
      finding_feedback_rate: Math.round(findingFeedbackRate * 100) / 100,
      false_positive_rate: Math.round(falsePositiveRate * 100) / 100
    };
  }

  async getValueReport(organizationId: string, since: Date): Promise<ValueReportDto> {
    const reports = await (this.prisma as any).analysisReport.findMany({
      take: 200,
      where: { organizationId, generatedAt: { gte: since } },
      select: { id: true, riskLevel: true, generatedAt: true }
    });
    const reportIds = reports.map((r: any) => r.id);

    const [reportFeedbacks, findingFeedbacks, ruleCount, memoryCount, sessions] = await Promise.all([
      reportIds.length > 0
        ? (this.prisma as any).reportFeedback.findMany({
            take: 200,
            where: { analysisReportId: { in: reportIds }, createdAt: { gte: since } },
            select: { rating: true }
          })
        : [],
      reportIds.length > 0
        ? (this.prisma as any).findingFeedback.findMany({
            take: 200,
            where: { reportId: { in: reportIds }, createdAt: { gte: since } },
            select: { feedback: true }
          })
        : [],
      (this.prisma as any).rule.count({ where: { organizationId, enabled: true } }),
      (this.prisma as any).teamMemory.count({ where: { organizationId, status: "active" } }),
      (this.prisma as any).reportSession.findMany({
        take: 200,
        where: { organizationId, createdAt: { gte: since } },
        select: { analysisReportId: true, durationSeconds: true }
      })
    ]);

    const reportFeedbackRate = reportIds.length > 0
      ? reportFeedbacks.length / reportIds.length
      : 0;

    const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
    for (const fb of reportFeedbacks) {
      if (fb.rating === "accurate") ratings.accurate += 1;
      if (fb.rating === "partially_useful") ratings.partially_useful += 1;
      if (fb.rating === "incorrect") ratings.incorrect += 1;
    }

    const highRiskReports = reports.filter(
      (r: any) => r.riskLevel === "high" || r.riskLevel === "critical"
    );
    const highRiskByDate: Record<string, number> = {};
    for (const r of highRiskReports) {
      const date = new Date((r as any).generatedAt).toISOString().slice(0, 10);
      highRiskByDate[date] = (highRiskByDate[date] ?? 0) + 1;
    }
    const highRiskTrend = Object.entries(highRiskByDate)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, count]) => ({ date, count }));

    const openedReportIds = new Set(sessions.map((s: any) => s.analysisReportId));
    const avgDuration = sessions.length > 0
      ? Math.round(sessions.reduce((sum: number, s: any) => sum + (s.durationSeconds ?? 0), 0) / sessions.length)
      : 0;

    return {
      window_hours: windowHoursSince(since),
      total_reports: reportIds.length,
      report_feedback_rate: Math.round(reportFeedbackRate * 100) / 100,
      report_feedback_summary: {
        total: reportFeedbacks.length,
        ratings
      },
      finding_feedback_total: findingFeedbacks.length,
      high_risk_pr_trend: highRiskTrend,
      rules_configured: ruleCount,
      memories_active: memoryCount,
      open_rate: reportIds.length > 0 ? openedReportIds.size / reportIds.length : 0,
      avg_session_duration_seconds: avgDuration,
      total_sessions: sessions.length
    };
  }

  async saveReportSession(input: {
    reportId: string;
    viewerGithubLogin: string;
    data: CreateReportSessionInput;
  }): Promise<ReportSessionDto> {
    const report = await (this.prisma as any).analysisReport.findUnique({
      where: { id: input.reportId }
    });
    if (!report) {
      throw new Error("Report not found");
    }
    const id = stableId("session", `${input.reportId}_${Date.now()}`);
    const session = await (this.prisma as any).reportSession.create({
      data: {
        id,
        organizationId: report.organizationId,
        analysisReportId: input.reportId,
        viewerGithubLogin: input.viewerGithubLogin,
        openedAt: new Date(input.data.opened_at),
        lastActiveAt: new Date(input.data.last_active_at),
        durationSeconds: input.data.duration_seconds,
        scrollDepthPercent: input.data.scroll_depth_percent ?? null,
        sectionsViewed: input.data.sections_viewed ?? [],
        closedAt: null
      }
    });
    return {
      id: session.id,
      report_id: session.analysisReportId,
      viewer_github_login: session.viewerGithubLogin,
      opened_at: session.openedAt.toISOString(),
      last_active_at: session.lastActiveAt.toISOString(),
      duration_seconds: session.durationSeconds,
      scroll_depth_percent: session.scrollDepthPercent,
      sections_viewed: session.sectionsViewed,
      closed_at: session.closedAt?.toISOString() ?? null
    };
  }

  async listAuditLogs(query: {
    organizationId: string;
    action?: string;
    resourceType?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{ items: AuditLogDto[]; next_cursor: string | null; has_more: boolean }> {
    const limit = query.limit ?? 50;
    const where: Record<string, unknown> = { organizationId: query.organizationId };
    if (query.action) where.action = query.action;
    if (query.resourceType) where.resourceType = query.resourceType;
    if (query.cursor) where.createdAt = { lt: new Date(query.cursor) };

    const logs = await (this.prisma as any).auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit + 1
    });

    const has_more = logs.length > limit;
    const items = has_more ? logs.slice(0, limit) : logs;
    const next_cursor = has_more && items.length > 0
      ? items[items.length - 1].createdAt.toISOString()
      : null;

    return {
      items: items.map((l: any) => ({
        id: l.id,
        organization_id: l.organizationId,
        actor_user_id: l.actorUserId,
        actor_type: l.actorType,
        action: l.action,
        resource_type: l.resourceType,
        resource_id: l.resourceId,
        metadata: l.metadata ?? {},
        created_at: l.createdAt.toISOString()
      })),
      next_cursor,
      has_more
    };
  }

  async upsertEngineeringPlan(
    input: UpsertEngineeringPlanInput
  ): Promise<EngineeringPlanRecord> {
    const row = await this.prisma.engineeringPlan.upsert({
      where: {
        repositoryId_sourceType_sourceId: {
          repositoryId: input.repositoryId,
          sourceType: input.sourceType,
          sourceId: input.sourceId
        }
      },
      create: {
        id: input.id,
        organizationId: input.organizationId,
        repositoryId: input.repositoryId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        sourceUrl: input.sourceUrl ?? null,
        status: input.status ?? "draft",
        requirementSummary: input.requirementSummary
      },
      update: {
        requirementSummary: input.requirementSummary,
        sourceUrl: input.sourceUrl ?? undefined,
        status: input.status ?? undefined
      }
    });
    return toEngineeringPlanRecord(row);
  }

  async getEngineeringPlan(
    planId: string
  ): Promise<EngineeringPlanRecord | null> {
    const row = await this.prisma.engineeringPlan.findUnique({
      where: { id: planId }
    });
    return row ? toEngineeringPlanRecord(row) : null;
  }

  async listEngineeringPlansByOrganization(
    organizationId: string,
    filters?: { status?: PlanStatus; sourceType?: PlanSource },
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: EngineeringPlanRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const where: any = { organizationId };
    if (filters?.status) where.status = filters.status;
    if (filters?.sourceType) where.sourceType = filters.sourceType;

    const rows = await this.prisma.engineeringPlan.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit + 1,
      cursor: pagination?.cursor ? { id: pagination.cursor } : undefined,
      skip: pagination?.cursor ? 1 : 0
    });

    const has_more = rows.length > limit;
    const items = has_more ? rows.slice(0, -1) : rows;
    return {
      items: items.map(toEngineeringPlanRecord),
      next_cursor: has_more ? items[items.length - 1].id : null,
      has_more
    };
  }

  async updateEngineeringPlanStatus(
    planId: string,
    status: PlanStatus,
    error?: string
  ): Promise<EngineeringPlanRecord | null> {
    const row = await this.prisma.engineeringPlan.update({
      where: { id: planId },
      data: { status, error: error ?? null }
    }).catch(() => null);
    return row ? toEngineeringPlanRecord(row) : null;
  }

  // Release Guard (P4)
  async createRelease(input: CreateReleaseInput): Promise<ReleaseRecord> {
    const row = await (this.prisma as any).release.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        repositoryId: input.repositoryId,
        versionTag: input.versionTag,
        targetBranch: input.targetBranch ?? "main",
        headSha: input.headSha ?? null,
        releaseType: input.releaseType ?? "standard",
        includedPrIds: input.includedPrIds ?? [],
        createdBy: input.createdBy ?? null
      }
    });
    return toReleaseRecord(row);
  }

  async getRelease(releaseId: string): Promise<ReleaseRecord | null> {
    const row = await (this.prisma as any).release.findUnique({
      where: { id: releaseId }
    });
    return row ? toReleaseRecord(row) : null;
  }

  async listReleasesByOrganization(
    organizationId: string,
    filters?: { repositoryId?: string; status?: string },
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: ReleaseRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const where: any = { organizationId };
    if (filters?.repositoryId) where.repositoryId = filters.repositoryId;
    if (filters?.status) where.status = filters.status;

    const rows = await (this.prisma as any).release.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit + 1,
      cursor: pagination?.cursor ? { id: pagination.cursor } : undefined,
      skip: pagination?.cursor ? 1 : 0
    });

    const has_more = rows.length > limit;
    const items = has_more ? rows.slice(0, -1) : rows;
    return {
      items: items.map(toReleaseRecord),
      next_cursor: has_more ? items[items.length - 1].id : null,
      has_more
    };
  }

  async updateReleaseStatus(releaseId: string, status: string): Promise<ReleaseRecord | null> {
    const data: any = { status };
    if (status === "rolled_out") data.releasedAt = new Date();
    if (status === "rolled_back") data.rolledBackAt = new Date();
    const row = await (this.prisma as any).release.update({
      where: { id: releaseId },
      data
    }).catch(() => null);
    return row ? toReleaseRecord(row) : null;
  }

  async saveReleaseReport(input: CreateReleaseReportInput): Promise<ReleaseReportRecord> {
    const row = await (this.prisma as any).releaseReport.upsert({
      where: { releaseId: input.releaseId },
      create: {
        id: input.id,
        organizationId: input.organizationId,
        repositoryId: input.repositoryId,
        releaseId: input.releaseId,
        riskLevel: input.riskLevel,
        releaseRecommendation: input.releaseRecommendation,
        includedPrs: input.includedPrs ?? [],
        migrationRisks: input.migrationRisks ?? [],
        featureFlagRecommendations: input.featureFlagRecommendations ?? [],
        monitoringPlan: input.monitoringPlan ?? [],
        riskJustification: input.riskJustification ?? null,
        sourceRefs: input.sourceRefs ?? []
      },
      update: {
        riskLevel: input.riskLevel,
        releaseRecommendation: input.releaseRecommendation,
        includedPrs: input.includedPrs ?? [],
        migrationRisks: input.migrationRisks ?? [],
        featureFlagRecommendations: input.featureFlagRecommendations ?? [],
        monitoringPlan: input.monitoringPlan ?? [],
        riskJustification: input.riskJustification ?? null,
        sourceRefs: input.sourceRefs ?? []
      }
    });
    return toReleaseReportRecord(row);
  }

  async getReleaseReport(releaseId: string): Promise<ReleaseReportRecord | null> {
    const row = await (this.prisma as any).releaseReport.findUnique({
      where: { releaseId }
    });
    return row ? toReleaseReportRecord(row) : null;
  }

  async saveRolloutPlan(input: CreateRolloutPlanInput): Promise<RolloutPlanRecord> {
    const row = await (this.prisma as any).rolloutPlan.upsert({
      where: { releaseId: input.releaseId },
      create: {
        id: input.id,
        organizationId: input.organizationId,
        repositoryId: input.repositoryId,
        releaseId: input.releaseId,
        rolloutStrategy: input.rolloutStrategy ?? "full",
        rolloutSteps: input.rolloutSteps ?? [],
        rollbackSteps: input.rollbackSteps ?? [],
        approvalRequirements: input.approvalRequirements ?? [],
        rollbackTriggers: input.rollbackTriggers ?? [],
        estimatedDurationMinutes: input.estimatedDurationMinutes ?? null,
        uncertaintyNotes: input.uncertaintyNotes ?? []
      },
      update: {
        rolloutStrategy: input.rolloutStrategy ?? undefined,
        rolloutSteps: input.rolloutSteps ?? undefined,
        rollbackSteps: input.rollbackSteps ?? undefined,
        approvalRequirements: input.approvalRequirements ?? undefined,
        rollbackTriggers: input.rollbackTriggers ?? undefined,
        estimatedDurationMinutes: input.estimatedDurationMinutes ?? undefined,
        uncertaintyNotes: input.uncertaintyNotes ?? undefined
      }
    });
    return toRolloutPlanRecord(row);
  }

  async getRolloutPlan(releaseId: string): Promise<RolloutPlanRecord | null> {
    const row = await (this.prisma as any).rolloutPlan.findUnique({
      where: { releaseId }
    });
    return row ? toRolloutPlanRecord(row) : null;
  }

  // Feature Flag (P4-G1) — TODO: 实现完整的 Prisma 读写
  async getFeatureFlagConfig(_organizationId: string): Promise<import("../shipguard-store.port").FeatureFlagConfigRecord | null> {
    return null;
  }

  async saveFeatureFlagConfig(config: Omit<import("../shipguard-store.port").FeatureFlagConfigRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").FeatureFlagConfigRecord> {
    // 按 organizationId 查找已有记录，有则更新，无则创建
    const existing = await (this.prisma as any).featureFlagConfig.findFirst({
      where: { organizationId: config.organizationId }
    });

    const now = new Date();
    let row: any;
    if (existing) {
      row = await (this.prisma as any).featureFlagConfig.update({
        where: { id: existing.id },
        data: {
          provider: config.provider,
          sdkKey: config.sdkKey,
          projectKey: config.projectKey ?? null,
          environment: config.environment,
          enabled: config.enabled,
          updatedAt: now,
        }
      });
    } else {
      row = await (this.prisma as any).featureFlagConfig.create({
        data: {
          id: config.id,
          organizationId: config.organizationId,
          provider: config.provider,
          sdkKey: config.sdkKey,
          projectKey: config.projectKey ?? null,
          environment: config.environment,
          enabled: config.enabled,
          createdAt: now,
          updatedAt: now,
        }
      });
    }
    return {
      id: row.id,
      organizationId: row.organizationId,
      provider: row.provider,
      sdkKey: row.sdkKey,
      projectKey: row.projectKey ?? null,
      environment: row.environment,
      enabled: row.enabled,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  // Arbitration
  async getTasksByArbitrationGroupId(
    arbitrationGroupId: string
  ): Promise<import("../shipguard-store.port").AgentTaskRecord[]> {
    const tasks = await (this.prisma as any).agentTask.findMany({
      take: 200,
      where: { arbitrationGroupId },
      include: { patch: true, sandboxRun: true },
      orderBy: { createdAt: "asc" }
    });
    return tasks.map((task: any) => this.toAgentTaskRecord(task));
  }

  async updateTaskArbitrationScore(
    taskId: string,
    score: number
  ): Promise<void> {
    await (this.prisma as any).agentTask.update({
      where: { id: taskId },
      data: { arbitrationScore: score }
    });
  }

  // Rollback Plan (P4-G3)
  async getRollbackPlanRecord(releaseId: string): Promise<import("../shipguard-store.port").RollbackPlanRecord | null> {
    const row = await (this.prisma as any).rollbackPlan.findUnique({ where: { releaseId } });
    return row ? toRollbackPlanRecord(row) : null;
  }

  async saveRollbackPlanRecord(record: Omit<import("../shipguard-store.port").RollbackPlanRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").RollbackPlanRecord> {
    const row = await (this.prisma as any).rollbackPlan.upsert({
      where: { releaseId: record.releaseId },
      update: {
        codeRollback: record.codeRollback,
        configRollback: record.configRollback,
        featureFlagRollback: record.featureFlagRollback,
        databaseRollback: record.databaseRollback,
        dataRepair: record.dataRepair,
        verificationSteps: record.verificationSteps,
        owners: record.owners,
        estimatedMinutes: record.estimatedMinutes,
        risks: record.risks
      },
      create: {
        id: record.id,
        releaseId: record.releaseId,
        organizationId: record.organizationId,
        codeRollback: record.codeRollback,
        configRollback: record.configRollback,
        featureFlagRollback: record.featureFlagRollback,
        databaseRollback: record.databaseRollback,
        dataRepair: record.dataRepair,
        verificationSteps: record.verificationSteps,
        owners: record.owners,
        estimatedMinutes: record.estimatedMinutes,
        risks: record.risks
      }
    });
    return toRollbackPlanRecord(row);
  }

  // Monitoring Plan (P4-G4)
  async getMonitoringPlanRecord(releaseReportId: string): Promise<import("../shipguard-store.port").MonitoringPlanRecord | null> {
    const row = await (this.prisma as any).monitoringPlan.findUnique({ where: { releaseReportId } });
    return row ? toMonitoringPlanRecord(row) : null;
  }

  async saveMonitoringPlanRecord(record: Omit<import("../shipguard-store.port").MonitoringPlanRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").MonitoringPlanRecord> {
    const row = await (this.prisma as any).monitoringPlan.upsert({
      where: { releaseReportId: record.releaseReportId },
      update: {
        metrics: record.metrics,
        alerts: record.alerts,
        dashboards: record.dashboards,
        owners: record.owners
      },
      create: {
        id: record.id,
        releaseReportId: record.releaseReportId,
        organizationId: record.organizationId,
        metrics: record.metrics,
        alerts: record.alerts,
        dashboards: record.dashboards,
        owners: record.owners
      }
    });
    return toMonitoringPlanRecord(row);
  }

  // Technical Debt Radar (P5-6)
  async saveDebtRadarSnapshot(snapshot: Omit<DebtRadarSnapshotRecord, "createdAt">): Promise<DebtRadarSnapshotRecord> {
    const row = await (this.prisma as any).debtRadarSnapshot.create({
      data: {
        id: snapshot.id,
        organizationId: snapshot.organizationId,
        repositoryId: snapshot.repositoryId,
        snapshotAt: snapshot.snapshotAt,
        hotSpots: snapshot.hotSpots,
        metrics: snapshot.metrics
      }
    });
    return toDebtRadarSnapshotRecord(row);
  }

  async getLatestDebtRadarSnapshot(repositoryId: string): Promise<DebtRadarSnapshotRecord | null> {
    const row = await (this.prisma as any).debtRadarSnapshot.findFirst({
      where: { repositoryId },
      orderBy: { snapshotAt: "desc" }
    });
    return row ? toDebtRadarSnapshotRecord(row) : null;
  }

  async listDebtRadarSnapshots(repositoryId: string, limit: number): Promise<DebtRadarSnapshotRecord[]> {
    const rows = await (this.prisma as any).debtRadarSnapshot.findMany({
      where: { repositoryId },
      orderBy: { snapshotAt: "desc" },
      take: limit
    });
    return rows.map((row: any) => toDebtRadarSnapshotRecord(row));
  }

  // Auto Fix (P5-1)
  async createAutoFixRun(input: Omit<import("../shipguard-store.port").AutoFixRunRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").AutoFixRunRecord> {
    const row = await (this.prisma as any).autoFixRun.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        findingId: input.findingId,
        analysisReportId: input.analysisReportId,
        agentTaskId: input.agentTaskId ?? null,
        fixCategory: input.fixCategory,
        status: input.status,
        patchRef: input.patchRef ?? null,
        verificationResult: input.verificationResult ?? null,
        draftPrUrl: input.draftPrUrl ?? null,
      }
    });
    return {
      id: row.id,
      organizationId: row.organizationId,
      findingId: row.findingId,
      analysisReportId: row.analysisReportId,
      agentTaskId: row.agentTaskId ?? null,
      fixCategory: row.fixCategory,
      status: row.status,
      patchRef: row.patchRef ?? null,
      verificationResult: row.verificationResult,
      draftPrUrl: row.draftPrUrl ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async getAutoFixRun(_id: string): Promise<import("../shipguard-store.port").AutoFixRunRecord | null> {
    return null;
  }

  async listAutoFixRunsByReport(_reportId: string): Promise<import("../shipguard-store.port").AutoFixRunRecord[]> {
    return [];
  }

  async updateAutoFixRunStatus(_id: string, _status: string, _updates?: Partial<Pick<import("../shipguard-store.port").AutoFixRunRecord, "agentTaskId" | "patchRef" | "verificationResult" | "draftPrUrl">>): Promise<void> {
    // stub: not implemented
  }

  // Refactor Planner (P5-5)
  async createRefactorPlan(input: Omit<RefactorPlanRecord, "createdAt" | "updatedAt">): Promise<RefactorPlanRecord> {
    const row = await (this.prisma as any).refactorPlan.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        repositoryId: input.repositoryId,
        goal: input.goal,
        targetModules: input.targetModules ?? [],
        phases: input.phases ?? [],
        compatibilityBoundaries: input.compatibilityBoundaries ?? [],
        riskPaths: input.riskPaths ?? [],
        ownerSuggestions: input.ownerSuggestions ?? [],
        status: input.status,
        createdBy: input.createdBy ?? null,
      }
    });
    return toRefactorPlanRecord(row);
  }

  async getRefactorPlan(_id: string): Promise<RefactorPlanRecord | null> {
    return null;
  }

  async listRefactorPlans(_repositoryId: string, _limit: number): Promise<RefactorPlanRecord[]> {
    return [];
  }

  async updateRefactorPlanStatus(_id: string, _status: string): Promise<void> {
    // stub: not implemented
  }

  // Dependency Maintenance (P5-4)
  async createDependencyScanRun(input: Omit<DependencyScanRunRecord, "createdAt" | "updatedAt">): Promise<DependencyScanRunRecord> {
    const row = await (this.prisma as any).dependencyScanRun.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        repositoryId: input.repositoryId,
        scanType: input.scanType,
        status: input.status,
        dependencies: input.dependencies ?? [],
        securityAlerts: input.securityAlerts ?? [],
        riskReport: input.riskReport ?? null,
      }
    });
    return {
      id: row.id,
      organizationId: row.organizationId,
      repositoryId: row.repositoryId,
      scanType: row.scanType,
      status: row.status,
      dependencies: row.dependencies ?? [],
      securityAlerts: row.securityAlerts ?? [],
      riskReport: row.riskReport,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async getDependencyScanRun(_id: string): Promise<DependencyScanRunRecord | null> {
    return null;
  }

  async listDependencyScanRuns(_repositoryId: string, _limit: number): Promise<DependencyScanRunRecord[]> {
    return [];
  }

  // Test Generation (P5-2)
  async createTestGenerationRun(input: Omit<TestGenerationRunRecord, "createdAt" | "updatedAt">): Promise<TestGenerationRunRecord> {
    const row = await (this.prisma as any).testGenerationRun.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        findingId: input.findingId,
        analysisReportId: input.analysisReportId,
        agentTaskId: input.agentTaskId ?? null,
        testTypes: input.testTypes ?? [],
        framework: input.framework,
        status: input.status,
        testCode: input.testCode ?? null,
        testResult: input.testResult ?? null,
        coverageReport: input.coverageReport ?? null,
      }
    });
    return {
      id: row.id,
      organizationId: row.organizationId,
      findingId: row.findingId,
      analysisReportId: row.analysisReportId,
      agentTaskId: row.agentTaskId ?? null,
      testTypes: row.testTypes ?? [],
      framework: row.framework,
      status: row.status,
      testCode: row.testCode ?? null,
      testResult: row.testResult,
      coverageReport: row.coverageReport,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async getTestGenerationRun(_id: string): Promise<TestGenerationRunRecord | null> {
    return null;
  }

  async listTestGenerationRunsByReport(_reportId: string): Promise<TestGenerationRunRecord[]> {
    return [];
  }

  async updateTestGenerationRun(_id: string, _updates: Partial<Pick<TestGenerationRunRecord, "agentTaskId" | "status" | "testCode" | "testResult" | "coverageReport">>): Promise<void> {
    // stub: not implemented
  }

  // Bug-to-Fix Agent (P5-3)
  async createBugFixRun(input: Omit<BugFixRunRecord, "createdAt" | "updatedAt">): Promise<BugFixRunRecord> {
    const row = await (this.prisma as any).bugFixRun.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        repositoryId: input.repositoryId,
        sentryEventId: input.sentryEventId,
        status: input.status,
        errorMessage: input.errorMessage,
        errorType: input.errorType,
        severity: input.severity,
        affectedUsers: input.affectedUsers,
        frequency: input.frequency,
        agentTaskId: input.agentTaskId,
        patchRef: input.patchRef,
        draftPrUrl: input.draftPrUrl,
        verificationResult: input.verificationResult,
        relatedPrNumber: input.relatedPrNumber,
        stackFramesSummary: input.stackFramesSummary,
        repositoryFullName: input.repositoryFullName,
      }
    });
    return this.toBugFixRunRecord(row);
  }

  async getBugFixRun(id: string): Promise<BugFixRunRecord | null> {
    const row = await (this.prisma as any).bugFixRun.findUnique({ where: { id } });
    return row ? this.toBugFixRunRecord(row) : null;
  }

  async findBugFixRunBySentryEventId(sentryEventId: string): Promise<BugFixRunRecord | null> {
    const row = await (this.prisma as any).bugFixRun.findUnique({
      where: { sentryEventId }
    });
    return row ? this.toBugFixRunRecord(row) : null;
  }

  async listBugFixRuns(orgId: string, filters?: { status?: string; repositoryId?: string }, pagination?: { cursor?: string; limit?: number }): Promise<{ items: BugFixRunRecord[]; hasMore: boolean }> {
    const limit = pagination?.limit ?? 50;
    const where: Record<string, unknown> = { organizationId: orgId };
    if (filters?.status) where.status = filters.status;
    if (filters?.repositoryId) where.repositoryId = filters.repositoryId;
    if (pagination?.cursor) {
      where.createdAt = { lt: new Date(pagination.cursor) };
    }

    const rows = await (this.prisma as any).bugFixRun.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit + 1
    });

    const hasMore = rows.length > limit;
    const items = (hasMore ? rows.slice(0, limit) : rows).map((row: any) => this.toBugFixRunRecord(row));

    return { items, hasMore };
  }

  async updateBugFixRun(id: string, updates: Partial<Pick<BugFixRunRecord, "status" | "agentTaskId" | "patchRef" | "draftPrUrl" | "verificationResult" | "relatedPrNumber">>): Promise<void> {
    const data: Record<string, unknown> = {};
    if (updates.status !== undefined) data.status = updates.status;
    if (updates.agentTaskId !== undefined) data.agentTaskId = updates.agentTaskId;
    if (updates.patchRef !== undefined) data.patchRef = updates.patchRef;
    if (updates.draftPrUrl !== undefined) data.draftPrUrl = updates.draftPrUrl;
    if (updates.verificationResult !== undefined) data.verificationResult = updates.verificationResult;
    if (updates.relatedPrNumber !== undefined) data.relatedPrNumber = updates.relatedPrNumber;
    await (this.prisma as any).bugFixRun.update({
      where: { id },
      data
    });
  }

  private toBugFixRunRecord(row: any): BugFixRunRecord {
    return {
      id: row.id,
      organizationId: row.organizationId,
      repositoryId: row.repositoryId,
      sentryEventId: row.sentryEventId,
      status: row.status,
      errorMessage: row.errorMessage,
      errorType: row.errorType,
      severity: row.severity,
      affectedUsers: row.affectedUsers,
      frequency: row.frequency,
      agentTaskId: row.agentTaskId,
      patchRef: row.patchRef,
      draftPrUrl: row.draftPrUrl,
      verificationResult: row.verificationResult,
      relatedPrNumber: row.relatedPrNumber,
      stackFramesSummary: row.stackFramesSummary,
      repositoryFullName: row.repositoryFullName,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  // ============================================================
  // Phase C: P6 Delivery OS
  // ============================================================

  // T24: Delivery Graph
  async createDeliveryNode(input: Omit<DeliveryNodeRecord, "createdAt" | "updatedAt">): Promise<DeliveryNodeRecord> {
    const now = new Date();
    const row = await (this.prisma as any).deliveryNode.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        repositoryId: input.repositoryId ?? null,
        type: input.type,
        name: input.name,
        metadata: input.metadata ?? {},
        createdAt: now,
        updatedAt: now,
      }
    });
    return toDeliveryNodeRecord(row);
  }

  async getDeliveryNode(id: string): Promise<DeliveryNodeRecord | null> {
    const row = await (this.prisma as any).deliveryNode.findUnique({ where: { id } });
    return row ? toDeliveryNodeRecord(row) : null;
  }

  async listDeliveryNodes(organizationId: string, filters?: { type?: string; repositoryId?: string }): Promise<DeliveryNodeRecord[]> {
    const where: any = { organizationId };
    if (filters?.type) where.type = filters.type;
    if (filters?.repositoryId) where.repositoryId = filters.repositoryId;
    const rows = await (this.prisma as any).deliveryNode.findMany({
      take: 200,
      where,
      orderBy: { createdAt: "desc" }
    });
    return rows.map((row: any) => toDeliveryNodeRecord(row));
  }

  async deleteDeliveryNode(id: string): Promise<void> {
    await (this.prisma as any).deliveryNode.delete({ where: { id } }).catch(() => {});
  }

  async createDeliveryEdge(input: Omit<DeliveryEdgeRecord, "createdAt">): Promise<DeliveryEdgeRecord> {
    const row = await (this.prisma as any).deliveryEdge.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        sourceNodeId: input.sourceNodeId,
        targetNodeId: input.targetNodeId,
        relationType: input.relationType,
        metadata: input.metadata ?? {},
        createdAt: new Date(),
      }
    });
    return toDeliveryEdgeRecord(row);
  }

  async listDeliveryEdges(organizationId: string, filters?: { relationType?: string }): Promise<DeliveryEdgeRecord[]> {
    const where: any = { organizationId };
    if (filters?.relationType) where.relationType = filters.relationType;
    const rows = await (this.prisma as any).deliveryEdge.findMany({
      take: 200,
      where,
      orderBy: { createdAt: "desc" }
    });
    return rows.map((row: any) => toDeliveryEdgeRecord(row));
  }

  async deleteDeliveryEdge(id: string): Promise<void> {
    await (this.prisma as any).deliveryEdge.delete({ where: { id } }).catch(() => {});
  }

  // T26: Policy Engine
  async createPolicy(input: Omit<import("../shipguard-store.port").PolicyRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").PolicyRecord> {
    const row = await (this.prisma as any).policy.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        name: input.name,
        description: input.description,
        condition: input.condition,
        action: input.action,
        severity: input.severity,
        enabled: input.enabled,
        version: input.version,
      }
    });
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      description: row.description,
      condition: row.condition,
      action: row.action,
      severity: row.severity,
      enabled: row.enabled,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async getPolicy(_id: string): Promise<import("../shipguard-store.port").PolicyRecord | null> {
    return null;
  }

  async listPolicies(_organizationId: string, _filters?: { enabled?: boolean }): Promise<import("../shipguard-store.port").PolicyRecord[]> {
    return [];
  }

  async updatePolicy(_id: string, _updates: Partial<Omit<import("../shipguard-store.port").PolicyRecord, "id" | "organizationId" | "createdAt">>): Promise<import("../shipguard-store.port").PolicyRecord | null> {
    return null;
  }

  async deletePolicy(_id: string): Promise<void> {
    // stub: not implemented
  }

  // T27: Enterprise Governance

  async getSSOConfig(orgId: string): Promise<import("../shipguard-store.port").SSOConfigRecord | null> {
    const row = await (this.prisma as any).ssoConfig.findUnique({ where: { orgId } });
    if (!row) return null;
    return toSSOConfigRecord(row);
  }

  async saveSSOConfig(input: Omit<import("../shipguard-store.port").SSOConfigRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").SSOConfigRecord> {
    const row = await (this.prisma as any).ssoConfig.upsert({
      where: { orgId: input.orgId },
      create: { ...input, createdAt: new Date(), updatedAt: new Date() },
      update: { ...input, updatedAt: new Date() }
    });
    return toSSOConfigRecord(row);
  }

  async listCustomRoles(orgId: string): Promise<import("../shipguard-store.port").CustomRoleRecord[]> {
    const rows = await (this.prisma as any).customRole.findMany({ take: 200, where: { orgId }, orderBy: { createdAt: "desc" } });
    return rows.map(toCustomRoleRecord);
  }

  async createCustomRole(input: Omit<import("../shipguard-store.port").CustomRoleRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").CustomRoleRecord> {
    const row = await (this.prisma as any).customRole.create({
      data: { ...input, createdAt: new Date(), updatedAt: new Date() }
    });
    return toCustomRoleRecord(row);
  }

  async updateCustomRole(id: string, updates: Partial<Omit<import("../shipguard-store.port").CustomRoleRecord, "id" | "orgId" | "createdAt">>): Promise<import("../shipguard-store.port").CustomRoleRecord | null> {
    try {
      const row = await (this.prisma as any).customRole.update({
        where: { id },
        data: { ...updates, updatedAt: new Date() }
      });
      return toCustomRoleRecord(row);
    } catch {
      return null;
    }
  }

  async deleteCustomRole(id: string): Promise<void> {
    await (this.prisma as any).customRole.delete({ where: { id } });
  }

  async getRoleAssignments(userId: string): Promise<import("../shipguard-store.port").RoleAssignmentRecord[]> {
    const rows = await (this.prisma as any).roleAssignment.findMany({ take: 200, where: { userId } });
    return rows.map(toRoleAssignmentRecord);
  }

  async assignRole(input: Omit<import("../shipguard-store.port").RoleAssignmentRecord, "assignedAt">): Promise<import("../shipguard-store.port").RoleAssignmentRecord> {
    const row = await (this.prisma as any).roleAssignment.upsert({
      where: { userId_roleId: { userId: input.userId, roleId: input.roleId } },
      create: { ...input, assignedAt: new Date() },
      update: { assignedBy: input.assignedBy, assignedAt: new Date() }
    });
    return toRoleAssignmentRecord(row);
  }

  async removeRoleAssignment(id: string): Promise<void> {
    await (this.prisma as any).roleAssignment.delete({ where: { id } });
  }

  async getLLMProviderConfigs(orgId: string): Promise<import("../shipguard-store.port").LLMProviderConfigRecord[]> {
    const rows = await (this.prisma as any).lLMProviderConfig.findMany({ take: 200, where: { orgId } });
    return rows.map(toLLMProviderConfigRecord);
  }

  async saveLLMProviderConfig(input: Omit<import("../shipguard-store.port").LLMProviderConfigRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").LLMProviderConfigRecord> {
    const row = await (this.prisma as any).lLMProviderConfig.upsert({
      where: { id: input.id },
      create: { ...input, createdAt: new Date(), updatedAt: new Date() },
      update: { ...input, updatedAt: new Date() }
    });
    return toLLMProviderConfigRecord(row);
  }

  async deleteLLMProviderConfig(id: string): Promise<void> {
    await (this.prisma as any).lLMProviderConfig.delete({ where: { id } });
  }

  async getDataResidencyConfig(orgId: string): Promise<import("../shipguard-store.port").DataResidencyConfigRecord | null> {
    const row = await (this.prisma as any).dataResidencyConfig.findUnique({ where: { orgId } });
    if (!row) return null;
    return toDataResidencyConfigRecord(row);
  }

  async saveDataResidencyConfig(input: Omit<import("../shipguard-store.port").DataResidencyConfigRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").DataResidencyConfigRecord> {
    const row = await (this.prisma as any).dataResidencyConfig.upsert({
      where: { orgId: input.orgId },
      create: { ...input, createdAt: new Date(), updatedAt: new Date() },
      update: { ...input, updatedAt: new Date() }
    });
    return toDataResidencyConfigRecord(row);
  }

  async getComplianceReports(orgId: string, reportType?: string): Promise<import("../shipguard-store.port").ComplianceReportRecord[]> {
    const where: any = { orgId };
    if (reportType) where.reportType = reportType;
    const rows = await (this.prisma as any).complianceReport.findMany({ take: 200, where, orderBy: { generatedAt: "desc" } });
    return rows.map(toComplianceReportRecord);
  }

  async saveComplianceReport(input: Omit<import("../shipguard-store.port").ComplianceReportRecord, "generatedAt">): Promise<import("../shipguard-store.port").ComplianceReportRecord> {
    const row = await (this.prisma as any).complianceReport.create({
      data: { ...input, generatedAt: new Date() }
    });
    return toComplianceReportRecord(row);
  }

  // T25: Delivery Workflow
  async createDeliveryWorkflow(input: Omit<DeliveryWorkflowRecord, "createdAt" | "updatedAt">): Promise<DeliveryWorkflowRecord> {
    const now = new Date();
    const row = await (this.prisma as any).deliveryWorkflow.create({
      data: {
        id: input.id,
        orgId: input.orgId,
        repoId: input.repoId ?? null,
        definitionId: input.definitionId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        status: input.status ?? "pending",
        currentStep: input.currentStep ?? null,
        metadata: input.metadata ?? {},
        createdAt: now,
        updatedAt: now,
      }
    });
    return toDeliveryWorkflowRecord(row);
  }

  async getDeliveryWorkflow(id: string): Promise<DeliveryWorkflowRecord | null> {
    const row = await (this.prisma as any).deliveryWorkflow.findUnique({ where: { id } });
    return row ? toDeliveryWorkflowRecord(row) : null;
  }

  async listDeliveryWorkflows(organizationId: string, filters?: { status?: string; definitionId?: string }): Promise<DeliveryWorkflowRecord[]> {
    const where: any = { orgId: organizationId };
    if (filters?.status) where.status = filters.status;
    if (filters?.definitionId) where.definitionId = filters.definitionId;
    const rows = await (this.prisma as any).deliveryWorkflow.findMany({
      take: 200,
      where,
      orderBy: { updatedAt: "desc" }
    });
    return rows.map((row: any) => toDeliveryWorkflowRecord(row));
  }

  async updateDeliveryWorkflow(id: string, updates: Partial<Omit<DeliveryWorkflowRecord, "id" | "orgId" | "createdAt">>): Promise<DeliveryWorkflowRecord | null> {
    const existing = await (this.prisma as any).deliveryWorkflow.findUnique({ where: { id } });
    if (!existing) return null;
    const data: any = {};
    if (updates.status !== undefined) data.status = updates.status;
    if (updates.currentStep !== undefined) data.currentStep = updates.currentStep;
    if (updates.metadata !== undefined) data.metadata = updates.metadata;
    if (updates.repoId !== undefined) data.repoId = updates.repoId;
    if (updates.definitionId !== undefined) data.definitionId = updates.definitionId;
    if (updates.sourceType !== undefined) data.sourceType = updates.sourceType;
    if (updates.sourceId !== undefined) data.sourceId = updates.sourceId;
    const row = await (this.prisma as any).deliveryWorkflow.update({
      where: { id },
      data
    });
    return toDeliveryWorkflowRecord(row);
  }

  async createWorkflowStepExecution(input: WorkflowStepExecutionRecord): Promise<WorkflowStepExecutionRecord> {
    const row = await (this.prisma as any).workflowStepExecution.create({
      data: {
        id: input.id,
        workflowId: input.workflowId,
        stepName: input.stepName,
        status: input.status ?? "pending",
        evidence: input.evidence ?? {},
        confidence: input.confidence ?? 0,
        auditLog: input.auditLog ?? [],
        approvedBy: input.approvedBy ?? null,
        approvedAt: input.approvedAt ?? null,
        startedAt: input.startedAt ?? null,
        completedAt: input.completedAt ?? null,
        error: input.error ?? null,
      }
    });
    return toWorkflowStepExecutionRecord(row);
  }

  async getWorkflowStepExecutions(workflowId: string): Promise<WorkflowStepExecutionRecord[]> {
    const rows = await (this.prisma as any).workflowStepExecution.findMany({
      take: 200,
      where: { workflowId },
      orderBy: { createdAt: "asc" }
    });
    return rows.map((row: any) => toWorkflowStepExecutionRecord(row));
  }

  async updateWorkflowStepExecution(id: string, updates: Partial<Omit<WorkflowStepExecutionRecord, "id" | "workflowId">>): Promise<WorkflowStepExecutionRecord | null> {
    const existing = await (this.prisma as any).workflowStepExecution.findUnique({ where: { id } });
    if (!existing) return null;
    const data: any = {};
    if (updates.stepName !== undefined) data.stepName = updates.stepName;
    if (updates.status !== undefined) data.status = updates.status;
    if (updates.evidence !== undefined) data.evidence = updates.evidence;
    if (updates.confidence !== undefined) data.confidence = updates.confidence;
    if (updates.auditLog !== undefined) data.auditLog = updates.auditLog;
    if (updates.approvedBy !== undefined) data.approvedBy = updates.approvedBy;
    if (updates.approvedAt !== undefined) data.approvedAt = updates.approvedAt;
    if (updates.startedAt !== undefined) data.startedAt = updates.startedAt;
    if (updates.completedAt !== undefined) data.completedAt = updates.completedAt;
    if (updates.error !== undefined) data.error = updates.error;
    const row = await (this.prisma as any).workflowStepExecution.update({
      where: { id },
      data
    });
    return toWorkflowStepExecutionRecord(row);
  }

  // T28: Auto Merge
  async getAutoMergeConfig(repoId: string): Promise<import("../shipguard-store.port").AutoMergeConfigRecord | null> {
    const row = await (this.prisma as any).autoMergeConfig.findUnique({
      where: { repoId }
    });
    return row ? {
      id: row.id,
      orgId: row.orgId,
      repoId: row.repoId,
      enabled: row.enabled,
      minRiskLevel: row.minRiskLevel,
      requiredCiChecks: row.requiredCiChecks ?? [],
      waitHours: row.waitHours,
      excludedPaths: row.excludedPaths ?? [],
      maxFilesChanged: row.maxFilesChanged,
      requireTests: row.requireTests,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    } : null;
  }

  async saveAutoMergeConfig(input: Omit<import("../shipguard-store.port").AutoMergeConfigRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").AutoMergeConfigRecord> {
    const row = await (this.prisma as any).autoMergeConfig.upsert({
      where: { repoId: input.repoId },
      create: {
        id: input.id,
        orgId: input.orgId,
        repoId: input.repoId,
        enabled: input.enabled,
        minRiskLevel: input.minRiskLevel,
        requiredCiChecks: input.requiredCiChecks,
        waitHours: input.waitHours,
        excludedPaths: input.excludedPaths,
        maxFilesChanged: input.maxFilesChanged,
        requireTests: input.requireTests,
      },
      update: {
        enabled: input.enabled,
        minRiskLevel: input.minRiskLevel,
        requiredCiChecks: input.requiredCiChecks,
        waitHours: input.waitHours,
        excludedPaths: input.excludedPaths,
        maxFilesChanged: input.maxFilesChanged,
        requireTests: input.requireTests,
      }
    });
    return {
      id: row.id,
      orgId: row.orgId,
      repoId: row.repoId,
      enabled: row.enabled,
      minRiskLevel: row.minRiskLevel,
      requiredCiChecks: row.requiredCiChecks ?? [],
      waitHours: row.waitHours,
      excludedPaths: row.excludedPaths ?? [],
      maxFilesChanged: row.maxFilesChanged,
      requireTests: row.requireTests,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async createAutoMergeLog(input: Omit<import("../shipguard-store.port").AutoMergeLogRecord, "createdAt" | "updatedAt">): Promise<import("../shipguard-store.port").AutoMergeLogRecord> {
    const row = await (this.prisma as any).autoMergeLog.create({
      data: {
        id: input.id,
        orgId: input.orgId,
        prId: input.prId,
        configSnapshot: input.configSnapshot,
        checksResult: input.checksResult,
        mergedAt: input.mergedAt,
        mergeMethod: input.mergeMethod,
        status: input.status,
        cancelReason: input.cancelReason,
        failureReason: input.failureReason,
      }
    });
    return {
      id: row.id,
      orgId: row.orgId,
      prId: row.prId,
      configSnapshot: row.configSnapshot ?? {},
      checksResult: row.checksResult ?? {},
      mergedAt: row.mergedAt,
      mergeMethod: row.mergeMethod,
      status: row.status,
      cancelReason: row.cancelReason,
      failureReason: row.failureReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async getAutoMergeLog(id: string): Promise<import("../shipguard-store.port").AutoMergeLogRecord | null> {
    const row = await (this.prisma as any).autoMergeLog.findUnique({
      where: { id }
    });
    return row ? {
      id: row.id,
      orgId: row.orgId,
      prId: row.prId,
      configSnapshot: row.configSnapshot ?? {},
      checksResult: row.checksResult ?? {},
      mergedAt: row.mergedAt,
      mergeMethod: row.mergeMethod,
      status: row.status,
      cancelReason: row.cancelReason,
      failureReason: row.failureReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    } : null;
  }

  async listAutoMergeLogs(prId: string): Promise<import("../shipguard-store.port").AutoMergeLogRecord[]> {
    const rows = await (this.prisma as any).autoMergeLog.findMany({
      take: 200,
      where: { prId },
      orderBy: { createdAt: "desc" }
    });
    return rows.map((row: any) => ({
      id: row.id,
      orgId: row.orgId,
      prId: row.prId,
      configSnapshot: row.configSnapshot ?? {},
      checksResult: row.checksResult ?? {},
      mergedAt: row.mergedAt,
      mergeMethod: row.mergeMethod,
      status: row.status,
      cancelReason: row.cancelReason,
      failureReason: row.failureReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async updateAutoMergeLogStatus(id: string, status: string, updates?: Partial<Pick<import("../shipguard-store.port").AutoMergeLogRecord, "mergedAt" | "cancelReason" | "failureReason">>): Promise<void> {
    const data: Record<string, unknown> = { status };
    if (updates?.mergedAt !== undefined) data.mergedAt = updates.mergedAt;
    if (updates?.cancelReason !== undefined) data.cancelReason = updates.cancelReason;
    if (updates?.failureReason !== undefined) data.failureReason = updates.failureReason;
    await (this.prisma as any).autoMergeLog.update({
      where: { id },
      data
    });
  }
}

function groupBy<T extends Record<string, unknown>>(
  records: T[],
  key: keyof T
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const record of records) {
    const value = record[key];
    if (typeof value !== "string") {
      continue;
    }
    grouped.set(value, [...(grouped.get(value) ?? []), record]);
  }
  return grouped;
}

function latestReportForPullRequest(
  pullRequest: any,
  reports: any[]
): any | null {
  if (pullRequest.latestReportId) {
    const latest = reports.find((report) => report.id === pullRequest.latestReportId);
    if (latest) {
      return latest;
    }
  }
  return reports[0] ?? null;
}

function summarizeFeedback(feedbacks: any[]): {
  total: number;
  ratings: { accurate: number; partially_useful: number; incorrect: number };
  labels: Record<ReportFeedbackLabel, number>;
} {
  const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
  const labels = emptyFeedbackLabelCounts();
  for (const feedback of feedbacks) {
    if (feedback.rating === "accurate") ratings.accurate += 1;
    if (feedback.rating === "partially_useful") ratings.partially_useful += 1;
    if (feedback.rating === "incorrect") ratings.incorrect += 1;
    for (const label of normalizeFeedbackLabels(feedback.labels)) {
      labels[label] += 1;
    }
  }
  return {
    total: feedbacks.length,
    ratings,
    labels
  };
}

function buildPilotFeedbackSummary(
  reports: any[],
  feedbacks: any[]
): PilotFeedbackSummaryDto {
  const reportsWithFeedback = new Set<string>();
  const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
  const labels = emptyFeedbackLabelCounts();
  let scoreTotal = 0;

  for (const feedback of feedbacks) {
    reportsWithFeedback.add(feedback.analysisReportId);
    if (feedback.rating === "accurate") ratings.accurate += 1;
    if (feedback.rating === "partially_useful") ratings.partially_useful += 1;
    if (feedback.rating === "incorrect") ratings.incorrect += 1;
    scoreTotal += feedbackScore(feedback.rating);
    for (const label of normalizeFeedbackLabels(feedback.labels)) {
      labels[label] += 1;
    }
  }

  const highRiskReports = reports.filter(
    (report) => report.riskLevel === "high" || report.riskLevel === "critical"
  );
  const acceptedHighRiskReports = highRiskReports.filter((report) =>
    feedbacks.some(
      (feedback) =>
        feedback.analysisReportId === report.id &&
        (feedback.rating === "accurate" || feedback.rating === "partially_useful")
    )
  );
  const suggestionReports = reports.filter(
    (report) => Array.isArray(report.missingTests) && report.missingTests.length > 0
  );

  return {
    total_reports: reports.length,
    reports_with_feedback: reportsWithFeedback.size,
    feedback_coverage_rate:
      reports.length === 0 ? 0 : reportsWithFeedback.size / reports.length,
    total_feedback: feedbacks.length,
    ratings,
    average_human_score:
      feedbacks.length === 0
        ? null
        : Number((scoreTotal / feedbacks.length).toFixed(2)),
    labels,
    high_risk_report_count: highRiskReports.length,
    high_risk_accepted_count: acceptedHighRiskReports.length,
    high_risk_finding_acceptance_rate:
      highRiskReports.length === 0
        ? 0
        : acceptedHighRiskReports.length / highRiskReports.length,
    suggestion_report_count: suggestionReports.length,
    adopted_suggestion_count: labels.adopted_suggestion,
    suggestion_adoption_rate:
      suggestionReports.length === 0
        ? 0
        : labels.adopted_suggestion / suggestionReports.length,
    reports_opened: 0,
    open_rate: 0
  };
}

function emptyFeedbackLabelCounts(): Record<ReportFeedbackLabel, number> {
  return {
    false_positive: 0,
    missed_risk: 0,
    useful_missing_test: 0,
    adopted_suggestion: 0
  };
}

function normalizeFeedbackLabels(value: unknown): ReportFeedbackLabel[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((label): label is ReportFeedbackLabel =>
    label === "false_positive" ||
    label === "missed_risk" ||
    label === "useful_missing_test" ||
    label === "adopted_suggestion"
  );
}

function feedbackScore(rating: string): number {
  if (rating === "accurate") return 5;
  if (rating === "partially_useful") return 3;
  return 1;
}

function windowHoursSince(since: Date): number {
  return Math.max(1, Math.round((Date.now() - since.getTime()) / (60 * 60 * 1000)));
}

function toAgentPatchRecord(patch: any): AgentPatchRecord {
  return {
    id: patch.id,
    organizationId: patch.organizationId,
    repositoryId: patch.repositoryId,
    pullRequestId: patch.pullRequestId,
    analysisReportId: patch.analysisReportId,
    agentTaskId: patch.agentTaskId,
    patchText: patch.patchText,
    changedFiles: normalizeStringArray(patch.changedFiles),
    testsAdded: normalizeStringArray(patch.testsAdded),
    testsRun: normalizeStringArray(patch.testsRun),
    explanation: patch.explanation,
    confidence: patch.confidence,
    knownLimitations: normalizeStringArray(patch.knownLimitations),
    createdAt: patch.createdAt
  };
}

function toSandboxRunRecord(sandboxRun: any): SandboxRunRecord {
  return {
    id: sandboxRun.id,
    organizationId: sandboxRun.organizationId,
    repositoryId: sandboxRun.repositoryId,
    pullRequestId: sandboxRun.pullRequestId,
    analysisReportId: sandboxRun.analysisReportId,
    agentTaskId: sandboxRun.agentTaskId,
    status: sandboxRun.status,
    policy: sandboxRun.policy ?? {},
    verificationSteps: Array.isArray(sandboxRun.verificationSteps)
      ? sandboxRun.verificationSteps
      : [],
    createdAt: sandboxRun.createdAt
  };
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string");
}

function jsonStable(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(jsonStable).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${jsonStable(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function toTeamMemoryRecord(row: any, latestContent: string | null): TeamMemoryRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repoId: row.repoId,
    scope: row.scope,
    memoryType: row.memoryType,
    content: row.content,
    source: row.source,
    confidence: row.confidence,
    status: row.status,
    currentVersion: row.currentVersion,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    latestContent,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toTeamMemoryVersionRecord(row: any): TeamMemoryVersionRecord {
  return {
    id: row.id,
    memoryId: row.memoryId,
    version: row.version,
    content: row.content,
    createdAt: row.createdAt
  };
}

function toFindingFeedbackRecord(row: any): FindingFeedbackRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    reportId: row.reportId,
    findingIndex: row.findingIndex,
    findingTitle: row.findingTitle,
    feedback: row.feedback,
    githubLogin: row.githubLogin,
    comment: row.comment,
    createdAt: row.createdAt
  };
}

function toEngineeringPlanRecord(row: any): EngineeringPlanRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repositoryId: row.repositoryId,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    sourceUrl: row.sourceUrl,
    status: row.status,
    requirementSummary: row.requirementSummary,
    clarifyingQuestions: row.clarifyingQuestions ?? [],
    affectedModules: row.affectedModules ?? [],
    riskPaths: row.riskPaths ?? [],
    relevantHistory: row.relevantHistory ?? [],
    recommendedSteps: row.recommendedSteps ?? [],
    testPlan: row.testPlan ?? [],
    ownerSuggestions: row.ownerSuggestions ?? [],
    agentSuitability: row.agentSuitability ?? null,
    uncertaintyNotes: row.uncertaintyNotes ?? [],
    sourceRefs: row.sourceRefs ?? [],
    planVersion: row.planVersion,
    error: row.error,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toReleaseRecord(row: any): ReleaseRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repositoryId: row.repositoryId,
    versionTag: row.versionTag,
    targetBranch: row.targetBranch,
    headSha: row.headSha,
    status: row.status,
    releaseType: row.releaseType,
    includedPrIds: row.includedPrIds ?? [],
    releaseRecommendation: row.releaseRecommendation,
    riskSummary: row.riskSummary,
    createdBy: row.createdBy,
    releasedAt: row.releasedAt,
    rolledBackAt: row.rolledBackAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toReleaseReportRecord(row: any): ReleaseReportRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repositoryId: row.repositoryId,
    releaseId: row.releaseId,
    riskLevel: row.riskLevel,
    releaseRecommendation: row.releaseRecommendation,
    includedPrs: row.includedPrs ?? [],
    migrationRisks: row.migrationRisks ?? [],
    featureFlagRecommendations: row.featureFlagRecommendations ?? [],
    monitoringPlan: row.monitoringPlan ?? [],
    riskJustification: row.riskJustification,
    sourceRefs: row.sourceRefs ?? [],
    generatedAt: row.generatedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toRolloutPlanRecord(row: any): RolloutPlanRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repositoryId: row.repositoryId,
    releaseId: row.releaseId,
    rolloutStrategy: row.rolloutStrategy,
    rolloutSteps: row.rolloutSteps ?? [],
    rollbackSteps: row.rollbackSteps ?? [],
    approvalRequirements: row.approvalRequirements ?? [],
    rollbackTriggers: row.rollbackTriggers ?? [],
    estimatedDurationMinutes: row.estimatedDurationMinutes,
    uncertaintyNotes: row.uncertaintyNotes ?? [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toRollbackPlanRecord(row: any): import("../shipguard-store.port").RollbackPlanRecord {
  return {
    id: row.id,
    releaseId: row.releaseId,
    organizationId: row.organizationId,
    codeRollback: row.codeRollback ?? null,
    configRollback: row.configRollback ?? null,
    featureFlagRollback: row.featureFlagRollback ?? null,
    databaseRollback: row.databaseRollback ?? null,
    dataRepair: row.dataRepair ?? null,
    verificationSteps: row.verificationSteps ?? [],
    owners: row.owners ?? [],
    estimatedMinutes: row.estimatedMinutes ?? null,
    risks: row.risks ?? [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toMonitoringPlanRecord(row: any): import("../shipguard-store.port").MonitoringPlanRecord {
  return {
    id: row.id,
    releaseReportId: row.releaseReportId,
    organizationId: row.organizationId,
    metrics: row.metrics ?? [],
    alerts: row.alerts ?? [],
    dashboards: row.dashboards ?? [],
    owners: row.owners ?? [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toDebtRadarSnapshotRecord(row: any): DebtRadarSnapshotRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repositoryId: row.repositoryId,
    snapshotAt: row.snapshotAt,
    hotSpots: row.hotSpots ?? [],
    metrics: row.metrics ?? {},
    createdAt: row.createdAt
  };
}

function toRefactorPlanRecord(row: any): RefactorPlanRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repositoryId: row.repositoryId,
    goal: row.goal,
    targetModules: row.targetModules ?? [],
    phases: row.phases ?? [],
    compatibilityBoundaries: row.compatibilityBoundaries ?? [],
    riskPaths: row.riskPaths ?? [],
    ownerSuggestions: row.ownerSuggestions ?? [],
    status: row.status,
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toDeliveryNodeRecord(row: any): DeliveryNodeRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    repositoryId: row.repositoryId ?? null,
    type: row.type,
    name: row.name,
    metadata: row.metadata ?? {},
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDeliveryEdgeRecord(row: any): DeliveryEdgeRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    sourceNodeId: row.sourceNodeId,
    targetNodeId: row.targetNodeId,
    relationType: row.relationType,
    metadata: row.metadata ?? {},
    createdAt: row.createdAt,
  };
}

function toDeliveryWorkflowRecord(row: any): DeliveryWorkflowRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    repoId: row.repoId ?? null,
    definitionId: row.definitionId,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    status: row.status,
    currentStep: row.currentStep ?? null,
    metadata: row.metadata ?? {},
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toWorkflowStepExecutionRecord(row: any): WorkflowStepExecutionRecord {
  return {
    id: row.id,
    workflowId: row.workflowId,
    stepName: row.stepName,
    status: row.status,
    evidence: row.evidence ?? {},
    confidence: row.confidence ?? 0,
    auditLog: row.auditLog ?? [],
    approvedBy: row.approvedBy ?? null,
    approvedAt: row.approvedAt ?? null,
    startedAt: row.startedAt ?? null,
    completedAt: row.completedAt ?? null,
    error: row.error ?? null,
  };
}

function toSSOConfigRecord(row: any): import("../shipguard-store.port").SSOConfigRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    provider: row.provider,
    entryPoint: row.entryPoint,
    issuer: row.issuer,
    cert: row.cert,
    callbackUrl: row.callbackUrl,
    enabled: row.enabled,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toCustomRoleRecord(row: any): import("../shipguard-store.port").CustomRoleRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    description: row.description,
    permissions: row.permissions ?? {},
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRoleAssignmentRecord(row: any): import("../shipguard-store.port").RoleAssignmentRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    userId: row.userId,
    roleId: row.roleId,
    assignedAt: row.assignedAt,
    assignedBy: row.assignedBy,
  };
}

function toLLMProviderConfigRecord(row: any): import("../shipguard-store.port").LLMProviderConfigRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    providerName: row.providerName,
    apiKey: row.apiKey,
    baseUrl: row.baseUrl,
    modelName: row.modelName,
    enabled: row.enabled,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDataResidencyConfigRecord(row: any): import("../shipguard-store.port").DataResidencyConfigRecord {
  return {
    orgId: row.orgId,
    region: row.region,
    enforced: row.enforced,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toComplianceReportRecord(row: any): import("../shipguard-store.port").ComplianceReportRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    reportType: row.reportType,
    status: row.status,
    controls: row.controls ?? [],
    score: row.score ?? {},
    findings: row.findings ?? [],
    error: row.error ?? null,
    generatedAt: row.generatedAt,
    validUntil: row.validUntil,
  };
}
