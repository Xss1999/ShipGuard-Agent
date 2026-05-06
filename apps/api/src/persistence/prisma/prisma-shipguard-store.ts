import { Injectable } from "@nestjs/common";
import { RepositorySettingsDto } from "@shipguard/shared";
import { randomUUID } from "node:crypto";
import { joinStableId, stableId } from "../../ids";
import {
  AnalysisReportRecord,
  AuditLogRecord,
  GithubCheckRunRecord,
  InstallationSyncInput,
  ManualAnalysisJobInput,
  ReportAccessContext,
  ReportFeedbackDto,
  ReportFeedbackRating,
  ReportFeedbackSummaryDto,
  PullRequestSyncResult,
  PullRequestSyncInput,
  RepositoryRecord,
  ShipGuardStore,
  WebhookEventRecord
} from "../shipguard-store.port";
import { PrismaService } from "./prisma.service";

const TERMINAL_JOB_STATUSES = ["succeeded", "failed", "cancelled"];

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
      where: { deletedAt: null },
      orderBy: { slug: "asc" }
    });
  }

  async listRepositoriesByOrganization(
    organizationId: string
  ): Promise<RepositoryRecord[]> {
    const repositories = await (this.prisma as any).repository.findMany({
      where: { organizationId, isActive: true },
      orderBy: { fullName: "asc" }
    });
    return repositories.map((repository: any) =>
      this.toRepositoryRecord(repository)
    );
  }

  async getRepository(repositoryId: string): Promise<RepositoryRecord | null> {
    const repository = await (this.prisma as any).repository.findUnique({
      where: { id: repositoryId }
    });
    return repository ? this.toRepositoryRecord(repository) : null;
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

  async listPullRequestsByRepository(repositoryId: string): Promise<any[]> {
    const pullRequests = await (this.prisma as any).pullRequest.findMany({
      where: { repositoryId },
      orderBy: { number: "desc" }
    });
    return this.attachLatestReportRisk(pullRequests);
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
    labels?: string[];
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
      windowHours: 24,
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

  private async upsertAnalysisJob(
    analysisJob: PullRequestSyncInput["analysisJob"]
  ): Promise<PullRequestSyncResult> {
    const existing = await (this.prisma as any).analysisJob.findUnique({
      where: { id: analysisJob.id }
    });

    const superseded = await (this.prisma as any).analysisJob.findMany({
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
}

