import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { InMemoryAgentRunnerStore } from "../testing/in-memory-agent-runner-store";
import { AgentRegistry } from "../agent-registry";
import type { AgentAdapter } from "../agent-registry";
import { AgentComparator } from "./agent-comparator";
import { Arbitrator } from "./arbitrator";
import type {
  AgentPatchRecord,
  AgentRunnerTaskRecord,
  SandboxRunRecord
} from "../ports";

/** 创建模拟 AgentAdapter */
function makeAdapter(name: string): AgentAdapter {
  return {
    name,
    async run() {
      return { exitCode: 0, stdout: "{}", stderr: "", durationMs: 10 };
    }
  };
}

/** 创建模拟 Patch */
function makePatch(taskId: string, overrides: Partial<AgentPatchRecord> = {}): AgentPatchRecord {
  return {
    id: `patch_${taskId}`,
    agentTaskId: taskId,
    patchText: `diff --git a/src/file.ts b/src/file.ts\n+test`,
    changedFiles: ["src/file.ts"],
    testsAdded: ["tests/file.test.ts"],
    testsRun: [],
    explanation: "Fixes the issue",
    confidence: 0.8,
    knownLimitations: [],
    ...overrides
  };
}

/** 创建模拟 SandboxRunRecord */
function makeSandboxRun(taskId: string, status = "passed"): SandboxRunRecord {
  return {
    id: `sr_${taskId}`,
    agentTaskId: taskId,
    status,
    policy: {},
    verificationSteps: [
      { name: "git_diff_check", status: "passed" as const, message: null },
      { name: "git_apply_check", status: "passed" as const, message: null }
    ]
  };
}

/** 创建已完成的 task */
function makeCompletedTask(
  provider: string,
  arbitrationGroupId: string,
  overrides: Partial<AgentRunnerTaskRecord> = {}
): AgentRunnerTaskRecord {
  return {
    id: `at_${provider}_${arbitrationGroupId}`,
    organizationId: "org_acme",
    repositoryId: "repo_1001",
    pullRequestId: "pr_7",
    reportId: "report_7",
    provider,
    status: "completed",
    taskType: "implement_fix",
    headSha: "head456",
    repositoryFullName: "acme/billing-service",
    source: { type: "finding", index: 0 },
    instructions: "Fix migration rollback",
    arbitrationGroupId,
    ...overrides
  };
}

describe("AgentComparator", () => {
  it("scores multiple patches and marks a winner", () => {
    const comparator = new AgentComparator();
    const results = [
      {
        provider: "deepseek",
        patch: makePatch("t1", {
          changedFiles: ["src/billing.ts"],
          testsAdded: ["tests/billing.test.ts"],
          confidence: 0.9
        }),
        sandboxRun: makeSandboxRun("t1")
      },
      {
        provider: "opencode",
        patch: makePatch("t2", {
          changedFiles: ["src/billing.ts", "src/utils.ts", "src/types.ts"],
          testsAdded: [],
          confidence: 0.5
        }),
        sandboxRun: makeSandboxRun("t2")
      }
    ];

    const scores = comparator.compare(results);

    assert.equal(scores.length, 2);
    // deepseek should be winner: fewer changed files + higher confidence + tests added
    const deepseek = scores.find((s) => s.provider === "deepseek");
    const opencode = scores.find((s) => s.provider === "opencode");

    assert.ok(deepseek, "deepseek score missing");
    assert.ok(opencode, "opencode score missing");
    assert.ok(deepseek!.isWinner, "Expected deepseek to be winner");
    assert.equal(opencode!.isWinner, false);

    // 验证维度值
    assert.ok(deepseek!.dimensions.risk >= 0 && deepseek!.dimensions.risk <= 100);
    assert.ok(deepseek!.dimensions.test_completeness >= 0);
    assert.ok(deepseek!.dimensions.confidence > opencode!.dimensions.confidence);
  });

  it("scores a single provider and marks it as winner", () => {
    const comparator = new AgentComparator();
    const results = [
      {
        provider: "deepseek",
        patch: makePatch("t_solo", { confidence: 0.75 }),
        sandboxRun: makeSandboxRun("t_solo")
      }
    ];

    const scores = comparator.compare(results);

    assert.equal(scores.length, 1);
    assert.equal(scores[0]!.isWinner, true);
    assert.equal(scores[0]!.provider, "deepseek");
    assert.ok(scores[0]!.totalScore > 0);
  });

  it("applies risk penalty for high-risk file paths", () => {
    const comparator = new AgentComparator();
    const risky = {
      provider: "risky",
      patch: makePatch("t_risk", {
        changedFiles: ["auth/login.ts", "payment/checkout.ts"],
        confidence: 0.8
      }),
      sandboxRun: makeSandboxRun("t_risk")
    };
    const safe = {
      provider: "safe",
      patch: makePatch("t_safe", {
        changedFiles: ["src/ui/button.ts"],
        confidence: 0.8
      }),
      sandboxRun: makeSandboxRun("t_safe")
    };

    const scores = comparator.compare([risky, safe]);

    const riskyScore = scores.find((s) => s.provider === "risky")!;
    const safeScore = scores.find((s) => s.provider === "safe")!;
    // 高风险路径会降低 risk 维度分数
    assert.ok(riskyScore.dimensions.risk < safeScore.dimensions.risk);
    // 置信度相同，高风险路径导致 totalScore 更低
    assert.ok(riskyScore.totalScore < safeScore.totalScore);
    assert.ok(safeScore.isWinner);
  });

  it("returns default scores for rule_compliance and readability", () => {
    const comparator = new AgentComparator();
    const results = [
      {
        provider: "test",
        patch: makePatch("t_defaults"),
        sandboxRun: makeSandboxRun("t_defaults")
      }
    ];

    const scores = comparator.compare(results);
    assert.equal(scores[0]!.dimensions.rule_compliance, 80);
    assert.equal(scores[0]!.dimensions.readability, 70);
  });

  it("caps confidence at 100 even if agent reports > 1.0", () => {
    const comparator = new AgentComparator();
    const results = [
      {
        provider: "overconfident",
        patch: makePatch("t_over", { confidence: 2.5 }),
        sandboxRun: makeSandboxRun("t_over")
      }
    ];

    const scores = comparator.compare(results);
    assert.equal(scores[0]!.dimensions.confidence, 100);
  });
});

