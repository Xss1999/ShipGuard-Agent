import {
  AgentPatchRecord,
  AgentTaskRecord,
  AnalysisReportRecord,
  AuditLogRecord,
  CreateAgentTaskPersistenceInput,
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
  SandboxRunRecord,
  ManualAnalysisJobInput,
  PilotFeedbackSummaryDto,
  PilotPrItemDto,
  PilotSummaryDto,
  ReportAccessContext,
  ReportFeedbackDto,
  ReportFeedbackLabel,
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

const ACTIVE_AGENT_TASK_STATUSES = new Set([
  "queued",
  "running",
  "completed"
]);

export class InMemoryShipGuardStore implements ShipGuardStore {
  readonly organizations: OrganizationRecord[] = [];
  readonly installations: GitHubInstallationRecord[] = [];
  readonly repositories: RepositoryRecord[] = [];
  readonly pullRequests: PullRequestRecord[] = [];
  readonly analysisJobs: AnalysisJobRecord[] = [];
  readonly reports: AnalysisReportRecord[] = [];
  readonly githubCheckRuns: GithubCheckRunRecord[] = [];
  readonly agentTasks: AgentTaskRecord[] = [];
  readonly agentPatches: AgentPatchRecord[] = [];
  readonly sandboxRuns: SandboxRunRecord[] = [];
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
    labels?: ReportFeedbackLabel[];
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
      windowHours: hoursSince(since),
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

  async getPilotPullRequests(since: Date): Promise<PilotPrItemDto[]> {
    const prs = this.pullRequests.filter(
      (pullRequest) => !pullRequest.updatedAt || pullRequest.updatedAt >= since
    );

    return prs
      .map((pullRequest): PilotPrItemDto | null => {
        const repository = this.repositories.find(
          (candidate) => candidate.id === pullRequest.repositoryId
        );
        if (!repository) {
          return null;
        }

        const latestJob = this.analysisJobs
          .filter((job) => job.pullRequestId === pullRequest.id)
          .sort((a, b) => recordTime(b) - recordTime(a))[0];
        const latestReport = this.latestReportForPullRequest(pullRequest);
        const checkRun = latestReport
          ? this.githubCheckRuns.find(
              (candidate) => candidate.analysisReportId === latestReport.id
            ) ?? null
          : null;
        const feedbackSummary = latestReport
          ? this.feedbackSummaryForReport(latestReport.id)
          : {
              total: 0,
              ratings: { accurate: 0, partially_useful: 0, incorrect: 0 },
              labels: emptyFeedbackLabelCounts()
            };

        return {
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
            updated_at: pullRequest.updatedAt?.toISOString() ?? null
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
                check_run_id: checkRun.checkRunId,
                status: checkRun.status,
                conclusion: checkRun.conclusion,
                details_url: checkRun.detailsUrl ?? null,
                publish_error: checkRun.publishError
              }
            : null,
          feedback: {
            total: feedbackSummary.total,
            ratings: feedbackSummary.ratings,
            has_feedback: feedbackSummary.total > 0,
            labels: feedbackSummary.labels
          }
        };
      })
      .filter((item): item is PilotPrItemDto => item !== null)
      .sort(
        (a, b) =>
          new Date(b.pull_request.updated_at ?? 0).getTime() -
          new Date(a.pull_request.updated_at ?? 0).getTime()
      );
  }

  async getPilotFeedbackSummary(
    since: Date
  ): Promise<PilotFeedbackSummaryDto> {
    return this.buildPilotFeedbackSummary(since);
  }

  async getPilotSummary(since: Date): Promise<PilotSummaryDto> {
    const [prs, alphaMetrics, feedback] = await Promise.all([
      this.getPilotPullRequests(since),
      this.getAlphaMetrics(since),
      this.getPilotFeedbackSummary(since)
    ]);

    return {
      window_hours: hoursSince(since),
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
    const report = this.reports.find((candidate) => candidate.id === input.reportId);
    if (!report) {
      return null;
    }

    const existing = this.agentTasks.find(
      (task) =>
        task.analysisReportId === input.reportId &&
        task.taskType === input.taskType &&
        task.headSha === report.headSha &&
        ACTIVE_AGENT_TASK_STATUSES.has(task.status) &&
        jsonStable(task.source) === jsonStable(input.source)
    );
    if (existing) {
      return {
        task: this.attachAgentTaskDetails(existing),
        created: false
      };
    }

    const task: AgentTaskRecord = {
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
      provider: "opencode_cli",
      status: "queued",
      taskType: input.taskType,
      source: input.source,
      instructions: input.instructions,
      headSha: report.headSha,
      createdAt: new Date(),
      updatedAt: new Date(),
      patch: null,
      sandboxRun: null
    };
    this.agentTasks.push(task);
    return {
      task,
      created: true
    };
  }

  async getAgentTask(taskId: string): Promise<AgentTaskRecord | null> {
    const task = this.agentTasks.find((candidate) => candidate.id === taskId);
    return task ? this.attachAgentTaskDetails(task) : null;
  }

  async listAgentTasksByReport(reportId: string): Promise<AgentTaskRecord[]> {
    return this.agentTasks
      .filter((task) => task.analysisReportId === reportId)
      .map((task) => this.attachAgentTaskDetails(task))
      .sort((a, b) => recordTime(b) - recordTime(a));
  }

  async cancelAgentTask(taskId: string): Promise<AgentTaskRecord | null> {
    return this.transitionAgentTask(taskId, "cancelled", {
      cancelledAt: new Date()
    });
  }

  async approveAgentTask(taskId: string): Promise<AgentTaskRecord | null> {
    return this.transitionAgentTask(taskId, "approved", {
      approvedAt: new Date()
    });
  }

  async rejectAgentTask(taskId: string): Promise<AgentTaskRecord | null> {
    return this.transitionAgentTask(taskId, "rejected", {
      rejectedAt: new Date()
    });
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

  private latestReportForPullRequest(
    pullRequest: PullRequestRecord
  ): AnalysisReportRecord | null {
    if (pullRequest.latestReportId) {
      const report =
        this.reports.find((candidate) => candidate.id === pullRequest.latestReportId) ??
        null;
      if (report) {
        return report;
      }
    }

    return (
      this.reports
        .filter((report) => report.pullRequestId === pullRequest.id)
        .sort((a, b) => b.generatedAt.getTime() - a.generatedAt.getTime())[0] ??
      null
    );
  }

  private feedbackSummaryForReport(reportId: string) {
    const labels = emptyFeedbackLabelCounts();
    const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
    const feedbacks = this.feedback.filter((entry) => entry.report_id === reportId);
    for (const entry of feedbacks) {
      ratings[entry.rating] += 1;
      for (const label of entry.labels) {
        labels[label] += 1;
      }
    }
    return {
      total: feedbacks.length,
      ratings,
      labels
    };
  }

  private buildPilotFeedbackSummary(since: Date): PilotFeedbackSummaryDto {
    const reports = this.reports.filter((report) => report.generatedAt >= since);
    const reportIds = new Set(reports.map((report) => report.id));
    const feedbacks = this.feedback.filter(
      (entry) =>
        reportIds.has(entry.report_id) && new Date(entry.created_at).getTime() >= since.getTime()
    );
    const reportsWithFeedback = new Set(feedbacks.map((entry) => entry.report_id));
    const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
    const labels = emptyFeedbackLabelCounts();
    let scoreTotal = 0;

    for (const entry of feedbacks) {
      ratings[entry.rating] += 1;
      scoreTotal += feedbackScore(entry.rating);
      for (const label of entry.labels) {
        labels[label] += 1;
      }
    }

    const highRiskReports = reports.filter(
      (report) => report.riskLevel === "high" || report.riskLevel === "critical"
    );
    const acceptedHighRiskReports = highRiskReports.filter((report) =>
      feedbacks.some(
        (entry) =>
          entry.report_id === report.id &&
          (entry.rating === "accurate" || entry.rating === "partially_useful")
      )
    );
    const suggestionReports = reports.filter((report) => report.missingTests.length > 0);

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

  private transitionAgentTask(
    taskId: string,
    status: AgentTaskRecord["status"],
    dates: Partial<AgentTaskRecord>
  ): AgentTaskRecord | null {
    const task = this.agentTasks.find((candidate) => candidate.id === taskId);
    if (!task) {
      return null;
    }
    task.status = status;
    task.updatedAt = new Date();
    Object.assign(task, dates);
    return this.attachAgentTaskDetails(task);
  }

  private attachAgentTaskDetails(task: AgentTaskRecord): AgentTaskRecord {
    return {
      ...task,
      patch:
        this.agentPatches.find(
          (patch) => patch.agentTaskId === task.id
        ) ?? task.patch ?? null,
      sandboxRun:
        this.sandboxRuns.find(
          (sandboxRun) => sandboxRun.agentTaskId === task.id
        ) ?? task.sandboxRun ?? null
    };
  }
}

function emptyFeedbackLabelCounts(): Record<ReportFeedbackLabel, number> {
  return {
    false_positive: 0,
    missed_risk: 0,
    useful_missing_test: 0,
    adopted_suggestion: 0
  };
}

function feedbackScore(rating: ReportFeedbackDto["rating"]): number {
  if (rating === "accurate") return 5;
  if (rating === "partially_useful") return 3;
  return 1;
}

function recordTime(record: { updatedAt?: Date | null; createdAt?: Date | null }): number {
  return (record.updatedAt ?? record.createdAt ?? new Date(0)).getTime();
}

function hoursSince(since: Date): number {
  return Math.max(1, Math.round((Date.now() - since.getTime()) / (60 * 60 * 1000)));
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
