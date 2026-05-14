import type {
  AgentTaskStatus,
  AgentTaskType,
  AuditLogDto,
  CreateReportSessionInput,
  ExternalAgentProvider,
  PlanSource,
  PlanStatus,
  ReportFeedbackDto,
  ReportFeedbackLabel,
  ReportFeedbackRating,
  ReportFeedbackSummaryDto,
  ReportSessionDto,
  SandboxRunDto,
  PilotFeedbackSummaryDto,
  PilotPrItemDto,
  PilotSummaryDto,
  RepositorySettingsDto,
  RiskSummaryDto,
  FindingBreakdownDto,
  ValueReportDto
} from "@shipguard/shared";
import {
  AnalysisFindingDto,
  AnalysisJobStatus,
  EvidencePackDto,
  EvidencePackVersion,
  GitHubCheckConclusion,
  GitHubCheckStatus,
  MergeRecommendation,
  MissingTestDto,
  RiskLevel,
  ScmProvider,
  UncertaintyNoteDto
} from "@shipguard/shared";

export type {
  PilotFeedbackSummaryDto,
  PilotPrItemDto,
  PilotSummaryDto,
  ReportFeedbackDto,
  ReportFeedbackLabel,
  ReportFeedbackRating,
  ReportFeedbackSummaryDto
};

export const SHIPGUARD_STORE = Symbol("SHIPGUARD_STORE");

export interface OrganizationRecord {
  id: string;
  name: string;
  slug: string;
  plan?: string;
}

export interface GitHubInstallationRecord {
  id: string;
  organizationId: string;
  providerInstallationId: number;
  accountLogin: string;
  accountType: string;
  permissions: Record<string, unknown>;
  repositorySelection?: string | null;
  suspendedAt?: Date | null;
}

export interface RepositoryRecord {
  id: string;
  organizationId: string;
  githubInstallationId?: string | null;
  provider: ScmProvider;
  providerRepoId: number;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  primaryLanguage?: string | null;
  isActive: boolean;
  settings?: Record<string, unknown> | RepositorySettingsDto;
}

export interface PullRequestRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  provider: ScmProvider;
  providerPrId: number;
  number: number;
  title: string;
  description?: string | null;
  authorLogin?: string | null;
  state: string;
  baseBranch: string;
  headBranch: string;
  baseSha?: string | null;
  headSha?: string | null;
  changedFilesCount?: number | null;
  additions?: number | null;
  deletions?: number | null;
  latestReportId?: string | null;
  latestRiskLevel?: RiskLevel | null;
  updatedAt?: Date | null;
  openedAt?: Date | null;
  closedAt?: Date | null;
  mergedAt?: Date | null;
}

export interface AnalysisJobRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  triggerType: string;
  triggerRef?: string | null;
  mode: string;
  status: AnalysisJobStatus;
  priority: number;
  headSha?: string | null;
  contextVersion?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  retryCount: number;
  supersededByJobId?: string | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface WebhookEventRecord {
  id: string;
  organizationId?: string | null;
  provider: ScmProvider;
  deliveryId: string;
  eventType: string;
  action?: string | null;
  payload: unknown;
  processedAt?: Date | null;
  error?: string | null;
}

export interface UserUpsertInput {
  provider: string;
  providerUserId: string;
  email: string;
  name?: string | null;
  avatarUrl?: string | null;
}

export interface UserRecord {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  provider: string | null;
  providerUserId: string | null;
}

export interface OrganizationMemberRecord {
  id: string;
  organizationId: string;
  userId: string;
  role: string;
  userEmail: string | null;
  userName: string | null;
  userAvatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMemberInput {
  organizationId: string;
  userId: string;
  role: string;
}

export interface UpdateMemberRoleInput {
  memberId: string;
  role: string;
}

export interface AuditLogRecord {
  organizationId?: string | null;
  actorUserId?: string | null;
  actorType: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface InstallationSyncInput {
  organization: OrganizationRecord;
  installation: GitHubInstallationRecord;
  repositories: RepositoryRecord[];
}

export interface PullRequestSyncInput {
  organization: OrganizationRecord;
  installationId?: string | null;
  repository: RepositoryRecord;
  pullRequest: PullRequestRecord;
  analysisJob: AnalysisJobRecord;
}

export interface AnalysisReportRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  analysisJobId: string;
  headSha: string | null;
  evidencePackVersion: EvidencePackVersion;
  summary: string;
  riskLevel: RiskLevel;
  recommendation: MergeRecommendation;
  findings: AnalysisFindingDto[];
  missingTests: MissingTestDto[];
  evidencePack: EvidencePackDto | Record<string, unknown>;
  promptVersions: Record<string, unknown>;
  modelInfo: Record<string, unknown>;
  rawOutputs?: Record<string, unknown>;
  validationErrors: Record<string, unknown>[];
  uncertaintyNotes: UncertaintyNoteDto[];
  generatedAt: Date;
}

export interface GithubCheckRunRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  analysisJobId: string;
  analysisReportId: string;
  headSha: string | null;
  checkRunId: number | null;
  status: GitHubCheckStatus;
  conclusion: GitHubCheckConclusion | null;
  detailsUrl: string;
  publishError: string | null;
  retryCount: number;
  publishedAt: Date | null;
}

