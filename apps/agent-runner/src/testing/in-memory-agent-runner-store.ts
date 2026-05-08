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
      instructions: "Generate a focused test patch."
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

  private updateStatus(taskId: string, status: string): void {
    const task = this.agentTasks.find((candidate) => candidate.id === taskId);
    if (task) {
      task.status = status;
    }
  }
}