describe("Arbitrator", () => {
  it("creates an arbitration group with child tasks for each provider", async () => {
    const store = InMemoryAgentRunnerStore.withQueuedTask({
      id: "parent_task",
      repositoryFullName: "acme/billing-service",
      headSha: "head456"
    });
    const parentTask = store.agentTasks[0]!;

    const registry = new AgentRegistry();
    registry.register(makeAdapter("deepseek"));
    registry.register(makeAdapter("opencode"));

    const comparator = new AgentComparator();
    const arbitrator = new Arbitrator(store, registry, comparator);

    const groupId = await arbitrator.createArbitrationGroup(
      parentTask,
      ["deepseek", "opencode"]
    );

    assert.ok(groupId.startsWith("ag_"), "Group ID should start with ag_");
    // 应该创建了 2 个子 task（原 task + 2 个新 task = 3 total）
    const children = store.agentTasks.filter(
      (t) => t.arbitrationGroupId === groupId
    );
    assert.equal(children.length, 2, "Expected 2 child tasks");
    assert.equal(children[0]!.provider, "deepseek");
    assert.equal(children[1]!.provider, "opencode");
    assert.equal(children[0]!.status, "queued");
    assert.equal(children[0]!.taskType, parentTask.taskType);
  });

  it("arbitrates multiple completed tasks and selects highest scorer", async () => {
    const store = new InMemoryAgentRunnerStore();
    const parentTask = {
      id: "at_parent",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      reportId: "report_7",
      provider: "opencode_cli",
      status: "completed",
      taskType: "implement_fix",
      headSha: "head456",
      repositoryFullName: "acme/billing-service",
      source: { type: "finding", index: 0 },
      instructions: "Fix migration rollback",
      arbitrationGroupId: "ag_test"
    };
    store.agentTasks.push(parentTask);

    // deepseek: 高分 — 少文件, 有测试, 高置信度
    const deepseekTask = makeCompletedTask("deepseek", "ag_test", {
      id: "at_deepseek",
      status: "completed"
    });
    store.agentTasks.push(deepseekTask);
    store.patches.push(
      makePatch("at_deepseek", {
        changedFiles: ["src/billing.ts"],
        testsAdded: ["tests/billing.test.ts"],
        confidence: 0.92
      })
    );
    store.sandboxRuns.push(makeSandboxRun("at_deepseek"));

    // opencode: 低分 — 多文件, 无测试
    const opencodeTask = makeCompletedTask("opencode", "ag_test", {
      id: "at_opencode",
      status: "completed"
    });
    store.agentTasks.push(opencodeTask);
    store.patches.push(
      makePatch("at_opencode", {
        changedFiles: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"],
        testsAdded: [],
        confidence: 0.45
      })
    );
    store.sandboxRuns.push(makeSandboxRun("at_opencode"));

    const registry = new AgentRegistry();
    registry.register(makeAdapter("deepseek"));
    const comparator = new AgentComparator();
    const arbitrator = new Arbitrator(store, registry, comparator);

    const result = await arbitrator.arbitrate("ag_test");

    assert.equal(result.arbitration_group_id, "ag_test");
    assert.equal(result.winner_provider, "deepseek");
    assert.equal(result.scores.length, 2);
    const winner = result.scores.find((s) => s.isWinner);
    assert.ok(winner, "Expected a winner");
    assert.equal(winner!.provider, "deepseek");
    assert.match(result.comparison_notes, /Winner: deepseek/);
  });

  it("handles single provider (auto-winner)", async () => {
    const store = new InMemoryAgentRunnerStore();
    store.agentTasks.push(
      makeCompletedTask("deepseek", "ag_single", {
        id: "at_single",
        status: "completed"
      })
    );
    store.patches.push(makePatch("at_single", { confidence: 0.8 }));
    store.sandboxRuns.push(makeSandboxRun("at_single"));

    const registry = new AgentRegistry();
    registry.register(makeAdapter("deepseek"));
    const comparator = new AgentComparator();
    const arbitrator = new Arbitrator(store, registry, comparator);

    const result = await arbitrator.arbitrate("ag_single");

    assert.equal(result.scores.length, 1);
    assert.equal(result.winner_provider, "deepseek");
    assert.ok(result.scores[0]!.isWinner);
  });

  it("throws when no completed tasks in arbitration group", async () => {
    const store = new InMemoryAgentRunnerStore();
    store.agentTasks.push(
      makeCompletedTask("deepseek", "ag_empty", {
        id: "at_failed",
        status: "failed"
      })
    );

    const registry = new AgentRegistry();
    registry.register(makeAdapter("deepseek"));
    const comparator = new AgentComparator();
    const arbitrator = new Arbitrator(store, registry, comparator);

    await assert.rejects(
      () => arbitrator.arbitrate("ag_empty"),
      /No completed tasks/
    );
  });

  it("throws when completed tasks have no patches", async () => {
    const store = new InMemoryAgentRunnerStore();
    store.agentTasks.push(
      makeCompletedTask("deepseek", "ag_nopatch", {
        id: "at_nopatch",
        status: "completed"
      })
    );
    // 没有添加 patch

    const registry = new AgentRegistry();
    registry.register(makeAdapter("deepseek"));
    const comparator = new AgentComparator();
    const arbitrator = new Arbitrator(store, registry, comparator);

    await assert.rejects(
      () => arbitrator.arbitrate("ag_nopatch"),
      /No valid results/
    );
  });

  it("skips tasks missing sandbox run records", async () => {
    const store = new InMemoryAgentRunnerStore();
    store.agentTasks.push(
      makeCompletedTask("deepseek", "ag_nosandbox", {
        id: "at_has_patch_no_sandbox",
        status: "completed"
      })
    );
    store.patches.push(makePatch("at_has_patch_no_sandbox", { confidence: 0.7 }));
    // 没有 sandboxRun

    const registry = new AgentRegistry();
    registry.register(makeAdapter("deepseek"));
    const comparator = new AgentComparator();
    const arbitrator = new Arbitrator(store, registry, comparator);

    await assert.rejects(
      () => arbitrator.arbitrate("ag_nosandbox"),
      /No valid results/
    );
  });

  it("updates winner task arbitration score", async () => {
    const store = new InMemoryAgentRunnerStore();
    store.agentTasks.push(
      makeCompletedTask("deepseek", "ag_score", {
        id: "at_score",
        status: "completed"
      })
    );
    store.patches.push(makePatch("at_score", { confidence: 0.8 }));
    store.sandboxRuns.push(makeSandboxRun("at_score"));

    const registry = new AgentRegistry();
    registry.register(makeAdapter("deepseek"));
    const comparator = new AgentComparator();
    const arbitrator = new Arbitrator(store, registry, comparator);

    await arbitrator.arbitrate("ag_score");

    const updatedTask = await store.getTask("at_score");
    assert.ok(updatedTask, "Task should exist");
    assert.ok(
      typeof updatedTask!.arbitrationScore === "number" && updatedTask!.arbitrationScore > 0,
      `Expected positive arbitrationScore, got ${updatedTask!.arbitrationScore}`
    );
  });

  it("comparison notes include all non-winner provider scores", async () => {
    const store = new InMemoryAgentRunnerStore();
    store.agentTasks.push(
      makeCompletedTask("deepseek", "ag_notes", {
        id: "at_high",
        status: "completed"
      })
    );
    store.agentTasks.push(
      makeCompletedTask("opencode", "ag_notes", {
        id: "at_low",
        status: "completed"
      })
    );
    store.patches.push(
      makePatch("at_high", {
        changedFiles: ["src/a.ts"],
        testsAdded: ["tests/a.test.ts"],
        confidence: 0.95
      })
    );
    store.patches.push(
      makePatch("at_low", {
        changedFiles: ["src/a.ts", "src/b.ts"],
        testsAdded: [],
        confidence: 0.4
      })
    );
    store.sandboxRuns.push(makeSandboxRun("at_high"));
    store.sandboxRuns.push(makeSandboxRun("at_low"));

    const registry = new AgentRegistry();
    registry.register(makeAdapter("deepseek"));
    const comparator = new AgentComparator();
    const arbitrator = new Arbitrator(store, registry, comparator);

    const result = await arbitrator.arbitrate("ag_notes");

    assert.match(result.comparison_notes, /Winner: deepseek/);
    assert.match(result.comparison_notes, /opencode: score/);
  });
});
