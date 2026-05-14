import { AgentTaskQueuePayload } from "@shipguard/shared";

export interface AgentRunnerTaskRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  reportId: string;
  provider: string;
  status: string;
  taskType: string;
  headSha: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  arbitrationGroupId?: string | null;
  arbitrationScore?: number | null;
  providerInstallationId?: number | null;
  repositoryFullName: string;
  source: Record<string, unknown>;
  instructions: string;
  reportContext?: AgentReportContext | null;
}

export interface AgentReportContext {
  summary: string;
  riskLevel: string;
  recommendation: string;
  findings: Array<{
    severity: string;
    title: string;
    description: string;
    file_path: string | null;
    evidence: string | null;
    recommendation: string | null;
  }>;
  missingTests: Array<{
    area: string;
    reason: string;
    suggested_test: string;
  }>;
  changedFiles: Array<{ path: string; status: string; category: string }>;
}

export interface AgentPatchRecord {
  id: string;
  agentTaskId: string;
  patchText: string;
  changedFiles: string[];
  testsAdded: string[];
  testsRun: string[];
  explanation: string;
  confidence: number | null;
  knownLimitations: string[];
}

export interface AgentActionLogRecord {
  id: string;
  agentTaskId: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
}

export interface SandboxRunRecord {
  id: string;
  agentTaskId: string;
  status: string;
  policy: Record<string, unknown>;
  verificationSteps: Array<{
    name: string;
    status: "passed" | "failed" | "skipped";
    message: string | null;
  }>;
}

export interface AgentRunnerStore {
  createTask(task: AgentRunnerTaskRecord): Promise<void>;
  getTask(taskId: string): Promise<AgentRunnerTaskRecord | null>;
  markTaskRunning(taskId: string): Promise<void>;
  markTaskCompleted(taskId: string): Promise<void>;
  markTaskVerificationFailed(taskId: string, message: string): Promise<void>;
  markTaskFailed(taskId: string, errorCode: string, errorMessage: string): Promise<void>;
  savePatch(record: AgentPatchRecord): Promise<void>;
  saveActionLog(record: AgentActionLogRecord): Promise<void>;
  saveSandboxRun(record: SandboxRunRecord): Promise<void>;
  getPatch(taskId: string): Promise<AgentPatchRecord | null>;
  getSandboxRun(taskId: string): Promise<SandboxRunRecord | null>;
  getTasksByArbitrationGroupId(arbitrationGroupId: string): Promise<AgentRunnerTaskRecord[]>;
  updateTaskArbitrationScore(taskId: string, score: number): Promise<void>;
}

export interface GitHubWorkspaceClient {
  prepareWorkspace(input: {
    agentTaskId: string;
    repositoryFullName?: string;
    headSha?: string | null;
    providerInstallationId?: number | null;
  }): Promise<{ cwd: string }>;
}

export interface OpenCodeRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface OpenCodeAdapter {
  run(input: {
    cwd: string;
    prompt?: string;
    env?: Record<string, string>;
  }): Promise<OpenCodeRunResult>;
}

export interface AgentTaskProcessorOptions {
  sandboxRoot: string;
  maxPatchBytes: number;
  runtimeSeconds: number;
}

export interface AgentTaskProcessorPort {
  process(payload: AgentTaskQueuePayload): Promise<void>;
}