export interface ExternalAgentRecord {
  id: string;
  organizationId: string;
  provider: ExternalAgentProvider;
  displayName: string;
  enabled: boolean;
  command: string;
  model?: string | null;
  maxRuntimeSeconds: number;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface AgentPatchRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  analysisReportId: string;
  agentTaskId: string;
  patchText: string;
  changedFiles: string[];
  testsAdded: string[];
  testsRun: string[];
  explanation: string;
  confidence?: number | null;
  knownLimitations: string[];
  createdAt?: Date | null;
}

export interface SandboxRunRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  analysisReportId: string;
  agentTaskId: string;
  status: "passed" | "failed";
  policy: Record<string, unknown>;
  verificationSteps: SandboxRunDto["steps"];
  createdAt?: Date | null;
}

export interface AgentTaskRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  analysisReportId: string;
  externalAgentId?: string | null;
  provider: ExternalAgentProvider;
  status: AgentTaskStatus;
  taskType: AgentTaskType;
  source: Record<string, unknown>;
  instructions: string;
  headSha?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  arbitrationGroupId?: string | null;
  arbitrationScore?: number | null;
  approvedAt?: Date | null;
  rejectedAt?: Date | null;
  cancelledAt?: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  patch?: AgentPatchRecord | null;
  sandboxRun?: SandboxRunRecord | null;
}

export interface CreateAgentTaskPersistenceInput {
  reportId: string;
  taskType: AgentTaskType;
  source: Record<string, unknown>;
  instructions: string;
  provider?: string;
  arbitrationGroupId?: string;
}

export interface PullRequestSyncResult {
  analysisJob: AnalysisJobRecord;
  analysisJobCreated: boolean;
  supersededJobIds: string[];
}

export interface ManualAnalysisJobInput {
  pullRequestId: string;
  triggerRef: string;
  mode: string;
}

export interface ReportAccessContext {
  report: AnalysisReportRecord;
  repository: RepositoryRecord;
  installation: GitHubInstallationRecord;
}

export interface AlphaMetricsRecord {
  windowHours: number;
  jobs: {
    total: number;
    succeeded: number;
    failed: number;
    running: number;
    queued: number;
    successRate: number;
  };
  githubChecks: {
    publishFailed: number;
  };
  feedback: ReportFeedbackSummaryDto;
}

