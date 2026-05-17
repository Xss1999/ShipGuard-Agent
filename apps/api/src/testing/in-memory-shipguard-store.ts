import {
  AgentPatchRecord,
  AgentTaskRecord,
  AnalysisReportRecord,
  AuditLogRecord,
  CreateAgentTaskPersistenceInput,
  CreateMemberInput,
  GitHubInstallationRecord,
  InstallationSyncInput,
  OrganizationMemberRecord,
  OrganizationRecord,
  PullRequestRecord,
  PullRequestSyncResult,
  PullRequestSyncInput,
  RepositoryRecord,
  ShipGuardStore,
  CreateRuleInput,
  UpdateRuleInput,
  RuleRecord,
  RuleVersionRecord,
  UpdateMemberRoleInput,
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
  ReportFeedbackSummaryDto,
  UserRecord,
  UserUpsertInput,
  TeamMemoryRecord,
  TeamMemoryVersionRecord,
  CreateTeamMemoryInput,
  UpdateTeamMemoryInput,
  FindingFeedbackRecord,
  EngineeringPlanRecord,
  UpsertEngineeringPlanInput,
  ReleaseRecord,
  ReleaseReportRecord,
  RolloutPlanRecord,
  WorkflowStepExecutionRecord,
  CreateReleaseInput,
  CreateReleaseReportInput,
  CreateRolloutPlanInput,
  DebtRadarSnapshotRecord,
  DeliveryEdgeRecord,
  DeliveryNodeRecord,
  DeliveryWorkflowRecord,
  DependencyScanRunRecord,
  RefactorPlanRecord,
  BugFixRunRecord,
  AutoMergeConfigRecord,
  AutoMergeLogRecord,
  SSOConfigRecord,
  CustomRoleRecord,
  RoleAssignmentRecord,
  LLMProviderConfigRecord,
  DataResidencyConfigRecord,
  ComplianceReportRecord
} from "../persistence/shipguard-store.port";
import { RepositorySettingsDto, FindingFeedbackSummaryDto, RiskSummaryDto, FindingBreakdownDto, ValueReportDto, RISK_LEVELS, MERGE_RECOMMENDATIONS, PlanSource, PlanStatus } from "@shipguard/shared";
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
  readonly users: UserRecord[] = [];
  readonly organizationMembers: OrganizationMemberRecord[] = [];
  readonly rules: RuleRecord[] = [];
  readonly ruleVersions: RuleVersionRecord[] = [];
  readonly teamMemories: TeamMemoryRecord[] = [];
  readonly teamMemoryVersions: TeamMemoryVersionRecord[] = [];
  readonly findingFeedbacks: FindingFeedbackRecord[] = [];
  readonly releases: ReleaseRecord[] = [];
  readonly releaseReports: ReleaseReportRecord[] = [];
  readonly rolloutPlans: RolloutPlanRecord[] = [];
  readonly debtRadarSnapshots: DebtRadarSnapshotRecord[] = [];
  readonly refactorPlans: RefactorPlanRecord[] = [];
  readonly dependencyScanRuns: DependencyScanRunRecord[] = [];
  readonly bugFixRuns: BugFixRunRecord[] = [];
  readonly autoMergeConfigs: AutoMergeConfigRecord[] = [];
  readonly autoMergeLogs: AutoMergeLogRecord[] = [];
  readonly deliveryNodes: DeliveryNodeRecord[] = [];
  readonly deliveryEdges: DeliveryEdgeRecord[] = [];
  readonly deliveryWorkflows: DeliveryWorkflowRecord[] = [];
  readonly workflowStepExecutions: WorkflowStepExecutionRecord[] = [];

  // Enterprise (T27)
  private ssoConfigs: SSOConfigRecord[] = [];
  private customRoles: CustomRoleRecord[] = [];
  private roleAssignments: RoleAssignmentRecord[] = [];
  private llmProviderConfigs: LLMProviderConfigRecord[] = [];
  private dataResidencyConfigs: DataResidencyConfigRecord[] = [];
  private complianceReports: ComplianceReportRecord[] = [];

  async upsertUser(input: UserUpsertInput): Promise<UserRecord> {
    const existing = this.users.find(
      (user) => user.provider === input.provider && user.providerUserId === input.providerUserId
    );
    if (existing) {
      existing.email = input.email;
      existing.name = input.name ?? null;
      existing.avatarUrl = input.avatarUrl ?? null;
      return existing;
    }
    const user: UserRecord = {
      id: `user_${input.provider}_${input.providerUserId}`,
      email: input.email,
      name: input.name ?? null,
      avatarUrl: input.avatarUrl ?? null,
      provider: input.provider,
      providerUserId: input.providerUserId
    };
    this.users.push(user);
    return user;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async listOrganizationMembers(organizationId: string): Promise<OrganizationMemberRecord[]> {
    return this.organizationMembers.filter((m) => m.organizationId === organizationId);
  }

  async addOrganizationMember(input: CreateMemberInput): Promise<OrganizationMemberRecord> {
    const existing = this.organizationMembers.find(
      (m) => m.organizationId === input.organizationId && m.userId === input.userId
    );
    if (existing) {
      existing.role = input.role;
      existing.updatedAt = new Date();
      return existing;
    }
    const user = this.users.find((u) => u.id === input.userId);
    const member: OrganizationMemberRecord = {
      id: `member_${input.organizationId}_${input.userId}`,
      organizationId: input.organizationId,
      userId: input.userId,
      role: input.role,
      userEmail: user?.email ?? null,
      userName: user?.name ?? null,
      userAvatarUrl: user?.avatarUrl ?? null,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    this.organizationMembers.push(member);
    return member;
  }

  async updateOrganizationMemberRole(input: UpdateMemberRoleInput): Promise<OrganizationMemberRecord> {
    const member = this.organizationMembers.find((m) => m.id === input.memberId);
    if (!member) {
      throw new Error("Member not found");
    }
    member.role = input.role;
    member.updatedAt = new Date();
    return member;
  }

  async removeOrganizationMember(memberId: string): Promise<void> {
    const index = this.organizationMembers.findIndex((m) => m.id === memberId);
    if (index >= 0) {
      this.organizationMembers.splice(index, 1);
    }
  }

  async getOrganizationMember(organizationId: string, userId: string): Promise<OrganizationMemberRecord | null> {
    return this.organizationMembers.find(
      (m) => m.organizationId === organizationId && m.userId === userId
    ) ?? null;
  }

  async listOrganizationsForUser(userId: string): Promise<(OrganizationRecord & { role: string })[]> {
    const memberships = this.organizationMembers.filter((m) => m.userId === userId);
    return memberships.map((m) => {
      const org = this.organizations.find((o) => o.id === m.organizationId);
      return {
        id: org!.id,
        name: org!.name,
        slug: org!.slug,
        plan: org!.plan,
        role: m.role
      };
    });
  }

  async createRule(input: CreateRuleInput): Promise<RuleRecord> {
    const id = `rule_${input.organizationId}_${Date.now()}`;
    const rule: RuleRecord = {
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
      updatedBy: input.createdBy ?? null,
      latestContent: input.content ?? null,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    this.rules.push(rule);
    if (input.content) {
      this.ruleVersions.push({
        id: `rv_${id}_v1`,
        ruleId: id,
        version: 1,
        content: input.content,
        createdAt: new Date()
      });
    }
    return rule;
  }

  async getRule(ruleId: string): Promise<RuleRecord | null> {
    const rule = this.rules.find((r) => r.id === ruleId);
    if (!rule) return null;
    const latest = this.ruleVersions
      .filter((v) => v.ruleId === ruleId)
      .sort((a, b) => b.version - a.version)[0];
    return { ...rule, latestContent: latest?.content ?? rule.latestContent };
  }

  async listRulesByOrganization(organizationId: string, filters?: { source?: string }): Promise<RuleRecord[]> {
    return this.rules.filter((r) => {
      if (r.organizationId !== organizationId) return false;
      if (filters?.source && r.source !== filters.source) return false;
      return true;
    });
  }

  async updateRule(input: UpdateRuleInput): Promise<RuleRecord | null> {
    const rule = this.rules.find((r) => r.id === input.ruleId);
    if (!rule) return null;

    if (input.name !== undefined) rule.name = input.name;
    if (input.description !== undefined) rule.description = input.description;
    if (input.severity !== undefined) rule.severity = input.severity;
    if (input.enabled !== undefined) rule.enabled = input.enabled;
    if (input.scope !== undefined) rule.scope = input.scope;
    rule.updatedBy = input.updatedBy ?? null;
    rule.updatedAt = new Date();

    if (input.content !== undefined) {
      rule.currentVersion += 1;
      rule.latestContent = input.content;
      this.ruleVersions.push({
        id: `rv_${input.ruleId}_v${rule.currentVersion}`,
        ruleId: input.ruleId,
        version: rule.currentVersion,
        content: input.content,
        createdAt: new Date()
      });
    }

    return rule;
  }

  async getLatestRuleVersion(ruleId: string): Promise<RuleVersionRecord | null> {
    const versions = this.ruleVersions.filter((v) => v.ruleId === ruleId);
    if (versions.length === 0) return null;
    return versions.sort((a, b) => b.version - a.version)[0];
  }

  async appendRuleVersion(input: { ruleId: string; version: number; content: string }): Promise<RuleVersionRecord> {
    const rv: RuleVersionRecord = {
      id: `rv_${input.ruleId}_v${input.version}`,
      ruleId: input.ruleId,
      version: input.version,
      content: input.content,
      createdAt: new Date()
    };
    this.ruleVersions.push(rv);
    return rv;
  }

  async findAcceptedFindingsByCategory(organizationId: string, category: string, filePathPattern: string): Promise<Array<{ reportId: string; findingIndex: number; findingTitle: string; filePath: string | null; severity: string }>> {
    return [];
  }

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
    organizationId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: RepositoryRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const all = this.repositories
      .filter((repository) => repository.organizationId === organizationId)
      .sort((a, b) => a.name.localeCompare(b.name));
    return { items: all.slice(0, limit), next_cursor: null, has_more: false };
  }

  async getRepository(repositoryId: string): Promise<RepositoryRecord | null> {
    return this.repositories.find((repository) => repository.id === repositoryId) ?? null;
  }

  async findRepositoryByProviderRepoId(providerRepoId: number): Promise<RepositoryRecord | null> {
    return this.repositories.find((repository) => repository.providerRepoId === providerRepoId) ?? null;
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

  async updateFindingStatus(
    reportId: string,
    findingIndex: number,
    status: import("@shipguard/shared").FindingStatus
  ): Promise<AnalysisReportRecord | null> {
    const report = this.reports.find((candidate) => candidate.id === reportId);
    if (!report) {
      return null;
    }
    const findings = [...((report.findings ?? []) as unknown as Array<Record<string, unknown>>)];
    if (!findings[findingIndex]) {
      return null;
    }
    findings[findingIndex] = { ...findings[findingIndex], status };
    report.findings = findings as unknown as AnalysisReportRecord["findings"];
    return report;
  }

  async listPullRequestsByRepository(
    repositoryId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: PullRequestRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const all = this.pullRequests
      .filter((pullRequest) => pullRequest.repositoryId === repositoryId)
      .map((pullRequest) => this.withLatestReportFields(pullRequest))
      .sort((a, b) => b.number - a.number);
    return { items: all.slice(0, limit), next_cursor: null, has_more: false };
  }

  async getPullRequest(pullRequestId: string): Promise<PullRequestRecord | null> {
    const pullRequest =
      this.pullRequests.find((candidate) => candidate.id === pullRequestId) ??
      null;
    return pullRequest ? this.withLatestReportFields(pullRequest) : null;
  }

  async findPullRequestByNumber(repositoryId: string, number: number): Promise<PullRequestRecord | null> {
    const pullRequest =
      this.pullRequests.find(
        (candidate) => candidate.repositoryId === repositoryId && candidate.number === number
      ) ?? null;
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

  async listAgentTasksByReport(
    reportId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: AgentTaskRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const all = this.agentTasks
      .filter((task) => task.analysisReportId === reportId)
      .map((task) => this.attachAgentTaskDetails(task))
      .sort((a, b) => recordTime(b) - recordTime(a));
    return { items: all.slice(0, limit), next_cursor: null, has_more: false };
  }

  async listAgentTasksByOrg(
    organizationId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: AgentTaskRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    const all = this.agentTasks
      .filter((task) => task.organizationId === organizationId)
      .map((task) => this.attachAgentTaskDetails(task))
      .sort((a, b) => recordTime(b) - recordTime(a));
    return { items: all.slice(0, limit), next_cursor: null, has_more: false };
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
        : labels.adopted_suggestion / suggestionReports.length,
    reports_opened: 0,
    open_rate: 0
  };
  }

  async listAnalysisReports(
    organizationId: string,
    options: {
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
  ): Promise<{ items: any[]; next_cursor: string | null; has_more: boolean }> {
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
    const riskOrder: Record<string, number> = {
      critical: 0,
      high: 1,
      medium: 2,
      low: 3
    };

    let items = this.reports.filter((report) => report.organizationId === organizationId);
    if (options.riskLevel) {
      items = items.filter((report) => report.riskLevel === options.riskLevel);
    }
    if (options.repositoryId) {
      items = items.filter((report) => report.repositoryId === options.repositoryId);
    }
    if (options.recommendation) {
      items = items.filter((report) => report.recommendation === options.recommendation);
    }
    if (options.findingSeverity) {
      items = items.filter((report) =>
        (report.findings ?? []).some((finding: any) => finding?.severity === options.findingSeverity)
      );
    }
    if (options.from) {
      items = items.filter((report) => report.generatedAt >= options.from!);
    }
    if (options.to) {
      items = items.filter((report) => report.generatedAt <= options.to!);
    }
    if (options.search?.trim()) {
      const needle = options.search.trim().toLowerCase();
      items = items.filter((report) => {
        const pr = this.pullRequests.find((candidate) => candidate.id === report.pullRequestId);
        return (
          report.summary.toLowerCase().includes(needle) ||
          pr?.title.toLowerCase().includes(needle)
        );
      });
    }
    if (options.cursor) {
      const cursorDate = new Date(options.cursor);
      if (Number.isFinite(cursorDate.getTime())) {
        items = items.filter((report) => report.generatedAt < cursorDate);
      }
    }

    items.sort((a, b) => {
      if (options.sort === "risk") {
        return (riskOrder[a.riskLevel] ?? 99) - (riskOrder[b.riskLevel] ?? 99);
      }
      return b.generatedAt.getTime() - a.generatedAt.getTime();
    });

    const has_more = items.length > limit;
    const sliced = has_more ? items.slice(0, limit) : items;
    const enriched = sliced.map((report) => {
      const pr = this.pullRequests.find((candidate) => candidate.id === report.pullRequestId);
      const repo = this.repositories.find((candidate) => candidate.id === report.repositoryId);
      return {
        ...report,
        pullRequestNumber: pr?.number ?? null,
        pullRequestTitle: pr?.title ?? null,
        pullRequestAuthor: pr?.authorLogin ?? null,
        pullRequestState: pr?.state ?? null,
        repositoryFullName: repo?.fullName ?? null,
        findingCount: (report.findings ?? []).length,
        hasFeedback: this.feedback.some((entry) => entry.report_id === report.id)
      };
    });

    const lastItem = sliced[sliced.length - 1];
    return {
      items: enriched,
      next_cursor: has_more && lastItem ? lastItem.generatedAt.toISOString() : null,
      has_more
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

  async createTeamMemory(input: CreateTeamMemoryInput): Promise<TeamMemoryRecord> {
    const id = `tmem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date();
    const record: TeamMemoryRecord = {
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
      updatedBy: null,
      latestContent: input.content,
      createdAt: now,
      updatedAt: now
    };
    this.teamMemories.push(record);
    this.teamMemoryVersions.push({
      id: `tmemv_${Date.now()}`,
      memoryId: id,
      version: 1,
      content: input.content,
      createdAt: now
    });
    return record;
  }

  async getTeamMemory(memoryId: string): Promise<TeamMemoryRecord | null> {
    return this.teamMemories.find((m) => m.id === memoryId) ?? null;
  }

  async listTeamMemoriesByOrganization(organizationId: string, filters?: { memoryType?: string; status?: string }): Promise<TeamMemoryRecord[]> {
    return this.teamMemories.filter((m) => {
      if (m.organizationId !== organizationId) return false;
      if (filters?.memoryType && m.memoryType !== filters.memoryType) return false;
      if (filters?.status && m.status !== filters.status) return false;
      return true;
    });
  }

  async updateTeamMemory(input: UpdateTeamMemoryInput): Promise<TeamMemoryRecord | null> {
    const idx = this.teamMemories.findIndex((m) => m.id === input.memoryId);
    if (idx === -1) return null;
    const existing = this.teamMemories[idx];
    const updated = { ...existing, updatedAt: new Date() };
    if (input.status !== undefined) updated.status = input.status;
    if (input.confidence !== undefined) updated.confidence = input.confidence;
    if (input.updatedBy !== undefined) updated.updatedBy = input.updatedBy;
    if (input.content !== undefined && input.content !== existing.content) {
      updated.content = input.content;
      updated.currentVersion = existing.currentVersion + 1;
      updated.latestContent = input.content;
      this.teamMemoryVersions.push({
        id: `tmemv_${Date.now()}`,
        memoryId: input.memoryId,
        version: updated.currentVersion,
        content: input.content,
        createdAt: new Date()
      });
    }
    this.teamMemories[idx] = updated;
    return updated;
  }

  async appendTeamMemoryVersion(input: { memoryId: string; version: number; content: string }): Promise<TeamMemoryVersionRecord> {
    const record: TeamMemoryVersionRecord = {
      id: `tmemv_${Date.now()}`,
      memoryId: input.memoryId,
      version: input.version,
      content: input.content,
      createdAt: new Date()
    };
    this.teamMemoryVersions.push(record);
    return record;
  }

  async getLatestTeamMemoryVersion(memoryId: string): Promise<TeamMemoryVersionRecord | null> {
    const versions = this.teamMemoryVersions.filter((v) => v.memoryId === memoryId);
    return versions.sort((a, b) => b.version - a.version)[0] ?? null;
  }

  async createFindingFeedback(input: { reportId: string; findingIndex: number; findingTitle: string; feedback: string; githubLogin: string; comment?: string | null }): Promise<FindingFeedbackRecord> {
    const id = `ffb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const report = this.reports.find((r) => r.id === input.reportId);
    const record: FindingFeedbackRecord = {
      id,
      organizationId: report?.organizationId ?? "org_1",
      reportId: input.reportId,
      findingIndex: input.findingIndex,
      findingTitle: input.findingTitle,
      feedback: input.feedback,
      githubLogin: input.githubLogin,
      comment: input.comment ?? null,
      createdAt: new Date()
    };
    this.findingFeedbacks.push(record);
    return record;
  }

  async listFindingFeedbackByReport(reportId: string): Promise<FindingFeedbackRecord[]> {
    return this.findingFeedbacks.filter((f) => f.reportId === reportId);
  }

  async getFindingFeedbackSummary(reportId: string): Promise<FindingFeedbackSummaryDto> {
    const feedbacks = this.findingFeedbacks.filter((f) => f.reportId === reportId);
    const byFeedback: Record<string, number> = {};
    for (const fb of feedbacks) {
      byFeedback[fb.feedback] = (byFeedback[fb.feedback] ?? 0) + 1;
    }
    return { total: feedbacks.length, by_feedback: byFeedback };
  }

  async getRiskSummary(organizationId: string, since: Date): Promise<RiskSummaryDto> {
    const reports = this.reports.filter(
      (r) => r.organizationId === organizationId && r.generatedAt >= since
    );
    const riskDistribution: Record<string, number> = {};
    for (const level of RISK_LEVELS) riskDistribution[level] = 0;
    const recommendationDistribution: Record<string, number> = {};
    for (const rec of MERGE_RECOMMENDATIONS) recommendationDistribution[rec] = 0;

    let blockerCount = 0;
    let highRiskCount = 0;
    for (const report of reports) {
      riskDistribution[report.riskLevel] = (riskDistribution[report.riskLevel] ?? 0) + 1;
      recommendationDistribution[report.recommendation] = (recommendationDistribution[report.recommendation] ?? 0) + 1;
      if (report.recommendation === "blocker") blockerCount += 1;
      if (report.riskLevel === "high" || report.riskLevel === "critical") highRiskCount += 1;
    }

    const prs = this.pullRequests.filter(
      (pr) => pr.organizationId === organizationId && (!pr.updatedAt || pr.updatedAt >= since)
    );

    return {
      window_hours: hoursSince(since),
      total_prs: prs.length,
      risk_distribution: riskDistribution as any,
      recommendation_distribution: recommendationDistribution as any,
      blocker_pr_count: blockerCount,
      high_risk_pr_count: highRiskCount
    };
  }

  async getFindingBreakdown(organizationId: string, since: Date): Promise<FindingBreakdownDto> {
    const reports = this.reports.filter(
      (r) => r.organizationId === organizationId && r.generatedAt >= since
    );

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

    const reportIds = new Set(reports.map((r) => r.id));
    const findingFbs = this.findingFeedbacks.filter(
      (f) => reportIds.has(f.reportId) && f.createdAt >= since
    );
    const falsePositiveCount = findingFbs.filter((f) => f.feedback === "false_positive").length;
    const findingFeedbackRate = reports.length > 0 ? findingFbs.length / reports.length : 0;
    const falsePositiveRate = findingFbs.length > 0 ? falsePositiveCount / findingFbs.length : 0;

    return {
      window_hours: hoursSince(since),
      total_findings: totalFindings,
      by_severity: bySeverity as any,
      top_files: topFiles,
      finding_feedback_rate: Math.round(findingFeedbackRate * 100) / 100,
      false_positive_rate: Math.round(falsePositiveRate * 100) / 100
    };
  }

  async getValueReport(organizationId: string, since: Date): Promise<ValueReportDto> {
    const reports = this.reports.filter(
      (r) => r.organizationId === organizationId && r.generatedAt >= since
    );
    const reportIds = new Set(reports.map((r) => r.id));

    const reportFbs = this.feedback.filter(
      (f) => reportIds.has(f.report_id)
    );
    const findingFbs = this.findingFeedbacks.filter(
      (f) => reportIds.has(f.reportId) && f.createdAt >= since
    );

    const reportFeedbackRate = reports.length > 0 ? reportFbs.length / reports.length : 0;
    const ratings = { accurate: 0, partially_useful: 0, incorrect: 0 };
    for (const fb of reportFbs) {
      if (fb.rating === "accurate") ratings.accurate += 1;
      if (fb.rating === "partially_useful") ratings.partially_useful += 1;
      if (fb.rating === "incorrect") ratings.incorrect += 1;
    }

    const highRiskReports = reports.filter(
      (r) => r.riskLevel === "high" || r.riskLevel === "critical"
    );
    const highRiskByDate: Record<string, number> = {};
    for (const r of highRiskReports) {
      const date = r.generatedAt.toISOString().slice(0, 10);
      highRiskByDate[date] = (highRiskByDate[date] ?? 0) + 1;
    }
    const highRiskTrend = Object.entries(highRiskByDate)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, count]) => ({ date, count }));

    const rulesConfigured = this.rules.filter(
      (r) => r.organizationId === organizationId && r.enabled
    ).length;
    const memoriesActive = this.teamMemories.filter(
      (m) => m.organizationId === organizationId && m.status === "active"
    ).length;

    return {
      window_hours: hoursSince(since),
      total_reports: reports.length,
      report_feedback_rate: Math.round(reportFeedbackRate * 100) / 100,
      report_feedback_summary: {
        total: reportFbs.length,
        ratings
      },
      finding_feedback_total: findingFbs.length,
      high_risk_pr_trend: highRiskTrend,
      rules_configured: rulesConfigured,
      memories_active: memoriesActive,
      open_rate: 0,
      avg_session_duration_seconds: 0,
      total_sessions: 0
    };
  }

  async saveReportSession(input: any): Promise<any> {
    return {
      id: `session_${Date.now()}`,
      report_id: input.reportId,
      viewer_github_login: input.viewerGithubLogin,
      opened_at: input.data.opened_at,
      last_active_at: input.data.last_active_at,
      duration_seconds: input.data.duration_seconds,
      scroll_depth_percent: input.data.scroll_depth_percent ?? null,
      sections_viewed: input.data.sections_viewed ?? [],
      closed_at: null
    };
  }

  async listAuditLogs(query: {
    organizationId: string;
    action?: string;
    resourceType?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{ items: any[]; next_cursor: string | null; has_more: boolean }> {
    let filtered = this.auditLogs.filter(
      (l) => l.organizationId === query.organizationId
    );
    if (query.action) filtered = filtered.filter((l) => l.action === query.action);
    if (query.resourceType) filtered = filtered.filter((l) => l.resourceType === query.resourceType);
    if (query.cursor) {
      const cursorDate = new Date(query.cursor);
      filtered = filtered.filter((l) => (l as any).createdAt < cursorDate);
    }
    filtered.sort((a, b) => ((b as any).createdAt?.getTime?.() ?? 0) - ((a as any).createdAt?.getTime?.() ?? 0));
    const limit = query.limit ?? 50;
    const has_more = filtered.length > limit;
    const items = has_more ? filtered.slice(0, limit) : filtered;
    const next_cursor = has_more && items.length > 0
      ? ((items[items.length - 1] as any).createdAt?.toISOString?.() ?? null)
      : null;
    return {
      items: items.map((l: any) => ({
        id: l.id ?? `audit_${Date.now()}`,
        organization_id: l.organizationId,
        actor_user_id: l.actorUserId,
        actor_type: l.actorType,
        action: l.action,
        resource_type: l.resourceType,
        resource_id: l.resourceId,
        metadata: l.metadata ?? {},
        created_at: l.createdAt?.toISOString?.() ?? new Date().toISOString()
      })),
      next_cursor,
      has_more
    };
  }

  private plans: EngineeringPlanRecord[] = [];

  async upsertEngineeringPlan(input: UpsertEngineeringPlanInput): Promise<EngineeringPlanRecord> {
    const existing = this.plans.find(
      (p) => p.repositoryId === input.repositoryId && p.sourceType === input.sourceType && p.sourceId === input.sourceId
    );
    if (existing) {
      existing.requirementSummary = input.requirementSummary;
      existing.sourceUrl = input.sourceUrl ?? existing.sourceUrl;
      if (input.status) existing.status = input.status;
      existing.updatedAt = new Date();
      return existing;
    }
    const plan: EngineeringPlanRecord = {
      id: input.id,
      organizationId: input.organizationId,
      repositoryId: input.repositoryId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      sourceUrl: input.sourceUrl ?? null,
      status: input.status ?? "draft",
      requirementSummary: input.requirementSummary,
      clarifyingQuestions: [],
      affectedModules: [],
      riskPaths: [],
      relevantHistory: [],
      recommendedSteps: [],
      testPlan: [],
      ownerSuggestions: [],
      agentSuitability: null,
      uncertaintyNotes: [],
      sourceRefs: [],
      planVersion: 1,
      error: null,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    this.plans.push(plan);
    return plan;
  }

  async getEngineeringPlan(planId: string): Promise<EngineeringPlanRecord | null> {
    return this.plans.find((p) => p.id === planId) ?? null;
  }

  async listEngineeringPlansByOrganization(
    organizationId: string,
    filters?: { status?: PlanStatus; sourceType?: PlanSource },
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: EngineeringPlanRecord[]; next_cursor: string | null; has_more: boolean }> {
    let items = this.plans.filter((p) => p.organizationId === organizationId);
    if (filters?.status) items = items.filter((p) => p.status === filters.status);
    if (filters?.sourceType) items = items.filter((p) => p.sourceType === filters.sourceType);
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const limit = pagination?.limit ?? 50;
    const has_more = items.length > limit;
    items = has_more ? items.slice(0, limit) : items;
    return { items, next_cursor: has_more ? items[items.length - 1].id : null, has_more };
  }

  async updateEngineeringPlanStatus(planId: string, status: PlanStatus, error?: string): Promise<EngineeringPlanRecord | null> {
    const plan = this.plans.find((p) => p.id === planId);
    if (!plan) return null;
    plan.status = status;
    plan.error = error ?? null;
    plan.updatedAt = new Date();
    return plan;
  }

  async getGitHubInstallation(installationId: string): Promise<GitHubInstallationRecord | null> {
    return this.installations.find((i) => i.id === installationId) ?? null;
  }

  async createRelease(input: CreateReleaseInput): Promise<ReleaseRecord> {
    const now = new Date();
    const record: ReleaseRecord = {
      id: input.id,
      organizationId: input.organizationId,
      repositoryId: input.repositoryId,
      versionTag: input.versionTag,
      targetBranch: input.targetBranch ?? "main",
      headSha: input.headSha ?? null,
      status: "pending",
      releaseType: input.releaseType ?? "standard",
      includedPrIds: input.includedPrIds ?? [],
      releaseRecommendation: null,
      riskSummary: null,
      createdBy: input.createdBy ?? null,
      releasedAt: null,
      rolledBackAt: null,
      createdAt: now,
      updatedAt: now
    };
    this.releases.push(record);
    return record;
  }

  async getRelease(releaseId: string): Promise<ReleaseRecord | null> {
    return this.releases.find((r) => r.id === releaseId) ?? null;
  }

  async listReleasesByOrganization(
    organizationId: string,
    filters?: { repositoryId?: string; status?: string },
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: ReleaseRecord[]; next_cursor: string | null; has_more: boolean }> {
    const limit = pagination?.limit ?? 50;
    let items = this.releases.filter((r) => r.organizationId === organizationId);
    if (filters?.repositoryId) items = items.filter((r) => r.repositoryId === filters.repositoryId);
    if (filters?.status) items = items.filter((r) => r.status === filters.status);
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const has_more = items.length > limit;
    return { items: items.slice(0, limit), next_cursor: null, has_more };
  }

  async updateReleaseStatus(releaseId: string, status: string): Promise<ReleaseRecord | null> {
    const release = this.releases.find((r) => r.id === releaseId);
    if (!release) return null;
    release.status = status;
    release.updatedAt = new Date();
    if (status === "released") release.releasedAt = new Date();
    if (status === "rolled_back") release.rolledBackAt = new Date();
    return release;
  }

  async saveReleaseReport(input: CreateReleaseReportInput): Promise<ReleaseReportRecord> {
    const idx = this.releaseReports.findIndex((r) => r.releaseId === input.releaseId);
    const now = new Date();
    const record: ReleaseReportRecord = {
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
      sourceRefs: input.sourceRefs ?? [],
      generatedAt: now,
      createdAt: now,
      updatedAt: now
    };
    if (idx >= 0) {
      this.releaseReports[idx] = record;
    } else {
      this.releaseReports.push(record);
    }
    return record;
  }

  async getReleaseReport(releaseId: string): Promise<ReleaseReportRecord | null> {
    return this.releaseReports.find((r) => r.releaseId === releaseId) ?? null;
  }

  async saveRolloutPlan(input: CreateRolloutPlanInput): Promise<RolloutPlanRecord> {
    const idx = this.rolloutPlans.findIndex((r) => r.releaseId === input.releaseId);
    const now = new Date();
    const record: RolloutPlanRecord = {
      id: input.id,
      organizationId: input.organizationId,
      repositoryId: input.repositoryId,
      releaseId: input.releaseId,
      rolloutStrategy: input.rolloutStrategy ?? "standard",
      rolloutSteps: input.rolloutSteps ?? [],
      rollbackSteps: input.rollbackSteps ?? [],
      approvalRequirements: input.approvalRequirements ?? [],
      rollbackTriggers: input.rollbackTriggers ?? [],
      estimatedDurationMinutes: input.estimatedDurationMinutes ?? null,
      uncertaintyNotes: input.uncertaintyNotes ?? [],
      createdAt: now,
      updatedAt: now
    };
    if (idx >= 0) {
      this.rolloutPlans[idx] = record;
    } else {
      this.rolloutPlans.push(record);
    }
    return record;
  }

  async getRolloutPlan(releaseId: string): Promise<RolloutPlanRecord | null> {
    return this.rolloutPlans.find((r) => r.releaseId === releaseId) ?? null;
  }

  // Feature Flag Config (P4-G1)
  private featureFlagConfigs: import("../persistence/shipguard-store.port").FeatureFlagConfigRecord[] = [];

  async getFeatureFlagConfig(organizationId: string): Promise<import("../persistence/shipguard-store.port").FeatureFlagConfigRecord | null> {
    return this.featureFlagConfigs.find((c) => c.organizationId === organizationId) ?? null;
  }

  async saveFeatureFlagConfig(config: Omit<import("../persistence/shipguard-store.port").FeatureFlagConfigRecord, "createdAt" | "updatedAt">): Promise<import("../persistence/shipguard-store.port").FeatureFlagConfigRecord> {
    const now = new Date();
    const record: import("../persistence/shipguard-store.port").FeatureFlagConfigRecord = {
      ...config,
      createdAt: now,
      updatedAt: now
    };
    const existingIdx = this.featureFlagConfigs.findIndex((c) => c.id === config.id);
    if (existingIdx >= 0) {
      this.featureFlagConfigs[existingIdx] = record;
    } else {
      this.featureFlagConfigs.push(record);
    }
    return record;
  }

  // Arbitration (pre-existing, stub)
  async getTasksByArbitrationGroupId(_arbitrationGroupId: string): Promise<AgentTaskRecord[]> {
    return [];
  }

  async updateTaskArbitrationScore(_taskId: string, _score: number): Promise<void> {
    // no-op
  }

  // Rollback Plan (P4-G3)
  async getRollbackPlanRecord(_releaseId: string): Promise<import("../persistence/shipguard-store.port").RollbackPlanRecord | null> {
    return null;
  }

  async saveRollbackPlanRecord(_record: Omit<import("../persistence/shipguard-store.port").RollbackPlanRecord, "createdAt" | "updatedAt">): Promise<import("../persistence/shipguard-store.port").RollbackPlanRecord> {
    throw new Error("saveRollbackPlanRecord not implemented in memory store");
  }

  // Monitoring Plan (P4-G4)
  async getMonitoringPlanRecord(_releaseReportId: string): Promise<import("../persistence/shipguard-store.port").MonitoringPlanRecord | null> {
    return null;
  }

  async saveMonitoringPlanRecord(_record: Omit<import("../persistence/shipguard-store.port").MonitoringPlanRecord, "createdAt" | "updatedAt">): Promise<import("../persistence/shipguard-store.port").MonitoringPlanRecord> {
    throw new Error("saveMonitoringPlanRecord not implemented in memory store");
  }

  // Technical Debt Radar (P5-6)
  async saveDebtRadarSnapshot(snapshot: Omit<DebtRadarSnapshotRecord, "createdAt">): Promise<DebtRadarSnapshotRecord> {
    const record: DebtRadarSnapshotRecord = {
      ...snapshot,
      createdAt: new Date()
    };
    this.debtRadarSnapshots.push(record);
    return record;
  }

  async getLatestDebtRadarSnapshot(repositoryId: string): Promise<DebtRadarSnapshotRecord | null> {
    const sorted = this.debtRadarSnapshots
      .filter((s) => s.repositoryId === repositoryId)
      .sort((a, b) => b.snapshotAt.getTime() - a.snapshotAt.getTime());
    return sorted[0] ?? null;
  }

  async listDebtRadarSnapshots(repositoryId: string, limit: number): Promise<DebtRadarSnapshotRecord[]> {
    return this.debtRadarSnapshots
      .filter((s) => s.repositoryId === repositoryId)
      .sort((a, b) => b.snapshotAt.getTime() - a.snapshotAt.getTime())
      .slice(0, limit);
  }

  // Auto Fix (P5-1)
  async createAutoFixRun(_input: Omit<import("../persistence/shipguard-store.port").AutoFixRunRecord, "createdAt" | "updatedAt">): Promise<import("../persistence/shipguard-store.port").AutoFixRunRecord> {
    throw new Error("createAutoFixRun not implemented in memory store");
  }

  async getAutoFixRun(_id: string): Promise<import("../persistence/shipguard-store.port").AutoFixRunRecord | null> {
    return null;
  }

  async listAutoFixRunsByReport(_reportId: string): Promise<import("../persistence/shipguard-store.port").AutoFixRunRecord[]> {
    return [];
  }

  async updateAutoFixRunStatus(_id: string, _status: string, _updates?: Partial<Pick<import("../persistence/shipguard-store.port").AutoFixRunRecord, "agentTaskId" | "patchRef" | "verificationResult" | "draftPrUrl">>): Promise<void> {
    // stub: not implemented
  }

  // Dependency Maintenance (P5-4)
  async createDependencyScanRun(input: Omit<DependencyScanRunRecord, "createdAt" | "updatedAt">): Promise<DependencyScanRunRecord> {
    const now = new Date();
    const record: DependencyScanRunRecord = {
      ...input,
      createdAt: now,
      updatedAt: now
    };
    this.dependencyScanRuns.push(record);
    return record;
  }

  async getDependencyScanRun(id: string): Promise<DependencyScanRunRecord | null> {
    return this.dependencyScanRuns.find((r) => r.id === id) ?? null;
  }

  async listDependencyScanRuns(repositoryId: string, limit: number): Promise<DependencyScanRunRecord[]> {
    return this.dependencyScanRuns
      .filter((r) => r.repositoryId === repositoryId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }

  // Refactor Planner (P5-5)
  async createRefactorPlan(_input: Omit<RefactorPlanRecord, "createdAt" | "updatedAt">): Promise<RefactorPlanRecord> {
    throw new Error("createRefactorPlan not implemented in memory store");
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

  // Test Generation (P5-2)
  async createTestGenerationRun(_input: Omit<import("../persistence/shipguard-store.port").TestGenerationRunRecord, "createdAt" | "updatedAt">): Promise<import("../persistence/shipguard-store.port").TestGenerationRunRecord> {
    throw new Error("createTestGenerationRun not implemented in memory store");
  }

  async getTestGenerationRun(_id: string): Promise<import("../persistence/shipguard-store.port").TestGenerationRunRecord | null> {
    return null;
  }

  async listTestGenerationRunsByReport(_reportId: string): Promise<import("../persistence/shipguard-store.port").TestGenerationRunRecord[]> {
    return [];
  }

  async updateTestGenerationRun(_id: string, _updates: Partial<Pick<import("../persistence/shipguard-store.port").TestGenerationRunRecord, "agentTaskId" | "status" | "testCode" | "testResult" | "coverageReport">>): Promise<void> {
    // stub: not implemented
  }

  // Bug-to-Fix Agent (P5-3)
  async createBugFixRun(input: Omit<BugFixRunRecord, "createdAt" | "updatedAt">): Promise<BugFixRunRecord> {
    const now = new Date();
    const record: BugFixRunRecord = {
      ...input,
      createdAt: now,
      updatedAt: now
    };
    this.bugFixRuns.push(record);
    return record;
  }

  async getBugFixRun(id: string): Promise<BugFixRunRecord | null> {
    return this.bugFixRuns.find((r) => r.id === id) ?? null;
  }

  async findBugFixRunBySentryEventId(sentryEventId: string): Promise<BugFixRunRecord | null> {
    return this.bugFixRuns.find((r) => r.sentryEventId === sentryEventId) ?? null;
  }

  async listBugFixRuns(orgId: string, filters?: { status?: string; repositoryId?: string }, pagination?: { cursor?: string; limit?: number }): Promise<{ items: BugFixRunRecord[]; hasMore: boolean }> {
    let filtered = this.bugFixRuns.filter((r) => r.organizationId === orgId);
    if (filters?.status) filtered = filtered.filter((r) => r.status === filters.status);
    if (filters?.repositoryId) filtered = filtered.filter((r) => r.repositoryId === filters.repositoryId);
    if (pagination?.cursor) {
      const cursorDate = new Date(pagination.cursor);
      filtered = filtered.filter((r) => r.createdAt.getTime() < cursorDate.getTime());
    }
    filtered.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const limit = pagination?.limit ?? 50;
    const hasMore = filtered.length > limit;
    const items = hasMore ? filtered.slice(0, limit) : filtered;
    return { items, hasMore };
  }

  async updateBugFixRun(id: string, updates: Partial<Pick<BugFixRunRecord, "status" | "agentTaskId" | "patchRef" | "draftPrUrl" | "verificationResult" | "relatedPrNumber">>): Promise<void> {
    const idx = this.bugFixRuns.findIndex((r) => r.id === id);
    if (idx === -1) return;
    const existing = this.bugFixRuns[idx];
    const updated: BugFixRunRecord = {
      ...existing,
      updatedAt: new Date(),
      ...(updates.status !== undefined && { status: updates.status }),
      ...(updates.agentTaskId !== undefined && { agentTaskId: updates.agentTaskId }),
      ...(updates.patchRef !== undefined && { patchRef: updates.patchRef }),
      ...(updates.draftPrUrl !== undefined && { draftPrUrl: updates.draftPrUrl }),
      ...(updates.verificationResult !== undefined && { verificationResult: updates.verificationResult }),
      ...(updates.relatedPrNumber !== undefined && { relatedPrNumber: updates.relatedPrNumber }),
    };
    this.bugFixRuns[idx] = updated;
  }

  // ============================================================
  // Phase C: P6 Delivery OS
  // ============================================================

  // T24: Delivery Graph
  async createDeliveryNode(input: Omit<DeliveryNodeRecord, "createdAt" | "updatedAt">): Promise<DeliveryNodeRecord> {
    const now = new Date();
    const record: DeliveryNodeRecord = {
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.deliveryNodes.push(record);
    return record;
  }

  async getDeliveryNode(id: string): Promise<DeliveryNodeRecord | null> {
    return this.deliveryNodes.find((n) => n.id === id) ?? null;
  }

  async listDeliveryNodes(organizationId: string, filters?: { type?: string; repositoryId?: string }): Promise<DeliveryNodeRecord[]> {
    return this.deliveryNodes.filter((n) => {
      if (n.organizationId !== organizationId) return false;
      if (filters?.type && n.type !== filters.type) return false;
      if (filters?.repositoryId && n.repositoryId !== filters.repositoryId) return false;
      return true;
    });
  }

  async deleteDeliveryNode(id: string): Promise<void> {
    const idx = this.deliveryNodes.findIndex((n) => n.id === id);
    if (idx >= 0) this.deliveryNodes.splice(idx, 1);
  }

  async createDeliveryEdge(input: Omit<DeliveryEdgeRecord, "createdAt">): Promise<DeliveryEdgeRecord> {
    const record: DeliveryEdgeRecord = {
      ...input,
      createdAt: new Date(),
    };
    this.deliveryEdges.push(record);
    return record;
  }

  async listDeliveryEdges(organizationId: string, filters?: { relationType?: string }): Promise<DeliveryEdgeRecord[]> {
    return this.deliveryEdges.filter((e) => {
      if (e.organizationId !== organizationId) return false;
      if (filters?.relationType && e.relationType !== filters.relationType) return false;
      return true;
    });
  }

  async deleteDeliveryEdge(id: string): Promise<void> {
    const idx = this.deliveryEdges.findIndex((e) => e.id === id);
    if (idx >= 0) this.deliveryEdges.splice(idx, 1);
  }

  // T26: Policy Engine
  async createPolicy(_input: Omit<import("../persistence/shipguard-store.port").PolicyRecord, "createdAt" | "updatedAt">): Promise<import("../persistence/shipguard-store.port").PolicyRecord> {
    throw new Error("createPolicy not implemented in memory store");
  }

  async getPolicy(_id: string): Promise<import("../persistence/shipguard-store.port").PolicyRecord | null> {
    return null;
  }

  async listPolicies(_organizationId: string, _filters?: { enabled?: boolean }): Promise<import("../persistence/shipguard-store.port").PolicyRecord[]> {
    return [];
  }

  async updatePolicy(_id: string, _updates: Partial<Omit<import("../persistence/shipguard-store.port").PolicyRecord, "id" | "organizationId" | "createdAt">>): Promise<import("../persistence/shipguard-store.port").PolicyRecord | null> {
    return null;
  }

  async deletePolicy(_id: string): Promise<void> {
    // stub: not implemented
  }

  // T27: Enterprise Governance

  async getSSOConfig(orgId: string): Promise<SSOConfigRecord | null> {
    return this.ssoConfigs.find((c) => c.orgId === orgId) ?? null;
  }

  async saveSSOConfig(input: Omit<SSOConfigRecord, "createdAt" | "updatedAt">): Promise<SSOConfigRecord> {
    const now = new Date();
    const record: SSOConfigRecord = { ...input, createdAt: now, updatedAt: now };
    const idx = this.ssoConfigs.findIndex((c) => c.orgId === input.orgId);
    if (idx >= 0) {
      this.ssoConfigs[idx] = record;
    } else {
      this.ssoConfigs.push(record);
    }
    return record;
  }

  async listCustomRoles(orgId: string): Promise<CustomRoleRecord[]> {
    return this.customRoles.filter((r) => r.orgId === orgId);
  }

  async createCustomRole(input: Omit<CustomRoleRecord, "createdAt" | "updatedAt">): Promise<CustomRoleRecord> {
    const now = new Date();
    const record: CustomRoleRecord = { ...input, createdAt: now, updatedAt: now };
    this.customRoles.push(record);
    return record;
  }

  async updateCustomRole(id: string, updates: Partial<Omit<CustomRoleRecord, "id" | "orgId" | "createdAt">>): Promise<CustomRoleRecord | null> {
    const idx = this.customRoles.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    this.customRoles[idx] = { ...this.customRoles[idx], ...updates, updatedAt: new Date() };
    return this.customRoles[idx];
  }

  async deleteCustomRole(id: string): Promise<void> {
    const idx = this.customRoles.findIndex((r) => r.id === id);
    if (idx >= 0) this.customRoles.splice(idx, 1);
  }

  async getRoleAssignments(userId: string): Promise<RoleAssignmentRecord[]> {
    return this.roleAssignments.filter((r) => r.userId === userId);
  }

  async assignRole(input: Omit<RoleAssignmentRecord, "assignedAt">): Promise<RoleAssignmentRecord> {
    const existing = this.roleAssignments.find((r) => r.userId === input.userId && r.roleId === input.roleId);
    const record: RoleAssignmentRecord = { ...input, assignedAt: new Date() };
    if (existing) {
      existing.assignedBy = input.assignedBy;
      existing.assignedAt = new Date();
      return existing;
    }
    this.roleAssignments.push(record);
    return record;
  }

  async removeRoleAssignment(id: string): Promise<void> {
    const idx = this.roleAssignments.findIndex((r) => r.id === id);
    if (idx >= 0) this.roleAssignments.splice(idx, 1);
  }

  async getLLMProviderConfigs(orgId: string): Promise<LLMProviderConfigRecord[]> {
    return this.llmProviderConfigs.filter((c) => c.orgId === orgId);
  }

  async saveLLMProviderConfig(input: Omit<LLMProviderConfigRecord, "createdAt" | "updatedAt">): Promise<LLMProviderConfigRecord> {
    const now = new Date();
    const record: LLMProviderConfigRecord = { ...input, createdAt: now, updatedAt: now };
    const idx = this.llmProviderConfigs.findIndex((c) => c.id === input.id);
    if (idx >= 0) {
      this.llmProviderConfigs[idx] = record;
    } else {
      this.llmProviderConfigs.push(record);
    }
    return record;
  }

  async deleteLLMProviderConfig(id: string): Promise<void> {
    const idx = this.llmProviderConfigs.findIndex((c) => c.id === id);
    if (idx >= 0) this.llmProviderConfigs.splice(idx, 1);
  }

  async getDataResidencyConfig(orgId: string): Promise<DataResidencyConfigRecord | null> {
    return this.dataResidencyConfigs.find((c) => c.orgId === orgId) ?? null;
  }

  async saveDataResidencyConfig(input: Omit<DataResidencyConfigRecord, "createdAt" | "updatedAt">): Promise<DataResidencyConfigRecord> {
    const now = new Date();
    const record: DataResidencyConfigRecord = { ...input, createdAt: now, updatedAt: now };
    const idx = this.dataResidencyConfigs.findIndex((c) => c.orgId === input.orgId);
    if (idx >= 0) {
      this.dataResidencyConfigs[idx] = record;
    } else {
      this.dataResidencyConfigs.push(record);
    }
    return record;
  }

  async getComplianceReports(orgId: string, reportType?: string): Promise<ComplianceReportRecord[]> {
    return this.complianceReports.filter((r) => {
      if (r.orgId !== orgId) return false;
      if (reportType && r.reportType !== reportType) return false;
      return true;
    });
  }

  async saveComplianceReport(input: Omit<ComplianceReportRecord, "generatedAt">): Promise<ComplianceReportRecord> {
    const record: ComplianceReportRecord = { ...input, generatedAt: new Date() };
    this.complianceReports.push(record);
    return record;
  }

  // T25: Delivery Workflow
  async createDeliveryWorkflow(input: Omit<DeliveryWorkflowRecord, "createdAt" | "updatedAt">): Promise<DeliveryWorkflowRecord> {
    const now = new Date();
    const record: DeliveryWorkflowRecord = {
      ...input,
      status: input.status ?? "pending",
      currentStep: input.currentStep ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.deliveryWorkflows.push(record);
    return record;
  }

  async getDeliveryWorkflow(id: string): Promise<DeliveryWorkflowRecord | null> {
    return this.deliveryWorkflows.find((w) => w.id === id) ?? null;
  }

  async listDeliveryWorkflows(organizationId: string, filters?: { status?: string; definitionId?: string }): Promise<DeliveryWorkflowRecord[]> {
    return this.deliveryWorkflows.filter((w) => {
      if (w.orgId !== organizationId) return false;
      if (filters?.status && w.status !== filters.status) return false;
      if (filters?.definitionId && w.definitionId !== filters.definitionId) return false;
      return true;
    });
  }

  async updateDeliveryWorkflow(id: string, updates: Partial<Omit<DeliveryWorkflowRecord, "id" | "orgId" | "createdAt">>): Promise<DeliveryWorkflowRecord | null> {
    const idx = this.deliveryWorkflows.findIndex((w) => w.id === id);
    if (idx === -1) return null;
    const existing = this.deliveryWorkflows[idx];
    const updated: DeliveryWorkflowRecord = {
      ...existing,
      ...updates,
      updatedAt: new Date(),
    };
    this.deliveryWorkflows[idx] = updated;
    return updated;
  }

  async createWorkflowStepExecution(input: WorkflowStepExecutionRecord): Promise<WorkflowStepExecutionRecord> {
    this.workflowStepExecutions.push(input);
    return input;
  }

  async getWorkflowStepExecutions(workflowId: string): Promise<WorkflowStepExecutionRecord[]> {
    return this.workflowStepExecutions.filter((s) => s.workflowId === workflowId);
  }

  async updateWorkflowStepExecution(id: string, updates: Partial<Omit<WorkflowStepExecutionRecord, "id" | "workflowId">>): Promise<WorkflowStepExecutionRecord | null> {
    const idx = this.workflowStepExecutions.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    const updated: WorkflowStepExecutionRecord = {
      ...this.workflowStepExecutions[idx],
      ...updates,
    };
    this.workflowStepExecutions[idx] = updated;
    return updated;
  }

  // T28: Auto Merge
  async getAutoMergeConfig(repoId: string): Promise<AutoMergeConfigRecord | null> {
    return this.autoMergeConfigs.find((c) => c.repoId === repoId) ?? null;
  }

  async saveAutoMergeConfig(input: Omit<AutoMergeConfigRecord, "createdAt" | "updatedAt">): Promise<AutoMergeConfigRecord> {
    const now = new Date();
    const record: AutoMergeConfigRecord = {
      ...input,
      createdAt: now,
      updatedAt: now
    };
    const existingIdx = this.autoMergeConfigs.findIndex((c) => c.repoId === input.repoId);
    if (existingIdx >= 0) {
      this.autoMergeConfigs[existingIdx] = record;
    } else {
      this.autoMergeConfigs.push(record);
    }
    return record;
  }

  async createAutoMergeLog(input: Omit<AutoMergeLogRecord, "createdAt" | "updatedAt">): Promise<AutoMergeLogRecord> {
    const now = new Date();
    const record: AutoMergeLogRecord = {
      ...input,
      createdAt: now,
      updatedAt: now
    };
    this.autoMergeLogs.push(record);
    return record;
  }

  async getAutoMergeLog(id: string): Promise<AutoMergeLogRecord | null> {
    return this.autoMergeLogs.find((l) => l.id === id) ?? null;
  }

  async listAutoMergeLogs(prId: string): Promise<AutoMergeLogRecord[]> {
    return this.autoMergeLogs
      .filter((l) => l.prId === prId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async updateAutoMergeLogStatus(id: string, status: string, updates?: Partial<Pick<AutoMergeLogRecord, "mergedAt" | "cancelReason" | "failureReason">>): Promise<void> {
    const idx = this.autoMergeLogs.findIndex((l) => l.id === id);
    if (idx === -1) return;
    const existing = this.autoMergeLogs[idx];
    const updated: AutoMergeLogRecord = {
      ...existing,
      status,
      updatedAt: new Date(),
      ...(updates?.mergedAt !== undefined && { mergedAt: updates.mergedAt }),
      ...(updates?.cancelReason !== undefined && { cancelReason: updates.cancelReason }),
      ...(updates?.failureReason !== undefined && { failureReason: updates.failureReason }),
    };
    this.autoMergeLogs[idx] = updated;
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
