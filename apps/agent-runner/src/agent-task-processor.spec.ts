import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentTaskProcessor } from "./agent-task-processor";
import { InMemoryAgentRunnerStore } from "./testing/in-memory-agent-runner-store";
import {
  FakeGitHubWorkspaceClient,
  FakeOpenCodeAdapter
} from "./testing/fakes";

describe("AgentTaskProcessor", () => {
  it("stores a verified patch from a fake OpenCode run", async () => {
    const root = await mkdtemp(join(tmpdir(), "shipguard-agent-test-"));
    try {
      const store = InMemoryAgentRunnerStore.withQueuedTask({
        id: "agent_task_1",
        repositoryFullName: "acme/billing-service",
        headSha: "head456"
      });
      const workspace = new FakeGitHubWorkspaceClient(root);
      const opencode = new FakeOpenCodeAdapter(async (cwd) => {
        await mkdir(join(cwd, "tests"), { recursive: true });
        await writeFile(
          join(cwd, "tests", "billing.test.ts"),
          "import assert from 'node:assert/strict';\nassert.equal(1, 1);\n"
        );
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            explanation: "Adds a billing regression test.",
            confidence: 0.74,
            known_limitations: []
          }),
          stderr: "",
          durationMs: 25
        };
      });

      const processor = new AgentTaskProcessor(store, workspace, opencode, {
        sandboxRoot: root,
        maxPatchBytes: 262_144,
        runtimeSeconds: 900
      });
      await processor.process({
        agent_task_id: "agent_task_1",
        organization_id: "org_acme",
        repository_id: "repo_1001",
        pull_request_id: "pr_7",
        report_id: "report_7",
        head_sha: "head456"
      });

      const task = store.agentTasks[0];
      assert.equal(task.status, "completed");
      assert.equal(store.patches.length, 1);
      assert.equal(store.patches[0]?.changedFiles[0], "tests/billing.test.ts");
      assert.match(store.patches[0]?.patchText ?? "", /billing\.test\.ts/);
      assert.equal(store.sandboxRuns[0]?.status, "passed");
      assert.deepEqual(
        store.sandboxRuns[0]?.verificationSteps.map((step) => step.name),
        ["git_diff_check", "git_apply_check"]
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("fails verification for forbidden env-file patches and redacts action logs", async () => {
    const root = await mkdtemp(join(tmpdir(), "shipguard-agent-test-"));
    try {
      const store = InMemoryAgentRunnerStore.withQueuedTask({
        id: "agent_task_2",
        repositoryFullName: "acme/billing-service",
        headSha: "head789"
      });
      const workspace = new FakeGitHubWorkspaceClient(root);
      const opencode = new FakeOpenCodeAdapter(async (cwd) => {
        await writeFile(join(cwd, ".env.local"), "DATABASE_URL=postgresql://secret\n");
        return {
          exitCode: 0,
          stdout: "token=ghp_secret DATABASE_URL=postgresql://secret",
          stderr: "",
          durationMs: 25
        };
      });

      const processor = new AgentTaskProcessor(store, workspace, opencode, {
        sandboxRoot: root,
        maxPatchBytes: 262_144,
        runtimeSeconds: 900
      });
      await processor.process({
        agent_task_id: "agent_task_2",
        organization_id: "org_acme",
        repository_id: "repo_1001",
        pull_request_id: "pr_7",
        report_id: "report_7",
        head_sha: "head789"
      });

      assert.equal(store.agentTasks[0]?.status, "verification_failed");
      assert.equal(store.patches.length, 1);
      assert.equal(store.sandboxRuns[0]?.status, "failed");
      assert.equal(
        store.sandboxRuns[0]?.verificationSteps.some(
          (step) => step.name === "forbidden_paths" && step.status === "failed"
        ),
        true
      );
      assert.equal(store.actionLogs[0]?.stdout.includes("ghp_secret"), false);
      assert.equal(store.actionLogs[0]?.stdout.includes("postgresql://secret"), false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
