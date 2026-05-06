import {
  AnalysisReportRecord,
  AuditLogRecord,
  GitHubInstallationRecord,
  InstallationSyncInput,
  OrganizationRecord,
  PullRequestRecord,
  PullRequestSyncResult,
  PullRequestSyncInput,
  RepositoryRecord,
  ShipGuardStore,
  WebhookEventRecord,
  AnalysisJobRecord,
  GithubCheckRunRecord,
  ManualAnalysisJobInput,
  ReportAccessContext,
  ReportFeedbackDto,
  ReportFeedbackSummaryDto
} from "../persistence/shipguard-store.port";
import { RepositorySettingsDto } from "@shipguard/shared";
import { joinStableId } from "../ids";
import { randomUUID } from "node:crypto";

const TERMINAL_JOB_STATUSES = new Set([
  "succeeded",
  "failed",
  "cancelled"
]);

export class InMemoryShipGuardStore implements ShipGuardStore {
  readonly organizations: OrganizationRecord[] = [];
  readonly installations: GitHubInstallationRecord[] = [];
  readonly repositories: RepositoryRecord[] = [];
  readonly pullRequests: PullRequestRecord[] = [];
  readonly analysisJobs: AnalysisJobRecord[] = [];
  readonly reports: AnalysisReportRecord[] = [];
  readonly githubCheckRuns: GithubCheckRunRecord[] = [];
  readonly webhookEvents: WebhookEventRecord[] = [];
  readonly auditLogs: AuditLogRecord[] = [];

  async createWebhookEventIfNew(
    event: WebhookEventRecord
  ): Promise<{ created: boolean; event: WebhookEventRecord }> {
    const existing = this.webhookEvents.find(
      (candidate) => candidate.deliveryId === event.deliveryId
    );
    if (existing) {
      return { created: false, event: existing };
    }
    this.webhookEvents.push(event);
    return { created: true, event };
  }

  async markWebhookProcessed(deliveryId: string): Promise<void> {
    const event = this.webhookEvents.find(
      (candidate) => candidate.deliveryId === deliveryId
    );
    if (event) {
      event.processedAt = new Date();
    }
  }

  async syncInstallation(input: InstallationSyncInput): Promise<void> {
    this.upsert(this.organizations, input.organization);
    this.upsert(this.installations, input.installation);
    for (const repository of input.repositories) {
      this.upsert(this.repositories, repository);
    }
  }

  async disableInstallation(providerInstallationId: number): Promise<void> {
    const installation = this.installations.find(
      (candidate) => candidate.providerInstallationId === providerInstallationId
    );
    if (installation) {
      installation.suspendedAt = new Date();
    }
  }

  async syncPullRequest(input: PullRequestSyncInput): Promise<PullRequestSyncResult> {
    this.upsert(this.organizations, input.organization);
    this.upsert(this.repositories, input.repository);
    this.upsert(this.pullRequests, input.pullRequest);
    return this.upsertAnalysisJob(input.analysisJob);
  }

  async appendAuditLog(record: AuditLogRecord): Promise<void> {
    this.auditLogs.push(record);
  }

  async listOrganizations(): Promise<OrganizationRecord[]> {
    return [...this.organizations].sort((a, b) => a.slug.localeCompare(b.slug));
  }

