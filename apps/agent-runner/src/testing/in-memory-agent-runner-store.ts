import {
  AgentActionLogRecord,
  AgentPatchRecord,
  AgentRunnerStore,
  AgentRunnerTaskRecord,
  SandboxRunRecord
} from "../ports";

export class InMemoryAgentRunnerStore implements AgentRunnerStore {
  readonly agentTasks: AgentRunnerTaskRecord[] = [];
  readonly patches: AgentPatchRecord[] = [];
  readonly actionLogs: AgentActionLogRecord[] = [];
  readonly sandboxRuns: SandboxRunRecord[] = [];

  static withQueuedTask(input: {
    id: string;
    repositoryFullName: string;
    headSha: string;
    reportContext?: import("../ports").AgentReportContext;
  }): InMemoryAgentRunnerStore {
    const store = new InMemoryAgentRunnerStore();
    store.agentTasks.push({
      id: input.id,
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      reportId: "report_7",
      provider: "opencode_cli",
      status: "queued",
      taskType: "add_test",
      headSha: input.headSha,
      repositoryFullName: input.repositoryFullName,
      source: { type: "missing_test", index: 0 },
      instructions: "Generate a focused test patch.",
      reportContext: input.reportContext ?? {
        summary: "Test PR with billing changes",
        riskLevel: "high",
        recommendation: "needs_fix",
        findings: [
          {
            severity: "high",
            title: "Missing rollback for migration",
            description: "Migration adds column without rollback",
            file_path: "migrations/001_add_column.sql",
            evidence: "No down() function found",
            recommendation: "Add rollback migration"
          }
        ],
        missingTests: [
          {
            area: "billing calculation",
            reason: "No test covers the new billing cycle logic",
            suggested_test: "Test billing cycle monthly calculation"
          }
        ],
        changedFiles: [
          { path: "src/billing/service.ts", status: "modified", category: "source" },
          { path: "migrations/001_add_column.sql", status: "added", category: "migration" }
        ]
      }
    });
    return store;
  }

  async getTask(taskId: string): Promise<AgentRunnerTaskRecord | null> {
    return this.agentTasks.find((task) => task.id === taskId) ?? null;
  }

  async markTaskRunning(taskId: string): Promise<void> {
    this.updateStatus(taskId, "running");
  }

  async markTaskCompleted(taskId: string): Promise<void> {
    this.updateStatus(taskId, "completed");
  }

  async markTaskVerificationFailed(taskId: string): Promise<void> {
    this.updateStatus(taskId, "verification_failed");
  }

  async markTaskFailed(
    taskId: string,
    errorCode: string,
    errorMessage: string
  ): Promise<void> {
    const task = this.agentTasks.find((candidate) => candidate.id === taskId);
    if (task) {
      task.errorCode = errorCode;
      task.errorMessage = errorMessage;
    }
    this.updateStatus(taskId, "failed");
  }

  async savePatch(record: AgentPatchRecord): Promise<void> {
    this.patches.push(record);
  }

  async saveActionLog(record: AgentActionLogRecord): Promise<void> {
    this.actionLogs.push(record);
  }

  async saveSandboxRun(record: SandboxRunRecord): Promise<void> {
    this.sandboxRuns.push(record);
  }

  async createTask(task: AgentRunnerTaskRecord): Promise<void> {
    this.agentTasks.push(task);
  }

  async getPatch(taskId: string): Promise<AgentPatchRecord | null> {
    return this.patches.find((patch) => patch.agentTaskId === taskId) ?? null;
  }

  async getSandboxRun(taskId: string): Promise<SandboxRunRecord | null> {
    return (
      this.sandboxRuns.find((run) => run.agentTaskId === taskId) ?? null
    );
  }

  async getTasksByArbitrationGroupId(
    arbitrationGroupId: string
  ): Promise<AgentRunnerTaskRecord[]> {
    return this.agentTasks.filter(
      (task) => task.arbitrationGroupId === arbitrationGroupId
    );
  }

  async updateTaskArbitrationScore(
    taskId: string,
    score: number
  ): Promise<void> {
    const task = this.agentTasks.find((candidate) => candidate.id === taskId);
    if (task) {
      task.arbitrationScore = score;
    }
  }

  private updateStatus(taskId: string, status: string): void {
    const task = this.agentTasks.find((candidate) => candidate.id === taskId);
    if (task) {
      task.status = status;
    }
  }
}
