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
  headSha: string | null;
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
  getGithubCheckRunByReport(
    analysisReportId: string
  ): Promise<GithubCheckRunRecord | null>;
  saveGithubCheckRun(record: GithubCheckRunRecord): Promise<void>;
  listEnabledRulesByOrganization(organizationId: string): Promise<CustomRuleForAnalysis[]>;
  listActiveTeamMemories(organizationId: string, repoId?: string): Promise<TeamMemoryForAnalysis[]>;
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