  async listRepositoriesByOrganization(
    organizationId: string
  ): Promise<RepositoryRecord[]> {
    return this.repositories
      .filter((repository) => repository.organizationId === organizationId)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  async getRepository(repositoryId: string): Promise<RepositoryRecord | null> {
    return this.repositories.find((repository) => repository.id === repositoryId) ?? null;
  }

  async updateRepositorySettings(
    repositoryId: string,
    settings: RepositorySettingsDto
  ): Promise<RepositoryRecord | null> {
    const repository = this.repositories.find(
      (candidate) => candidate.id === repositoryId
    );
    if (!repository) {
      return null;
    }
    repository.settings = settings;
    return repository;
  }

  async listPullRequestsByRepository(
    repositoryId: string
  ): Promise<PullRequestRecord[]> {
    return this.pullRequests
      .filter((pullRequest) => pullRequest.repositoryId === repositoryId)
      .map((pullRequest) => this.withLatestReportFields(pullRequest))
      .sort((a, b) => b.number - a.number);
  }

  async getPullRequest(pullRequestId: string): Promise<PullRequestRecord | null> {
    const pullRequest =
      this.pullRequests.find((candidate) => candidate.id === pullRequestId) ??
      null;
    return pullRequest ? this.withLatestReportFields(pullRequest) : null;
  }

  async getAnalysisJob(analysisJobId: string): Promise<AnalysisJobRecord | null> {
    return (
      this.analysisJobs.find((analysisJob) => analysisJob.id === analysisJobId) ??
      null
    );
  }

  async getAnalysisReportByAnalysisJob(
    analysisJobId: string
  ): Promise<AnalysisReportRecord | null> {
    return (
      this.reports.find((report) => report.analysisJobId === analysisJobId) ?? null
    );
  }

  async getAnalysisReport(reportId: string): Promise<AnalysisReportRecord | null> {
    return this.reports.find((report) => report.id === reportId) ?? null;
  }

  async getLatestAnalysisReportByPullRequest(
    pullRequestId: string
  ): Promise<AnalysisReportRecord | null> {
    const pullRequest =
      this.pullRequests.find((candidate) => candidate.id === pullRequestId) ??
      null;
    if (!pullRequest) {
      return null;
    }

    const byLatestId = pullRequest.latestReportId
      ? this.reports.find((report) => report.id === pullRequest.latestReportId)
      : null;
    if (byLatestId) {
      return byLatestId;
    }

    return (
      this.reports
        .filter((report) => report.pullRequestId === pullRequestId)
        .sort((a, b) => b.generatedAt.getTime() - a.generatedAt.getTime())[0] ??
      null
    );
  }

  async getGithubCheckRunByReport(
    reportId: string
  ): Promise<GithubCheckRunRecord | null> {
    return (
      this.githubCheckRuns.find(
        (checkRun) => checkRun.analysisReportId === reportId
      ) ?? null
    );
  }

  async getReportAccessContext(
    reportId: string
  ): Promise<ReportAccessContext | null> {
    const report = await this.getAnalysisReport(reportId);
    if (!report) {
      return null;
    }
    const repository =
      this.repositories.find((candidate) => candidate.id === report.repositoryId) ??
      null;
    if (!repository?.githubInstallationId) {
      return null;
    }
    const installation =
      this.installations.find(
        (candidate) => candidate.id === repository.githubInstallationId
      ) ?? null;
    if (!installation) {
      return null;
    }

    return {
      report,
      repository,
      installation
    };
  }

  async createManualAnalysisJob(
    input: ManualAnalysisJobInput
  ): Promise<PullRequestSyncResult | null> {
    const pullRequest = await this.getPullRequest(input.pullRequestId);
    if (!pullRequest) {
      return null;
    }

    const existingActiveManualJob = this.analysisJobs.find(
      (analysisJob) =>
        analysisJob.pullRequestId === pullRequest.id &&
        analysisJob.headSha === pullRequest.headSha &&
        analysisJob.triggerType === "manual" &&
        !TERMINAL_JOB_STATUSES.has(analysisJob.status)
    );
    if (existingActiveManualJob) {
      return {
        analysisJob: existingActiveManualJob,
        analysisJobCreated: false,
        supersededJobIds: []
      };
    }

    const analysisJob: AnalysisJobRecord = {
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
    };

    return this.upsertAnalysisJob(analysisJob);
  }

  readonly feedback: ReportFeedbackDto[] = [];

  async createReportFeedback(input: {
    reportId: string;
    githubLogin: string;
    rating: string;
    comment?: string | null;
    labels?: string[];
  }): Promise<ReportFeedbackDto | null> {
    const report = this.reports.find((r) => r.id === input.reportId);
    if (!report) return null;

    const fb: ReportFeedbackDto = {
      id: `feedback_${Date.now()}`,
      report_id: input.reportId,
      github_login: input.githubLogin,
      rating: input.rating as ReportFeedbackDto["rating"],
      comment: input.comment ?? null,
      labels: input.labels ?? [],
      created_at: new Date().toISOString()
    };
    this.feedback.push(fb);
    return fb;
  }

  async getReportFeedbackSummary(reportId: string): Promise<ReportFeedbackSummaryDto> {
    const feedbacks = this.feedback.filter((f) => f.report_id === reportId);
    const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
    for (const fb of feedbacks) {
      if (fb.rating === "accurate") ratings.accurate++;
      else if (fb.rating === "partially_useful") ratings.partially_useful++;
      else if (fb.rating === "incorrect") ratings.incorrect++;
    }
    return { total: feedbacks.length, ratings };
  }

  async getAlphaMetrics(since: Date) {
    const jobs = this.analysisJobs.filter(
      (job) => !job.createdAt || job.createdAt >= since
    );
    const succeeded = jobs.filter((job) => job.status === "succeeded").length;
    const failed = jobs.filter((job) => job.status === "failed").length;
    const running = jobs.filter((job) => job.status === "running").length;
    const queued = jobs.filter((job) => job.status === "queued").length;
    const publishFailed = this.githubCheckRuns.filter(
      (checkRun) => checkRun.status === "publish_failed"
    ).length;
    const feedback = await this.getReportFeedbackSummary("");
    feedback.total = this.feedback.length;
    feedback.ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
    for (const fb of this.feedback) {
      feedback.ratings[fb.rating] += 1;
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
        publishFailed
      },
      feedback
    };
  }

