import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AgentTaskProcessor,
  buildPrompt,
  buildSanitizedChildEnv
} from "./agent-task-processor";
import { InMemoryAgentRunnerStore } from "./testing/in-memory-agent-runner-store";
import {
  FakeGitHubWorkspaceClient,
  FakeOpenCodeAdapter
} from "./testing/fakes";

describe("AgentTaskProcessor", () => {
  it("passes only OpenCode and LLM provider credentials to the child process", () => {
    const previous = {
      DATABASE_URL: process.env.DATABASE_URL,
      REDIS_URL: process.env.REDIS_URL,
      GITHUB_PRIVATE_KEY: process.env.GITHUB_PRIVATE_KEY,
      SHIPGUARD_INTERNAL_API_TOKEN: process.env.SHIPGUARD_INTERNAL_API_TOKEN,
      DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
      OPENCODE_MODEL: process.env.OPENCODE_MODEL
    };
    try {
      process.env.DATABASE_URL = "postgresql://secret";
      process.env.REDIS_URL = "redis://secret";
      process.env.GITHUB_PRIVATE_KEY = "private-key";
      process.env.SHIPGUARD_INTERNAL_API_TOKEN = "internal";
      process.env.DEEPSEEK_API_KEY = "deepseek-key";
      process.env.OPENCODE_MODEL = "deepseek/deepseek-v4-flash";

      const env = buildSanitizedChildEnv();

      assert.equal(env.DEEPSEEK_API_KEY, "deepseek-key");
      assert.equal(env.OPENCODE_MODEL, "deepseek/deepseek-v4-flash");
      assert.equal("DATABASE_URL" in env, false);
      assert.equal("REDIS_URL" in env, false);
      assert.equal("GITHUB_PRIVATE_KEY" in env, false);
      assert.equal("SHIPGUARD_INTERNAL_API_TOKEN" in env, false);
    } finally {
      restoreEnv(previous);
    }
  });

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

  it("redacts secrets from sandbox setup failures before persistence", async () => {
    const store = InMemoryAgentRunnerStore.withQueuedTask({
      id: "agent_task_3",
      repositoryFullName: "acme/billing-service",
      headSha: "head999"
    });
    const workspace = {
      async prepareWorkspace() {
        throw new Error(
          "git clone https://x-access-token:ghs_secret@github.com/acme/repo.git DATABASE_URL=postgresql://secret"
        );
      }
    };
    const opencode = new FakeOpenCodeAdapter(async () => {
      throw new Error("should not run");
    });

    const processor = new AgentTaskProcessor(store, workspace, opencode, {
      sandboxRoot: "/tmp/shipguard-agent-test",
      maxPatchBytes: 262_144,
      runtimeSeconds: 900
    });
    await processor.process({
      agent_task_id: "agent_task_3",
      organization_id: "org_acme",
      repository_id: "repo_1001",
      pull_request_id: "pr_7",
      report_id: "report_7",
      head_sha: "head999"
    });

    assert.equal(store.agentTasks[0]?.status, "failed");
    assert.equal(store.agentTasks[0]?.errorMessage?.includes("ghs_secret"), false);
    assert.equal(
      store.agentTasks[0]?.errorMessage?.includes("postgresql://secret"),
      false
    );
  });

  it("records OpenCode timeouts with a dedicated error code", async () => {
    const root = await mkdtemp(join(tmpdir(), "shipguard-agent-test-"));
    try {
      const store = InMemoryAgentRunnerStore.withQueuedTask({
        id: "agent_task_timeout",
        repositoryFullName: "acme/billing",
        headSha: "abc123"
      });
      const workspace = new FakeGitHubWorkspaceClient(root);
      const opencode = new FakeOpenCodeAdapter(async () => ({
        exitCode: null,
        stdout: "",
        stderr: "OpenCode timed out after 30 seconds.",
        durationMs: 30_000
      }));

      const processor = new AgentTaskProcessor(store, workspace, opencode, {
        sandboxRoot: root,
        maxPatchBytes: 262_144,
        runtimeSeconds: 900
      });
      await processor.process({
        agent_task_id: "agent_task_timeout",
        organization_id: "org_acme",
        repository_id: "repo_1001",
        pull_request_id: "pr_7",
        report_id: "report_7",
        head_sha: "abc123"
      });

      assert.equal(store.agentTasks[0]?.status, "failed");
      assert.equal(store.agentTasks[0]?.errorCode, "opencode_timeout");
      assert.equal(
        store.agentTasks[0]?.errorMessage,
        "OpenCode timed out before producing a patch"
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

function restoreEnv(values: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

describe("buildPrompt with report context", () => {
  it("includes finding details when source type is finding", () => {
    const task = {
      id: "task_finding",
      organizationId: "org_1",
      repositoryId: "repo_1",
      pullRequestId: "pr_1",
      reportId: "report_1",
      provider: "opencode_cli",
      status: "queued",
      taskType: "implement_fix",
      headSha: "abc123",
      repositoryFullName: "acme/billing",
      source: { type: "finding", index: 1 },
      instructions: "Fix the migration rollback issue.",
      reportContext: {
        summary: "High-risk PR with migration changes",
        riskLevel: "high",
        recommendation: "needs_fix",
        findings: [
          { severity: "high", title: "Missing rollback", description: "No rollback", file_path: "migrations/001.sql", evidence: "No down()", recommendation: "Add rollback" },
          { severity: "medium", title: "Missing test", description: "No test for billing", file_path: "src/billing.ts", evidence: "No test file", recommendation: "Add test" }
        ],
        missingTests: [{ area: "billing", reason: "No test", suggested_test: "Test billing" }],
        changedFiles: [{ path: "src/billing.ts", status: "modified", category: "source" }]
      }
    };
    const prompt = buildPrompt(task as any);
    assert.match(prompt, /TARGET FINDING/);
    assert.match(prompt, /Missing test/);
    assert.match(prompt, /src\/billing\.ts/);
    assert.match(prompt, /implement_fix/);
  });

  it("includes missing test details when source type is missing_test", () => {
    const task = {
      id: "task_mt",
      organizationId: "org_1",
      repositoryId: "repo_1",
      pullRequestId: "pr_1",
      reportId: "report_1",
      provider: "opencode_cli",
      status: "queued",
      taskType: "add_test",
      headSha: "abc123",
      repositoryFullName: "acme/billing",
      source: { type: "missing_test", index: 0 },
      instructions: "Generate test.",
      reportContext: {
        summary: "Medium-risk PR",
        riskLevel: "medium",
        recommendation: "merge_with_caution",
        findings: [],
        missingTests: [{ area: "invoice generation", reason: "No test covers monthly invoice", suggested_test: "Test monthly invoice generation" }],
        changedFiles: [{ path: "src/invoice.ts", status: "modified", category: "source" }]
      }
    };
    const prompt = buildPrompt(task as any);
    assert.match(prompt, /TARGET MISSING TEST/);
    assert.match(prompt, /invoice generation/);
    assert.match(prompt, /Test monthly invoice/);
  });

  it("includes changed files and report summary even without target source", () => {
    const task = {
      id: "task_general",
      organizationId: "org_1",
      repositoryId: "repo_1",
      pullRequestId: "pr_1",
      reportId: "report_1",
      provider: "opencode_cli",
      status: "queued",
      taskType: "add_test",
      headSha: "abc123",
      repositoryFullName: "acme/billing",
      source: {},
      instructions: "Generate a test.",
      reportContext: {
        summary: "Low-risk PR",
        riskLevel: "low",
        recommendation: "safe_to_merge",
        findings: [{ severity: "low", title: "Minor issue", description: "Style", file_path: null, evidence: null, recommendation: null }],
        missingTests: [],
        changedFiles: [
          { path: "src/a.ts", status: "modified", category: "source" },
          { path: "src/b.ts", status: "added", category: "source" }
        ]
      }
    };
    const prompt = buildPrompt(task as any);
    assert.match(prompt, /REPORT CONTEXT/);
    assert.match(prompt, /Low-risk PR/);
    assert.match(prompt, /src\/a\.ts/);
    assert.match(prompt, /src\/b\.ts/);
    assert.match(prompt, /Minor issue/);
  });
});
