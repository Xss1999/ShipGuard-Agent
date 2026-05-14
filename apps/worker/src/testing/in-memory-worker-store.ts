import { AnalysisJobQueuePayload } from "@shipguard/shared";
import {
  AnalysisReportRecord,
  AnalysisJobExecutionBundle,
  ChangeGraphRecord,
  GithubCheckRunRecord,
  PullRequestContextRecord,
  WorkerAnalysisJobRecord,
  WorkerInstallationRecord,
  WorkerPullRequestRecord,
  WorkerRepositoryRecord,
  WorkerStore,
  CustomRuleForAnalysis,
  TeamMemoryForAnalysis,
  EngineeringPlanRecord,
  RecentPrRecord,
  RepositoryRiskPathRecord
} from "../persistence/worker-store.port";

interface QueuedJobOptions {
  retryCount?: number;
}

export class InMemoryWorkerStore implements WorkerStore {
  readonly analysisJobs: WorkerAnalysisJobRecord[] = [];
  readonly repositories: WorkerRepositoryRecord[] = [];
  readonly pullRequests: WorkerPullRequestRecord[] = [];
  readonly installations: WorkerInstallationRecord[] = [];
  readonly contexts: PullRequestContextRecord[] = [];
  readonly changeGraphs: ChangeGraphRecord[] = [];
  readonly reports: AnalysisReportRecord[] = [];
  readonly githubCheckRuns: GithubCheckRunRecord[] = [];

