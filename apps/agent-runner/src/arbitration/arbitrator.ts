import { randomUUID } from "node:crypto";
import { AgentRegistry } from "../agent-registry";
import { AgentComparator } from "./agent-comparator";
import { AgentRunnerStore, AgentRunnerTaskRecord, AgentPatchRecord, SandboxRunRecord } from "../ports";
import { logger } from "../structured-logger";
import { ArbitrationResultDto } from "@shipguard/shared";

/**
 * 仲裁引擎 — 对同一任务调度多个 Agent 并比较输出，选出最优 patch。
 */
export class Arbitrator {
  constructor(
    private readonly store: AgentRunnerStore,
    private readonly agentRegistry: AgentRegistry,
    private readonly comparator: AgentComparator
  ) {}

  /**
   * 创建仲裁组 — 为同一任务生成 N 个子 task（每个 agent 一个）
   */
  async createArbitrationGroup(
    parentTask: AgentRunnerTaskRecord,
    providers: string[]
  ): Promise<string> {
    const arbitrationGroupId = `ag_${randomUUID()}`;

    for (const provider of providers) {
      const childTask: AgentRunnerTaskRecord = {
        id: `at_${randomUUID()}`,
        organizationId: parentTask.organizationId,
        repositoryId: parentTask.repositoryId,
        pullRequestId: parentTask.pullRequestId,
        reportId: parentTask.reportId,
        provider,
        status: "queued",
        taskType: parentTask.taskType,
        headSha: parentTask.headSha,
        repositoryFullName: parentTask.repositoryFullName,
        source: parentTask.source,
        instructions: parentTask.instructions,
        arbitrationGroupId,
      };

      await this.store.createTask(childTask);
    }

    logger.info("Arbitrator", `Created arbitration group: ${arbitrationGroupId}`, {
      parentTaskId: parentTask.id,
      providers,
    });

    return arbitrationGroupId;
  }

  /**
   * 当仲裁组所有子 task 完成后，执行比较并选出 winner
   */
  async arbitrate(arbitrationGroupId: string): Promise<ArbitrationResultDto> {
    // 1. 获取组内所有 task
    const tasks = await this.store.getTasksByArbitrationGroupId(
      arbitrationGroupId
    );

    const completedTasks = tasks.filter(
      (t) => t.status === "completed" || t.status === "verification_failed"
    );

    if (completedTasks.length === 0) {
      throw new Error(
        `No completed tasks in arbitration group ${arbitrationGroupId}`
      );
    }

    // 2. 获取每个 task 的 patch + sandboxRun
    const results: Array<{
      provider: string;
      patch: AgentPatchRecord;
      sandboxRun: SandboxRunRecord;
    }> = [];

    for (const task of completedTasks) {
      const patch = await this.store.getPatch(task.id);
      const sandboxRun = await this.store.getSandboxRun(task.id);

      if (!patch || !sandboxRun) {
        logger.warn("Arbitrator", `Skipping task ${task.id}: missing patch or sandbox run`);
        continue;
      }

      results.push({
        provider: task.provider,
        patch,
        sandboxRun,
      });
    }

    if (results.length === 0) {
      throw new Error(
        `No valid results in arbitration group ${arbitrationGroupId}`
      );
    }

    // 3. 调用 comparator.compare()
    const scores = this.comparator.compare(results);

    // 4. 更新 winner task 的 arbitration_score
    const winner = scores.find((s) => s.isWinner);
    if (winner) {
      const winnerTask = completedTasks.find(
        (t) => t.provider === winner.provider
      );
      if (winnerTask) {
        await this.store.updateTaskArbitrationScore(
          winnerTask.id,
          winner.totalScore
        );
      }
    }

    // 5. 构造返回结果
    const comparisonNotes = this.buildComparisonNotes(scores);

    const parentTask = tasks[0];

    return {
      arbitration_group_id: arbitrationGroupId,
      task_id: parentTask.id,
      winner_provider: winner?.provider ?? "none",
      scores,
      comparison_notes: comparisonNotes,
      created_at: new Date().toISOString(),
    };
  }

  private buildComparisonNotes(
    scores: ArbitrationResultDto["scores"]
  ): string {
    if (scores.length === 0) {
      return "No valid agent results to compare.";
    }

    const winner = scores.find((s) => s.isWinner);
    if (!winner) {
      return `Compared ${scores.length} agent(s). No clear winner.`;
    }

    const others = scores.filter((s) => !s.isWinner);
    const parts: string[] = [
      `Winner: ${winner.provider} (score: ${winner.totalScore})`,
    ];

    for (const other of others) {
      parts.push(
        `${other.provider}: score ${other.totalScore} (risk: ${other.dimensions.risk}, tests: ${other.dimensions.test_completeness})`
      );
    }

    return parts.join(". ");
  }
}
