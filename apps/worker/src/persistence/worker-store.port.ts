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
  UncertaintyNoteDto
} from "@shipguard/shared";
import { GitHubPrContext } from "../github/github-pr-context-client";

export interface WorkerAnalysisJobRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  status: AnalysisJobStatus;
  triggerRef?: string | null;
  headSha: string | null;
  maxDuration: number;
  retryCount: number;
  contextVersion?: string | null;
  promptVersions?: Record<string, unknown>;
  modelInfo?: Record<string, unknown>;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
}

export interface WorkerRepositoryRecord {
  id: string;
  organizationId: string;
  githubInstallationId?: string | null;
  providerRepoId: number;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch?: string;
  settings?: Record<string, unknown>;
}

export interface WorkerPullRequestRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  number: number;
  title: string;
  description?: string | null;
  state: string;
  baseBranch: string;
  headBranch: string;
  baseSha?: string | null;
  headSha?: string | null;
  latestReportId?: string | null;
}

export interface WorkerInstallationRecord {
  id: string;
  providerInstallationId: number;
}

export interface AnalysisJobExecutionBundle {
  analysisJob: WorkerAnalysisJobRecord;
  repository: WorkerRepositoryRecord;
  pullRequest: WorkerPullRequestRecord;
  installation: WorkerInstallationRecord | null;
}

export interface PullRequestContextRecord extends GitHubPrContext {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  analysisJobId: string;
  headSha: string | null;
  baseSha: string | null;
  contextVersion: string;
  isComplete: boolean;
  fetchedAt: Date;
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
  evidencePack: EvidencePackDto;
  promptVersions: Record<string, unknown>;
  modelInfo: Record<string, unknown>;
  rawOutputs: Record<string, unknown>;
  validationErrors: Record<string, unknown>[];
  uncertaintyNotes: UncertaintyNoteDto[];
  generatedAt: Date;
}

export interface ChangeGraphRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  analysisJobId: string;
  headSha: string | null;
  graphVersion: string;
  fileClassifications: Record<string, unknown>[];
  dependencyEdges: Record<string, unknown>[];
  testMappings: Record<string, unknown>[];
  highRiskPaths: Record<string, unknown>[];
  verifiedChecks: Record<string, unknown>[];
  unverifiedAreas: Record<string, unknown>[];
  riskSignals: Record<string, unknown>[];
  testSignals: Record<string, unknown>[];
  owners: Record<string, unknown>[];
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

export interface WorkerStore {
  resetRunningJobsToQueued(): Promise<number>;
  getAnalysisJobExecutionBundle(
    analysisJobId: string
  ): Promise<AnalysisJobExecutionBundle | null>;
  markAnalysisJobRunning(analysisJobId: string): Promise<void>;
  markAnalysisJobRetrying(
    analysisJobId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void>;
  markAnalysisJobFailed(
    analysisJobId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void>;
  markAnalysisJobSucceeded(
    analysisJobId: string,
    contextVersion: string,
    promptVersions: Record<string, unknown>,
    modelInfo: Record<string, unknown>
  ): Promise<void>;
  savePullRequestContext(context: PullRequestContextRecord): Promise<void>;
  saveChangeGraph(graph: ChangeGraphRecord): Promise<void>;
  saveAnalysisReport(report: AnalysisReportRecord): Promise<void>;
  getAnalysisReport(reportId: string): Promise<AnalysisReportRecord | null>;
  getGithubCheckRunByReport(
    analysisReportId: string
  ): Promise<GithubCheckRunRecord | null>;
  saveGithubCheckRun(record: GithubCheckRunRecord): Promise<void>;
  listEnabledRulesByOrganization(organizationId: string): Promise<CustomRuleForAnalysis[]>;
  listActiveTeamMemories(organizationId: string, repoId?: string): Promise<TeamMemoryForAnalysis[]>;
  getEngineeringPlan(planId: string): Promise<EngineeringPlanRecord | null>;
  updateEngineeringPlan(planId: string, data: Partial<Pick<EngineeringPlanRecord, "status" | "requirementSummary" | "clarifyingQuestions" | "affectedModules" | "riskPaths" | "relevantHistory" | "recommendedSteps" | "testPlan" | "ownerSuggestions" | "agentSuitability" | "uncertaintyNotes" | "sourceRefs" | "planVersion" | "error">>): Promise<void>;
  getRepositoryWithLanguages(repositoryId: string): Promise<{ fullName: string; primaryLanguage: string | null } | null>;
  listRecentPRs(repositoryId: string, limit: number): Promise<RecentPrRecord[]>;
  listRepositoryRiskPaths(repositoryId: string): Promise<RepositoryRiskPathRecord[]>;
}

export interface CustomRuleForAnalysis {
  id: string;
  name: string;
  description: string;
  severity: string;
  content: string;
  scope: Record<string, unknown>;
}

export interface TeamMemoryForAnalysis {
  id: string;
  memory_type: string;
  scope: string;
  content: string;
  confidence: number;
}

export interface EngineeringPlanRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  sourceType: string;
  sourceId: string;
  sourceUrl: string | null;
  status: string;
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
}

export interface RepositoryRiskPathRecord {
  pattern: string;
  reason: string;
}

export interface RecentPrRecord {
  title: string;
  riskLevel: string;
}
