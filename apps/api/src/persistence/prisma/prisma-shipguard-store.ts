import { Injectable } from "@nestjs/common";
import { RepositorySettingsDto } from "@shipguard/shared";
import type {
  PilotFeedbackSummaryDto,
  PilotPrItemDto,
  PilotSummaryDto,
  ReportFeedbackLabel
} from "@shipguard/shared";
import { randomUUID } from "node:crypto";
import { joinStableId, stableId } from "../../ids";
import {
  AgentPatchRecord,
  AgentTaskRecord,
  AnalysisReportRecord,
  AuditLogRecord,
  CreateAgentTaskPersistenceInput,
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
  SandboxRunRecord,
  ShipGuardStore,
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
        where: { id: { in: repositoryIds } }
      }),
      (this.prisma as any).analysisJob.findMany({
        where: { pullRequestId: { in: pullRequestIds } },
        orderBy: { createdAt: "desc" }
      }),
      (this.prisma as any).analysisReport.findMany({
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
            where: { analysisReportId: { in: reportIds } }
          })
        : [],
      reportIds.length > 0
        ? (this.prisma as any).reportFeedback.findMany({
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

    const externalAgent = await (this.prisma as any).externalAgent.upsert({
      where: {
        organizationId_provider: {
          organizationId: report.organizationId,
          provider: "opencode_cli"
        }
      },
      create: {
        id: stableId("agent", `${report.organizationId}_opencode_cli`),
        organizationId: report.organizationId,
        provider: "opencode_cli",
        displayName: "OpenCode CLI",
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
        provider: "opencode_cli",
        status: "queued",
        taskType: input.taskType,
        source: input.source,
        instructions: input.instructions,
        headSha: report.headSha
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

  async listAgentTasksByReport(reportId: string): Promise<AgentTaskRecord[]> {
    const tasks = await (this.prisma as any).agentTask.findMany({
      where: { analysisReportId: reportId },
      include: { patch: true, sandboxRun: true },
      orderBy: { createdAt: "desc" }
    });
    return tasks.map((task: any) => this.toAgentTaskRecord(task));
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
      approvedAt: task.approvedAt,
      rejectedAt: task.rejectedAt,
      cancelledAt: task.cancelledAt,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      patch: task.patch ? toAgentPatchRecord(task.patch) : null,
      sandboxRun: task.sandboxRun ? toSandboxRunRecord(task.sandboxRun) : null
    };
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
        : labels.adopted_suggestion / suggestionReports.length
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