  private upsert<T extends { id: string }>(collection: T[], record: T): void {
    const index = collection.findIndex((candidate) => candidate.id === record.id);
    if (index === -1) {
      collection.push(record);
      return;
    }
    collection[index] = { ...collection[index], ...record };
  }

  private upsertAnalysisJob(analysisJob: AnalysisJobRecord): PullRequestSyncResult {
    const existingIndex = this.analysisJobs.findIndex(
      (candidate) => candidate.id === analysisJob.id
    );
    const existing = existingIndex === -1 ? null : this.analysisJobs[existingIndex];
    const supersededJobIds: string[] = [];

    for (const candidate of this.analysisJobs) {
      if (
        candidate.pullRequestId === analysisJob.pullRequestId &&
        candidate.id !== analysisJob.id &&
        candidate.headSha !== analysisJob.headSha &&
        !TERMINAL_JOB_STATUSES.has(candidate.status)
      ) {
        candidate.status = "cancelled";
        candidate.supersededByJobId = analysisJob.id;
        candidate.finishedAt = new Date();
        supersededJobIds.push(candidate.id);
      }
    }

    if (existing) {
      this.analysisJobs[existingIndex] = {
        ...existing,
        triggerType: analysisJob.triggerType,
        triggerRef: analysisJob.triggerRef,
        mode: analysisJob.mode,
        priority: analysisJob.priority,
        headSha: analysisJob.headSha
      };
      return {
        analysisJob: this.analysisJobs[existingIndex],
        analysisJobCreated: false,
        supersededJobIds
      };
    }

    this.analysisJobs.push(analysisJob);
    return {
      analysisJob,
      analysisJobCreated: true,
      supersededJobIds
    };
  }

  private withLatestReportFields(
    pullRequest: PullRequestRecord
  ): PullRequestRecord {
    const latestReport = pullRequest.latestReportId
      ? this.reports.find((report) => report.id === pullRequest.latestReportId)
      : null;
    return {
      ...pullRequest,
      latestRiskLevel: latestReport?.riskLevel ?? null
    };
  }
}