export interface ShipGuardStore {
  createWebhookEventIfNew(
    event: WebhookEventRecord
  ): Promise<{ created: boolean; event: WebhookEventRecord }>;
  markWebhookProcessed(deliveryId: string): Promise<void>;
  syncInstallation(input: InstallationSyncInput): Promise<void>;
  disableInstallation(providerInstallationId: number): Promise<void>;
  syncPullRequest(input: PullRequestSyncInput): Promise<PullRequestSyncResult>;
  appendAuditLog(record: AuditLogRecord): Promise<void>;
  listOrganizations(): Promise<OrganizationRecord[]>;
  listRepositoriesByOrganization(
    organizationId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: RepositoryRecord[]; next_cursor: string | null; has_more: boolean }>;
  getRepository(repositoryId: string): Promise<RepositoryRecord | null>;
  findRepositoryByProviderRepoId(providerRepoId: number): Promise<RepositoryRecord | null>;
  getGitHubInstallation(installationId: string): Promise<GitHubInstallationRecord | null>;
  updateRepositorySettings(
    repositoryId: string,
    settings: RepositorySettingsDto
  ): Promise<RepositoryRecord | null>;
  listPullRequestsByRepository(
    repositoryId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: PullRequestRecord[]; next_cursor: string | null; has_more: boolean }>;
  getPullRequest(pullRequestId: string): Promise<PullRequestRecord | null>;
  findPullRequestByNumber(repositoryId: string, number: number): Promise<PullRequestRecord | null>;
  getAnalysisJob(analysisJobId: string): Promise<AnalysisJobRecord | null>;
  getAnalysisReportByAnalysisJob(
    analysisJobId: string
  ): Promise<AnalysisReportRecord | null>;
  getAnalysisReport(reportId: string): Promise<AnalysisReportRecord | null>;
  getLatestAnalysisReportByPullRequest(
    pullRequestId: string
  ): Promise<AnalysisReportRecord | null>;
  listAnalysisReports(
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
    items: (AnalysisReportRecord & {
      pullRequestNumber: number | null;
      pullRequestTitle: string | null;
      pullRequestAuthor: string | null;
      pullRequestState: string | null;
      repositoryFullName: string | null;
      findingCount: number;
      hasFeedback: boolean;
    })[];
    next_cursor: string | null;
    has_more: boolean;
  }>;
  getGithubCheckRunByReport(
    reportId: string
  ): Promise<GithubCheckRunRecord | null>;
  /** 更新报告中指定 finding 的状态 */
  updateFindingStatus(
    reportId: string,
    findingIndex: number,
    status: import("@shipguard/shared").FindingStatus
  ): Promise<AnalysisReportRecord | null>;
  getReportAccessContext(reportId: string): Promise<ReportAccessContext | null>;
  createManualAnalysisJob(input: ManualAnalysisJobInput): Promise<PullRequestSyncResult | null>;
  createReportFeedback(input: {
    reportId: string;
    githubLogin: string;
    rating: ReportFeedbackRating;
    comment?: string | null;
    labels?: ReportFeedbackLabel[];
  }): Promise<ReportFeedbackDto | null>;
  getReportFeedbackSummary(reportId: string): Promise<ReportFeedbackSummaryDto>;
  getAlphaMetrics(since: Date): Promise<AlphaMetricsRecord>;
  getPilotPullRequests(since: Date): Promise<PilotPrItemDto[]>;
  getPilotFeedbackSummary(since: Date): Promise<PilotFeedbackSummaryDto>;
  getPilotSummary(since: Date): Promise<PilotSummaryDto>;
  createAgentTask(input: CreateAgentTaskPersistenceInput): Promise<{
    task: AgentTaskRecord;
    created: boolean;
  } | null>;
  getAgentTask(taskId: string): Promise<AgentTaskRecord | null>;
  listAgentTasksByReport(
    reportId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: AgentTaskRecord[]; next_cursor: string | null; has_more: boolean }>;
  listAgentTasksByOrg(
    organizationId: string,
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: AgentTaskRecord[]; next_cursor: string | null; has_more: boolean }>;
  cancelAgentTask(taskId: string): Promise<AgentTaskRecord | null>;
  approveAgentTask(taskId: string): Promise<AgentTaskRecord | null>;
  rejectAgentTask(taskId: string): Promise<AgentTaskRecord | null>;
  getTasksByArbitrationGroupId(arbitrationGroupId: string): Promise<AgentTaskRecord[]>;
  updateTaskArbitrationScore(taskId: string, score: number): Promise<void>;
  upsertUser(input: UserUpsertInput): Promise<UserRecord>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  listOrganizationMembers(organizationId: string): Promise<OrganizationMemberRecord[]>;
  addOrganizationMember(input: CreateMemberInput): Promise<OrganizationMemberRecord>;
  updateOrganizationMemberRole(input: UpdateMemberRoleInput): Promise<OrganizationMemberRecord>;
  removeOrganizationMember(memberId: string): Promise<void>;
  getOrganizationMember(organizationId: string, userId: string): Promise<OrganizationMemberRecord | null>;
  listOrganizationsForUser(userId: string): Promise<(OrganizationRecord & { role: string })[]>;
  createRule(input: CreateRuleInput): Promise<RuleRecord>;
  getRule(ruleId: string): Promise<RuleRecord | null>;
  listRulesByOrganization(organizationId: string, filters?: { source?: string }): Promise<RuleRecord[]>;
  updateRule(input: UpdateRuleInput): Promise<RuleRecord | null>;
  findAcceptedFindingsByCategory(organizationId: string, category: string, filePathPattern: string): Promise<Array<{ reportId: string; findingIndex: number; findingTitle: string; filePath: string | null; severity: string }>>;
  getLatestRuleVersion(ruleId: string): Promise<RuleVersionRecord | null>;
  appendRuleVersion(input: { ruleId: string; version: number; content: string }): Promise<RuleVersionRecord>;
  createTeamMemory(input: CreateTeamMemoryInput): Promise<TeamMemoryRecord>;
  getTeamMemory(memoryId: string): Promise<TeamMemoryRecord | null>;
  listTeamMemoriesByOrganization(organizationId: string, filters?: { memoryType?: string; status?: string }): Promise<TeamMemoryRecord[]>;
  updateTeamMemory(input: UpdateTeamMemoryInput): Promise<TeamMemoryRecord | null>;
  appendTeamMemoryVersion(input: { memoryId: string; version: number; content: string }): Promise<TeamMemoryVersionRecord>;
  getLatestTeamMemoryVersion(memoryId: string): Promise<TeamMemoryVersionRecord | null>;
  createFindingFeedback(input: { reportId: string; findingIndex: number; findingTitle: string; feedback: string; githubLogin: string; comment?: string | null }): Promise<FindingFeedbackRecord>;
  listFindingFeedbackByReport(reportId: string): Promise<FindingFeedbackRecord[]>;
  getFindingFeedbackSummary(reportId: string): Promise<import("@shipguard/shared").FindingFeedbackSummaryDto>;
  getRiskSummary(organizationId: string, since: Date): Promise<RiskSummaryDto>;
  getFindingBreakdown(organizationId: string, since: Date): Promise<FindingBreakdownDto>;
  getValueReport(organizationId: string, since: Date): Promise<ValueReportDto>;
  upsertEngineeringPlan(input: UpsertEngineeringPlanInput): Promise<EngineeringPlanRecord>;
  getEngineeringPlan(planId: string): Promise<EngineeringPlanRecord | null>;
  listEngineeringPlansByOrganization(
    organizationId: string,
    filters?: { status?: PlanStatus; sourceType?: PlanSource },
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: EngineeringPlanRecord[]; next_cursor: string | null; has_more: boolean }>;
  updateEngineeringPlanStatus(planId: string, status: PlanStatus, error?: string): Promise<EngineeringPlanRecord | null>;
  saveReportSession(input: {
    reportId: string;
    viewerGithubLogin: string;
    data: CreateReportSessionInput;
  }): Promise<ReportSessionDto>;
  listAuditLogs(query: {
    organizationId: string;
    action?: string;
    resourceType?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{ items: AuditLogDto[]; next_cursor: string | null; has_more: boolean }>;

  // Release Guard (P4)
  createRelease(input: CreateReleaseInput): Promise<ReleaseRecord>;
  getRelease(releaseId: string): Promise<ReleaseRecord | null>;
  listReleasesByOrganization(
    organizationId: string,
    filters?: { repositoryId?: string; status?: string },
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: ReleaseRecord[]; next_cursor: string | null; has_more: boolean }>;
  updateReleaseStatus(releaseId: string, status: string): Promise<ReleaseRecord | null>;
  saveReleaseReport(input: CreateReleaseReportInput): Promise<ReleaseReportRecord>;
  getReleaseReport(releaseId: string): Promise<ReleaseReportRecord | null>;
  saveRolloutPlan(input: CreateRolloutPlanInput): Promise<RolloutPlanRecord>;
  getRolloutPlan(releaseId: string): Promise<RolloutPlanRecord | null>;

  // Feature Flag Provider (P4-G1)
  getFeatureFlagConfig(organizationId: string): Promise<FeatureFlagConfigRecord | null>;
  saveFeatureFlagConfig(config: Omit<FeatureFlagConfigRecord, "createdAt" | "updatedAt">): Promise<FeatureFlagConfigRecord>;

  // Rollback Plan (P4-G3)
  getRollbackPlanRecord(releaseId: string): Promise<RollbackPlanRecord | null>;
  saveRollbackPlanRecord(record: Omit<RollbackPlanRecord, "createdAt" | "updatedAt">): Promise<RollbackPlanRecord>;

  // Monitoring Plan (P4-G4)
  getMonitoringPlanRecord(releaseReportId: string): Promise<MonitoringPlanRecord | null>;
  saveMonitoringPlanRecord(record: Omit<MonitoringPlanRecord, "createdAt" | "updatedAt">): Promise<MonitoringPlanRecord>;

  // Auto Fix (P5-1)
  createAutoFixRun(input: Omit<AutoFixRunRecord, "createdAt" | "updatedAt">): Promise<AutoFixRunRecord>;
  getAutoFixRun(id: string): Promise<AutoFixRunRecord | null>;
  listAutoFixRunsByReport(reportId: string): Promise<AutoFixRunRecord[]>;
  updateAutoFixRunStatus(id: string, status: string, updates?: Partial<Pick<AutoFixRunRecord, "agentTaskId" | "patchRef" | "verificationResult" | "draftPrUrl">>): Promise<void>;

  // Test Generation (P5-2)
  createTestGenerationRun(input: Omit<TestGenerationRunRecord, "createdAt" | "updatedAt">): Promise<TestGenerationRunRecord>;
  getTestGenerationRun(id: string): Promise<TestGenerationRunRecord | null>;
  listTestGenerationRunsByReport(reportId: string): Promise<TestGenerationRunRecord[]>;
  updateTestGenerationRun(id: string, updates: Partial<Pick<TestGenerationRunRecord, "agentTaskId" | "status" | "testCode" | "testResult" | "coverageReport">>): Promise<void>;

  // Technical Debt Radar (P5-6)
  saveDebtRadarSnapshot(snapshot: Omit<DebtRadarSnapshotRecord, "createdAt">): Promise<DebtRadarSnapshotRecord>;
  getLatestDebtRadarSnapshot(repositoryId: string): Promise<DebtRadarSnapshotRecord | null>;
  listDebtRadarSnapshots(repositoryId: string, limit: number): Promise<DebtRadarSnapshotRecord[]>;

  // Refactor Planner (P5-5)
  createRefactorPlan(input: Omit<RefactorPlanRecord, "createdAt" | "updatedAt">): Promise<RefactorPlanRecord>;
  getRefactorPlan(id: string): Promise<RefactorPlanRecord | null>;
  listRefactorPlans(repositoryId: string, limit: number): Promise<RefactorPlanRecord[]>;
  updateRefactorPlanStatus(id: string, status: string): Promise<void>;

  // Dependency Maintenance (P5-4)
  createDependencyScanRun(input: Omit<DependencyScanRunRecord, "createdAt" | "updatedAt">): Promise<DependencyScanRunRecord>;
  getDependencyScanRun(id: string): Promise<DependencyScanRunRecord | null>;
  listDependencyScanRuns(repositoryId: string, limit: number): Promise<DependencyScanRunRecord[]>;

  // Bug-to-Fix Agent (P5-3)
  createBugFixRun(input: Omit<BugFixRunRecord, "createdAt" | "updatedAt">): Promise<BugFixRunRecord>;
  getBugFixRun(id: string): Promise<BugFixRunRecord | null>;
  findBugFixRunBySentryEventId(sentryEventId: string): Promise<BugFixRunRecord | null>;
  listBugFixRuns(orgId: string, filters?: { status?: string; repositoryId?: string }, pagination?: { cursor?: string; limit?: number }): Promise<{ items: BugFixRunRecord[]; hasMore: boolean }>;
  updateBugFixRun(id: string, updates: Partial<Pick<BugFixRunRecord, "status" | "agentTaskId" | "patchRef" | "draftPrUrl" | "verificationResult" | "relatedPrNumber">>): Promise<void>;

  // ============================================================
  // Phase C: P6 Delivery OS
  // ============================================================

  // T24: Delivery Graph
  createDeliveryNode(input: Omit<DeliveryNodeRecord, "createdAt" | "updatedAt">): Promise<DeliveryNodeRecord>;
  getDeliveryNode(id: string): Promise<DeliveryNodeRecord | null>;
  listDeliveryNodes(organizationId: string, filters?: { type?: string; repositoryId?: string }): Promise<DeliveryNodeRecord[]>;
  deleteDeliveryNode(id: string): Promise<void>;
  createDeliveryEdge(input: Omit<DeliveryEdgeRecord, "createdAt">): Promise<DeliveryEdgeRecord>;
  listDeliveryEdges(organizationId: string, filters?: { relationType?: string }): Promise<DeliveryEdgeRecord[]>;
  deleteDeliveryEdge(id: string): Promise<void>;

  // T26: Policy Engine
  createPolicy(input: Omit<PolicyRecord, "createdAt" | "updatedAt">): Promise<PolicyRecord>;
  getPolicy(id: string): Promise<PolicyRecord | null>;
  listPolicies(organizationId: string, filters?: { enabled?: boolean }): Promise<PolicyRecord[]>;
  updatePolicy(id: string, updates: Partial<Omit<PolicyRecord, "id" | "organizationId" | "createdAt">>): Promise<PolicyRecord | null>;
  deletePolicy(id: string): Promise<void>;

  // T27: Enterprise Governance
  getSSOConfig(orgId: string): Promise<SSOConfigRecord | null>;
  saveSSOConfig(input: Omit<SSOConfigRecord, "createdAt" | "updatedAt">): Promise<SSOConfigRecord>;
  listCustomRoles(orgId: string): Promise<CustomRoleRecord[]>;
  createCustomRole(input: Omit<CustomRoleRecord, "createdAt" | "updatedAt">): Promise<CustomRoleRecord>;
  updateCustomRole(id: string, updates: Partial<Omit<CustomRoleRecord, "id" | "orgId" | "createdAt">>): Promise<CustomRoleRecord | null>;
  deleteCustomRole(id: string): Promise<void>;
  getRoleAssignments(userId: string): Promise<RoleAssignmentRecord[]>;
  assignRole(input: Omit<RoleAssignmentRecord, "assignedAt">): Promise<RoleAssignmentRecord>;
  removeRoleAssignment(id: string): Promise<void>;
  getLLMProviderConfigs(orgId: string): Promise<LLMProviderConfigRecord[]>;
  saveLLMProviderConfig(input: Omit<LLMProviderConfigRecord, "createdAt" | "updatedAt">): Promise<LLMProviderConfigRecord>;
  deleteLLMProviderConfig(id: string): Promise<void>;
  getDataResidencyConfig(orgId: string): Promise<DataResidencyConfigRecord | null>;
  saveDataResidencyConfig(input: Omit<DataResidencyConfigRecord, "createdAt" | "updatedAt">): Promise<DataResidencyConfigRecord>;
  getComplianceReports(orgId: string, reportType?: string): Promise<ComplianceReportRecord[]>;
  saveComplianceReport(input: Omit<ComplianceReportRecord, "generatedAt">): Promise<ComplianceReportRecord>;

  // T25: Delivery Workflow
  createDeliveryWorkflow(input: Omit<DeliveryWorkflowRecord, "createdAt" | "updatedAt">): Promise<DeliveryWorkflowRecord>;
  getDeliveryWorkflow(id: string): Promise<DeliveryWorkflowRecord | null>;
  listDeliveryWorkflows(organizationId: string, filters?: { status?: string; definitionId?: string }): Promise<DeliveryWorkflowRecord[]>;
  updateDeliveryWorkflow(id: string, updates: Partial<Omit<DeliveryWorkflowRecord, "id" | "orgId" | "createdAt">>): Promise<DeliveryWorkflowRecord | null>;
  createWorkflowStepExecution(input: WorkflowStepExecutionRecord): Promise<WorkflowStepExecutionRecord>;
  getWorkflowStepExecutions(workflowId: string): Promise<WorkflowStepExecutionRecord[]>;
  updateWorkflowStepExecution(id: string, updates: Partial<Omit<WorkflowStepExecutionRecord, "id" | "workflowId">>): Promise<WorkflowStepExecutionRecord | null>;

  // T28: Auto Merge
  getAutoMergeConfig(repoId: string): Promise<AutoMergeConfigRecord | null>;
  saveAutoMergeConfig(input: Omit<AutoMergeConfigRecord, "createdAt" | "updatedAt">): Promise<AutoMergeConfigRecord>;
  createAutoMergeLog(input: Omit<AutoMergeLogRecord, "createdAt" | "updatedAt">): Promise<AutoMergeLogRecord>;
  getAutoMergeLog(id: string): Promise<AutoMergeLogRecord | null>;
  listAutoMergeLogs(prId: string): Promise<AutoMergeLogRecord[]>;
  updateAutoMergeLogStatus(id: string, status: string, updates?: Partial<Pick<AutoMergeLogRecord, "mergedAt" | "cancelReason" | "failureReason">>): Promise<void>;
}

export interface RuleRecord {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  ruleType: string;
  severity: string;
  enabled: boolean;
  source: string;
  autoSource: Record<string, unknown> | null;
  scope: Record<string, unknown>;
  currentVersion: number;
  createdBy: string | null;
  updatedBy: string | null;
  latestContent: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RuleVersionRecord {
  id: string;
  ruleId: string;
  version: number;
  content: string;
  createdAt: Date;
}

export interface CreateRuleInput {
  organizationId: string;
  name: string;
  description: string;
  ruleType?: string;
  severity?: string;
  enabled?: boolean;
  scope?: Record<string, unknown>;
  content: string;
  createdBy?: string;
  source?: string;
  autoSource?: Record<string, unknown> | null;
}

export interface UpdateRuleInput {
  ruleId: string;
  name?: string;
  description?: string;
  severity?: string;
  enabled?: boolean;
  scope?: Record<string, unknown>;
  content?: string;
  updatedBy?: string;
}

export interface TeamMemoryRecord {
  id: string;
  organizationId: string;
  repoId: string | null;
  scope: string;
  memoryType: string;
  content: string;
  source: string;
  confidence: number;
  status: string;
  currentVersion: number;
  createdBy: string | null;
  updatedBy: string | null;
  latestContent: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TeamMemoryVersionRecord {
  id: string;
  memoryId: string;
  version: number;
  content: string;
  createdAt: Date;
}

export interface CreateTeamMemoryInput {
  organizationId: string;
  repoId?: string | null;
  scope?: string;
  memoryType: string;
  content: string;
  source?: string;
  confidence?: number;
  createdBy?: string;
}

export interface UpdateTeamMemoryInput {
  memoryId: string;
  content?: string;
  status?: string;
  confidence?: number;
  updatedBy?: string;
}

export interface FindingFeedbackRecord {
  id: string;
  organizationId: string;
  reportId: string;
  findingIndex: number;
  findingTitle: string;
  feedback: string;
  githubLogin: string;
  comment: string | null;
  createdAt: Date;
}

export interface EngineeringPlanRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  sourceType: PlanSource;
  sourceId: string;
  sourceUrl: string | null;
  status: PlanStatus;
  requirementSummary: string;
  clarifyingQuestions: unknown[];
  affectedModules: unknown[];
  riskPaths: unknown[];
  relevantHistory: unknown[];
  recommendedSteps: unknown[];
  testPlan: unknown[];
  ownerSuggestions: unknown[];
  agentSuitability: unknown | null;
  uncertaintyNotes: unknown[];
  sourceRefs: unknown[];
  planVersion: number;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertEngineeringPlanInput {
  id: string;
  organizationId: string;
  repositoryId: string;
  sourceType: PlanSource;
  sourceId: string;
  sourceUrl?: string | null;
  status?: PlanStatus;
  requirementSummary: string;
}

// Release Guard (P4) 接口
export interface ReleaseRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  versionTag: string;
  targetBranch: string;
  headSha: string | null;
  status: string;
  releaseType: string;
  includedPrIds: unknown[];
  releaseRecommendation: string | null;
  riskSummary: string | null;
  createdBy: string | null;
  releasedAt: Date | null;
  rolledBackAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReleaseReportRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  releaseId: string;
  riskLevel: string;
  releaseRecommendation: string;
  includedPrs: unknown[];
  migrationRisks: unknown[];
  featureFlagRecommendations: unknown[];
  monitoringPlan: unknown[];
  riskJustification: string | null;
  sourceRefs: unknown[];
  generatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface RolloutPlanRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  releaseId: string;
  rolloutStrategy: string;
  rolloutSteps: unknown[];
  rollbackSteps: unknown[];
  approvalRequirements: unknown[];
  rollbackTriggers: unknown[];
  estimatedDurationMinutes: number | null;
  uncertaintyNotes: unknown[];
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateReleaseInput {
  id: string;
  organizationId: string;
  repositoryId: string;
  versionTag: string;
  targetBranch?: string;
  headSha?: string | null;
  releaseType?: string;
  includedPrIds?: unknown[];
  createdBy?: string | null;
}

export interface CreateReleaseReportInput {
  id: string;
  organizationId: string;
  repositoryId: string;
  releaseId: string;
  riskLevel: string;
  releaseRecommendation: string;
  includedPrs?: unknown[];
  migrationRisks?: unknown[];
  featureFlagRecommendations?: unknown[];
  monitoringPlan?: unknown[];
  riskJustification?: string | null;
  sourceRefs?: unknown[];
}

export interface CreateRolloutPlanInput {
  id: string;
  organizationId: string;
  repositoryId: string;
  releaseId: string;
  rolloutStrategy?: string;
  rolloutSteps?: unknown[];
  rollbackSteps?: unknown[];
  approvalRequirements?: unknown[];
  rollbackTriggers?: unknown[];
  estimatedDurationMinutes?: number | null;
  uncertaintyNotes?: unknown[];
}

// Feature Flag Config (P4-G1)
export interface FeatureFlagConfigRecord {
  id: string;
  organizationId: string;
  provider: string;
  sdkKey: string;
  projectKey: string | null;
  environment: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// Rollback Plan (P4-G3)
export interface RollbackPlanRecord {
  id: string;
  releaseId: string;
  organizationId: string;
  codeRollback: string | null;
  configRollback: string | null;
  featureFlagRollback: string | null;
  databaseRollback: string | null;
  dataRepair: string | null;
  verificationSteps: unknown[];
  owners: unknown[];
  estimatedMinutes: number | null;
  risks: unknown[];
  createdAt: Date;
  updatedAt: Date;
}

// Monitoring Plan (P4-G4)
export interface MonitoringPlanRecord {
  id: string;
  releaseReportId: string;
  organizationId: string;
  metrics: unknown[];
  alerts: unknown[];
  dashboards: unknown[];
  owners: unknown[];
  createdAt: Date;
  updatedAt: Date;
}

// Auto Fix (P5-1)
export interface AutoFixRunRecord {
  id: string;
  organizationId: string;
  findingId: string;
  analysisReportId: string;
  agentTaskId: string | null;
  fixCategory: string;
  status: string;
  patchRef: string | null;
  verificationResult: unknown;
  draftPrUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Test Generation (P5-2)
export interface TestGenerationRunRecord {
  id: string;
  organizationId: string;
  findingId: string;
  analysisReportId: string;
  agentTaskId: string | null;
  testTypes: import("@shipguard/shared").TestType[];
  framework: string;
  status: string;
  testCode: string | null;
  testResult: unknown;
  coverageReport: unknown;
  createdAt: Date;
  updatedAt: Date;
}

// Technical Debt Radar (P5-6)
export interface DebtRadarSnapshotRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  snapshotAt: Date;
  hotSpots: unknown[];
  metrics: Record<string, unknown>;
  createdAt: Date;
}

// Refactor Planner (P5-5)
export interface RefactorPlanRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  goal: string;
  targetModules: unknown[];
  phases: unknown[];
  compatibilityBoundaries: unknown[];
  riskPaths: unknown[];
  ownerSuggestions: unknown[];
  status: string;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Dependency Maintenance (P5-4)
export interface DependencyScanRunRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  scanType: string;
  status: string;
  dependencies: unknown[];
  securityAlerts: unknown[];
  riskReport: unknown;
  createdAt: Date;
  updatedAt: Date;
}

// Bug-to-Fix Agent (P5-3)
export interface BugFixRunRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  sentryEventId: string;
  status: string;
  errorMessage: string;
  errorType: string;
  severity: string;
  affectedUsers: number;
  frequency: number;
  agentTaskId: string | null;
  patchRef: string | null;
  draftPrUrl: string | null;
  verificationResult: unknown;
  relatedPrNumber: number | null;
  stackFramesSummary: string | null;
  repositoryFullName: string;
  createdAt: Date;
  updatedAt: Date;
}

// ============================================================
// Phase C: P6 Delivery OS Records
// ============================================================

// T24: Delivery Graph - Nodes
export interface DeliveryNodeRecord {
  id: string;
  organizationId: string;
  repositoryId: string | null;
  type: string;
  name: string;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
}

// T24: Delivery Graph - Edges
export interface DeliveryEdgeRecord {
  id: string;
  organizationId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationType: string;
  metadata: unknown;
  createdAt: Date;
}

// T26: Policy Engine
export interface PolicyRecord {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  condition: unknown;
  action: string;
  severity: string;
  enabled: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

// T27: Enterprise - SSO Configuration
export interface SSOConfigRecord {
  id: string;
  orgId: string;
  provider: string;
  entryPoint: string;
  issuer: string;
  cert: string;
  callbackUrl: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// T27: Enterprise - Custom Roles
export interface CustomRoleRecord {
  id: string;
  orgId: string;
  name: string;
  description: string;
  permissions: unknown;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// T27: Enterprise - Role Assignments
export interface RoleAssignmentRecord {
  id: string;
  orgId: string;
  userId: string;
  roleId: string;
  assignedAt: Date;
  assignedBy: string;
}

// T27: Enterprise - LLM Provider Configuration
export interface LLMProviderConfigRecord {
  id: string;
  orgId: string;
  providerName: string;
  apiKey: string;
  baseUrl: string;
  modelName: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// T27: Enterprise - Data Residency Configuration
export interface DataResidencyConfigRecord {
  orgId: string;
  region: string;
  enforced: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// T27: Enterprise - Compliance Reports
export interface ComplianceReportRecord {
  id: string;
  orgId: string;
  reportType: string;
  status: string;
  controls: unknown;
  score: unknown;
  findings: unknown;
  error: string | null;
  generatedAt: Date;
  validUntil: Date;
}

// T25: Delivery Workflow
export interface DeliveryWorkflowRecord {
  id: string;
  orgId: string;
  repoId: string | null;
  definitionId: string;
  sourceType: string;
  sourceId: string;
  status: string;
  currentStep: string | null;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
}

// T25: Workflow Step Executions
export interface WorkflowStepExecutionRecord {
  id: string;
  workflowId: string;
  stepName: string;
  status: string;
  evidence: unknown;
  confidence: number;
  auditLog: unknown;
  approvedBy: string | null;
  approvedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  error: string | null;
}

// T28: Auto Merge Configuration
export interface AutoMergeConfigRecord {
  id: string;
  orgId: string;
  repoId: string;
  enabled: boolean;
  minRiskLevel: string;
  requiredCiChecks: unknown;
  waitHours: number;
  excludedPaths: unknown;
  maxFilesChanged: number;
  requireTests: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// T28: Auto Merge Logs
export interface AutoMergeLogRecord {
  id: string;
  orgId: string;
  prId: string;
  configSnapshot: unknown;
  checksResult: unknown;
  mergedAt: Date | null;
  mergeMethod: string;
  status: string;
  cancelReason: string | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}