  static withQueuedJob(options: QueuedJobOptions = {}): InMemoryWorkerStore {
    const store = new InMemoryWorkerStore();
    store.installations.push({
      id: "inst_42",
      providerInstallationId: 42
    });
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      githubInstallationId: "inst_42",
      providerRepoId: 1001,
      owner: "acme",
      name: "billing-service",
      fullName: "acme/billing-service",
      defaultBranch: "main"
    });
    store.pullRequests.push({
      id: "pr_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      number: 7,
      title: "Add monthly billing cycle",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/billing-cycle",
      baseSha: "base123",
      headSha: "head456"
    });
    store.analysisJobs.push({
      id: "job_7_head456",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      status: "queued",
      headSha: "head456",
      maxDuration: 900,
      retryCount: options.retryCount ?? 0
    });
    return store;
  }

  queuePayload(): AnalysisJobQueuePayload {
    const analysisJob = this.analysisJobs[0];
    if (!analysisJob) {
      throw new Error("No analysis job in test store");
    }
    return {
      analysis_job_id: analysisJob.id,
      organization_id: analysisJob.organizationId,
      repository_id: analysisJob.repositoryId,
      pull_request_id: analysisJob.pullRequestId,
      head_sha: analysisJob.headSha
    };
  }

  async resetRunningJobsToQueued(): Promise<number> {
    let count = 0;
    for (const job of this.analysisJobs) {
      if (job.status === "running") {
        (job as any).status = "queued";
        (job as any).startedAt = null;
        (job as any).errorCode = null;
        (job as any).errorMessage = null;
        count++;
      }
    }
    return count;
  }

  async getAnalysisJobExecutionBundle(
    analysisJobId: string
  ): Promise<AnalysisJobExecutionBundle | null> {
    const analysisJob = this.analysisJobs.find((job) => job.id === analysisJobId);
    if (!analysisJob) {
      return null;
    }
    const repository = this.repositories.find(
      (candidate) => candidate.id === analysisJob.repositoryId
    );
    const pullRequest = this.pullRequests.find(
      (candidate) => candidate.id === analysisJob.pullRequestId
    );
    if (!repository || !pullRequest) {
      return null;
    }
    const installation =
      this.installations.find(
        (candidate) => candidate.id === repository.githubInstallationId
      ) ?? null;

    return {
      analysisJob: { ...analysisJob },
      repository,
      pullRequest,
      installation
    };
  }

  async markAnalysisJobRunning(analysisJobId: string): Promise<void> {
    const analysisJob = this.mustGetJob(analysisJobId);
    analysisJob.status = "running";
    analysisJob.startedAt = new Date();
  }

  async markAnalysisJobRetrying(
    analysisJobId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void> {
    const analysisJob = this.mustGetJob(analysisJobId);
    analysisJob.status = "retrying";
    analysisJob.retryCount += 1;
    analysisJob.errorCode = errorCode;
    analysisJob.errorMessage = errorMessage;
  }

  async markAnalysisJobFailed(
    analysisJobId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void> {
    const analysisJob = this.mustGetJob(analysisJobId);
    analysisJob.status = "failed";
    analysisJob.errorCode = errorCode;
    analysisJob.errorMessage = errorMessage;
    analysisJob.finishedAt = new Date();
  }

  async markAnalysisJobSucceeded(
    analysisJobId: string,
    contextVersion: string,
    promptVersions: Record<string, unknown>,
    modelInfo: Record<string, unknown>
  ): Promise<void> {
    const analysisJob = this.mustGetJob(analysisJobId);
    analysisJob.status = "succeeded";
    analysisJob.contextVersion = contextVersion;
    analysisJob.promptVersions = promptVersions;
    analysisJob.modelInfo = modelInfo;
    analysisJob.finishedAt = new Date();
  }

  async savePullRequestContext(context: PullRequestContextRecord): Promise<void> {
    const index = this.contexts.findIndex(
      (candidate) => candidate.analysisJobId === context.analysisJobId
    );
    if (index === -1) {
      this.contexts.push(context);
      return;
    }
    this.contexts[index] = context;
  }

  async saveChangeGraph(graph: ChangeGraphRecord): Promise<void> {
    const index = this.changeGraphs.findIndex(
      (candidate) => candidate.analysisJobId === graph.analysisJobId
    );
    if (index === -1) {
      this.changeGraphs.push(graph);
      return;
    }
    this.changeGraphs[index] = graph;
  }

  async saveAnalysisReport(report: AnalysisReportRecord): Promise<void> {
    const index = this.reports.findIndex(
      (candidate) => candidate.analysisJobId === report.analysisJobId
    );
    if (index === -1) {
      this.reports.push(report);
    } else {
      this.reports[index] = report;
    }

    const pullRequest = this.pullRequests.find(
      (candidate) => candidate.id === report.pullRequestId
    );
    const analysisJob = this.analysisJobs.find(
      (candidate) => candidate.id === report.analysisJobId
    );
    if (
      pullRequest &&
      analysisJob &&
      analysisJob.status !== "cancelled" &&
      pullRequest.headSha === report.headSha
    ) {
      pullRequest.latestReportId = report.id;
    }
  }

  async getAnalysisReport(reportId: string): Promise<AnalysisReportRecord | null> {
    return this.reports.find((r) => r.id === reportId) ?? null;
  }

  async getGithubCheckRunByReport(
    analysisReportId: string
  ): Promise<GithubCheckRunRecord | null> {
    return (
      this.githubCheckRuns.find(
        (candidate) => candidate.analysisReportId === analysisReportId
      ) ?? null
    );
  }

  async saveGithubCheckRun(record: GithubCheckRunRecord): Promise<void> {
    const index = this.githubCheckRuns.findIndex(
      (candidate) => candidate.analysisReportId === record.analysisReportId
    );
    if (index === -1) {
      this.githubCheckRuns.push(record);
      return;
    }
    this.githubCheckRuns[index] = record;
  }

  readonly customRules: CustomRuleForAnalysis[] = [];
  readonly engineeringPlans: EngineeringPlanRecord[] = [];
  readonly recentPRs: RecentPrRecord[] = [];
  readonly repositoryRiskPaths: RepositoryRiskPathRecord[] = [];

  async listEnabledRulesByOrganization(organizationId: string): Promise<CustomRuleForAnalysis[]> {
    return this.customRules.filter((r) => (r.scope as any)?.organizationId === organizationId || r.id.includes(organizationId));
  }

  async listActiveTeamMemories(): Promise<TeamMemoryForAnalysis[]> {
    return [];
  }

  async getEngineeringPlan(planId: string): Promise<EngineeringPlanRecord | null> {
    return this.engineeringPlans.find((p) => p.id === planId) ?? null;
  }

  async updateEngineeringPlan(planId: string, data: Partial<Pick<EngineeringPlanRecord, "status" | "requirementSummary" | "clarifyingQuestions" | "affectedModules" | "riskPaths" | "relevantHistory" | "recommendedSteps" | "testPlan" | "ownerSuggestions" | "agentSuitability" | "uncertaintyNotes" | "sourceRefs" | "planVersion" | "error">>): Promise<void> {
    const plan = this.engineeringPlans.find((p) => p.id === planId);
    if (!plan) throw new Error(`Plan not found: ${planId}`);
    Object.assign(plan, data);
  }

  async getRepositoryWithLanguages(repositoryId: string): Promise<{ fullName: string; primaryLanguage: string | null } | null> {
    const repo = this.repositories.find((r) => r.id === repositoryId);
    if (!repo) return null;
    return { fullName: repo.fullName, primaryLanguage: null };
  }

  async listRecentPRs(_repositoryId: string, _limit: number): Promise<RecentPrRecord[]> {
    return this.recentPRs;
  }

  async listRepositoryRiskPaths(_repositoryId: string): Promise<RepositoryRiskPathRecord[]> {
    return this.repositoryRiskPaths;
  }

  private mustGetJob(analysisJobId: string): WorkerAnalysisJobRecord {
    const analysisJob = this.analysisJobs.find((job) => job.id === analysisJobId);
    if (!analysisJob) {
      throw new Error(`Analysis job not found: ${analysisJobId}`);
    }
    return analysisJob;
  }
}
