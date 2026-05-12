import { AgentTaskQueuePayload } from "@shipguard/shared";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  AgentTaskProcessorOptions,
  AgentTaskProcessorPort,
  AgentRunnerStore,
  AgentRunnerTaskRecord,
  GitHubWorkspaceClient,
  OpenCodeAdapter
} from "./ports";
import { redactSecrets } from "./security/redaction";
import { logger } from "./structured-logger";

const execFileAsync = promisify(execFile);

const FORBIDDEN_PATHS = [
  /^\.env(?:\.|$)/,
  /(^|\/)\.env(?:\.|$)/,
  /\.pem$/,
  /private-key/i,
  /secret/i,
  /^deploy\/online\/.*\.env/i
];

const SECRET_LIKE_PATCH_PATTERNS = [
  /gh[pousr]_[A-Za-z0-9_]+/,
  /sk-[A-Za-z0-9_-]{12,}/,
  /postgres(?:ql)?:\/\/[^\s'"]+/i,
  /redis:\/\/[^\s'"]+/i,
  /(?:api[_-]?key|token|secret|password)\s*[=:]\s*[^\s'"]+/i,
  /-----BEGIN [^-]+ PRIVATE KEY-----/
];

interface VerificationStep {
  name: string;
  status: "passed" | "failed" | "skipped";
  message: string | null;
}

interface ParsedOpenCodeOutput {
  explanation: string;
  confidence: number | null;
  knownLimitations: string[];
}

export class AgentTaskProcessor implements AgentTaskProcessorPort {
  constructor(
    private readonly store: AgentRunnerStore,
    private readonly workspace: GitHubWorkspaceClient,
    private readonly opencode: OpenCodeAdapter,
    private readonly options: AgentTaskProcessorOptions
  ) {}

  async process(payload: AgentTaskQueuePayload): Promise<void> {
    const task = await this.store.getTask(payload.agent_task_id);
    if (!task) {
      return;
    }
    if (task.status !== "queued") {
      return;
    }

    await this.store.markTaskRunning(task.id);
    logger.info("AgentRunner", `Task ${task.id} running`, { type: task.taskType, repo: task.repositoryFullName });
    try {
      logger.info("AgentRunner", `Task ${task.id} preparing workspace`);
      const workspace = await this.workspace.prepareWorkspace({
        agentTaskId: task.id,
        repositoryFullName: task.repositoryFullName,
        headSha: task.headSha,
        providerInstallationId: task.providerInstallationId
      });
      logger.info("AgentRunner", `Task ${task.id} workspace ready`, { cwd: workspace.cwd });
      const prompt = buildPrompt(task);
      logger.info("AgentRunner", `Task ${task.id} starting OpenCode`, { promptLength: prompt.length });
      const result = await this.opencode.run({
        cwd: workspace.cwd,
        prompt,
        env: buildSanitizedChildEnv()
      });
      logger.info("AgentRunner", `Task ${task.id} OpenCode finished`, { exitCode: result.exitCode, durationMs: result.durationMs, stdoutBytes: result.stdout.length, stderrBytes: result.stderr.length });
      await this.store.saveActionLog({
        id: `action_log_${task.id}_${Date.now()}`,
        agentTaskId: task.id,
        command: "opencode run --format json --agent shipguard-patch",
        stdout: redactSecrets(result.stdout),
        stderr: redactSecrets(result.stderr),
        exitCode: result.exitCode,
        durationMs: result.durationMs
      });

      if (result.exitCode !== 0) {
        const timedOut = result.exitCode === null && /timed out/i.test(result.stderr);
        await this.store.markTaskFailed(
          task.id,
          timedOut ? "opencode_timeout" : "opencode_exit_nonzero",
          timedOut
            ? "OpenCode timed out before producing a patch"
            : `OpenCode exited with code ${result.exitCode ?? "unknown"}`
        );
        return;
      }

      await gitOutput(workspace.cwd, ["add", "-N", "."]);
      const patchText = await gitOutput(workspace.cwd, ["diff", "--binary"]);
      const changedFiles = splitLines(
        await gitOutput(workspace.cwd, ["diff", "--name-only"])
      );
      logger.info("AgentRunner", `Task ${task.id} patch extracted`, { patchChars: patchText.length, fileCount: changedFiles.length });
      if (patchText.trim().length === 0) {
        logger.warn("AgentRunner", `Task ${task.id} no patch produced`);
        await this.store.markTaskFailed(task.id, "opencode_no_patch", "OpenCode produced no patch");
        return;
      }

      const parsed = parseOpenCodeOutput(result.stdout);
      logger.info("AgentRunner", `Task ${task.id} saving patch`, { confidence: parsed.confidence });
      await this.store.savePatch({
        id: `patch_${task.id}`,
        agentTaskId: task.id,
        patchText,
        changedFiles,
        testsAdded: changedFiles.filter(isTestPath),
        testsRun: [],
        explanation: parsed.explanation,
        confidence: parsed.confidence,
        knownLimitations: parsed.knownLimitations
      });

      const verification = await this.verifyPatch({
        cwd: workspace.cwd,
        task,
        patchText,
        changedFiles
      });
      logger.info("AgentRunner", `Task ${task.id} verification complete`, { status: verification.status, steps: verification.steps.map((s) => `${s.name}=${s.status}`).join(", ") });
      await this.store.saveSandboxRun({
        id: `sandbox_${task.id}`,
        agentTaskId: task.id,
        status: verification.status,
        policy: {
          sandbox_root: this.options.sandboxRoot,
          max_patch_bytes: this.options.maxPatchBytes,
          runtime_seconds: this.options.runtimeSeconds,
          no_push: true,
          no_deploy: true
        },
        verificationSteps: verification.steps
      });

      if (verification.status === "passed") {
        logger.info("AgentRunner", `Task ${task.id} completed successfully`);
        await this.store.markTaskCompleted(task.id);
      } else {
        logger.warn("AgentRunner", `Task ${task.id} verification failed`, { reason: firstFailureMessage(verification.steps) });
        await this.store.markTaskVerificationFailed(
          task.id,
          firstFailureMessage(verification.steps)
        );
      }
    } catch (error) {
      logger.error("AgentRunner", `Task ${task.id} error`, { error: error instanceof Error ? redactSecrets(error.message) : String(error) });
      await this.store.markTaskFailed(
        task.id,
        "agent_runner_error",
        error instanceof Error
          ? redactSecrets(error.message)
          : "Unknown agent runner error"
      );
    }
  }

  private async verifyPatch(input: {
    cwd: string;
    task: AgentRunnerTaskRecord;
    patchText: string;
    changedFiles: string[];
  }): Promise<{ status: "passed" | "failed"; steps: VerificationStep[] }> {
    const steps: VerificationStep[] = [];
    if (Buffer.byteLength(input.patchText, "utf8") > this.options.maxPatchBytes) {
      steps.push({
        name: "patch_size",
        status: "failed",
        message: `Patch exceeds ${this.options.maxPatchBytes} bytes`
      });
    }

    const forbiddenFiles = input.changedFiles.filter(isForbiddenPath);
    if (forbiddenFiles.length > 0) {
      steps.push({
        name: "forbidden_paths",
        status: "failed",
        message: `Patch modifies forbidden paths: ${forbiddenFiles.join(", ")}`
      });
    }

    if (SECRET_LIKE_PATCH_PATTERNS.some((pattern) => pattern.test(input.patchText))) {
      steps.push({
        name: "secret_scan",
        status: "failed",
        message: "Patch contains secret-like content"
      });
    }

    if (!hasFailed(steps)) {
      steps.push(await runGitStep(input.cwd, "git_diff_check", ["diff", "--check"]));
    }

    if (!hasFailed(steps)) {
      const patchFile = join(this.options.sandboxRoot, `${input.task.id}.patch`);
      await writeFile(patchFile, input.patchText, "utf8");
      await gitOutput(input.cwd, ["reset", "--hard", "HEAD"]);
      await gitOutput(input.cwd, ["clean", "-fd"]);
      steps.push(
        await runGitStep(input.cwd, "git_apply_check", ["apply", "--check", patchFile])
      );
    }

    if (!hasFailed(steps) && (await shouldRunPnpmTest(input.cwd))) {
      steps.push(await runCommandStep(input.cwd, "pnpm_test", "pnpm", ["test"]));
    }

    return {
      status: hasFailed(steps) ? "failed" : "passed",
      steps
    };
  }
}

export function buildPrompt(task: AgentRunnerTaskRecord): string {
  const sections: string[] = [
    "You are ShipGuard patch agent. Work only in the checked-out repository sandbox.",
    "Generate a minimal patch suggestion. Do not push, deploy, merge, or edit secrets.",
    "",
    `Task type: ${task.taskType}`,
    `Instructions: ${task.instructions}`
  ];

  const source = task.source;
  if (source.type) {
    sections.push(`Source type: ${source.type}`);
  }
  if (typeof source.index === "number") {
    sections.push(`Source index: ${source.index}`);
  }

  const ctx = task.reportContext;
  if (ctx) {
    sections.push("");
    sections.push("=== REPORT CONTEXT ===");
    sections.push(`PR Risk: ${ctx.riskLevel} (${ctx.recommendation})`);
    sections.push(`Summary: ${ctx.summary}`);

    if (ctx.changedFiles.length > 0) {
      sections.push("");
      sections.push("Changed files:");
      for (const f of ctx.changedFiles.slice(0, 30)) {
        sections.push(`  ${f.status} ${f.path} [${f.category}]`);
      }
    }

    const sourceType = String(source.type ?? "");
    const sourceIndex = typeof source.index === "number" ? source.index : -1;

    if (sourceType === "finding" && sourceIndex >= 0 && sourceIndex < ctx.findings.length) {
      const finding = ctx.findings[sourceIndex];
      sections.push("");
      sections.push("=== TARGET FINDING ===");
      sections.push(`Title: ${finding.title}`);
      sections.push(`Severity: ${finding.severity}`);
      sections.push(`Description: ${finding.description}`);
      if (finding.file_path) {
        sections.push(`File: ${finding.file_path}`);
      }
      if (finding.evidence) {
        sections.push(`Evidence: ${finding.evidence}`);
      }
      if (finding.recommendation) {
        sections.push(`Recommendation: ${finding.recommendation}`);
      }
      sections.push("");
      sections.push("Focus your patch on addressing this specific finding.");
    }

    if (sourceType === "missing_test" && sourceIndex >= 0 && sourceIndex < ctx.missingTests.length) {
      const mt = ctx.missingTests[sourceIndex];
      sections.push("");
      sections.push("=== TARGET MISSING TEST ===");
      sections.push(`Area: ${mt.area}`);
      sections.push(`Reason: ${mt.reason}`);
      sections.push(`Suggested test: ${mt.suggested_test}`);
      sections.push("");
      sections.push("Generate a test file that covers this missing test area.");
    }

    if (ctx.findings.length > 0 && sourceType !== "finding") {
      sections.push("");
      sections.push("All findings:");
      for (const f of ctx.findings) {
        sections.push(`  [${f.severity}] ${f.title}${f.file_path ? ` (${f.file_path})` : ""}`);
      }
    }

    if (ctx.missingTests.length > 0 && sourceType !== "missing_test") {
      sections.push("");
      sections.push("All missing tests:");
      for (const mt of ctx.missingTests) {
        sections.push(`  ${mt.area}: ${mt.suggested_test}`);
      }
    }
  }

  sections.push("");
  sections.push("IMPORTANT: Return a JSON object with your output:");
  sections.push('{"explanation": "<what you did>", "confidence": <0.0-1.0>, "known_limitations": ["<limitation>"]}');
  sections.push("Then make your file changes in the working directory.");

  return sections.join("\n");
}

export function buildSanitizedChildEnv(): Record<string, string> {
  const allowlist = [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "OPENCODE_HOME",
    "OPENCODE_MODEL",
    "OPENCODE_AGENT_NAME",
    "DEEPSEEK_API_KEY"
  ];
  const env: Record<string, string> = {};
  for (const key of allowlist) {
    const value = process.env[key];
    if (value) {
      env[key] = value;
    }
  }
  return env;
}

async function gitOutput(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    maxBuffer: 20 * 1024 * 1024
  });
  return stdout;
}

async function runGitStep(
  cwd: string,
  name: string,
  args: string[]
): Promise<VerificationStep> {
  return runCommandStep(cwd, name, "git", args);
}

async function runCommandStep(
  cwd: string,
  name: string,
  command: string,
  args: string[]
): Promise<VerificationStep> {
  try {
    await execFileAsync(command, args, {
      cwd,
      maxBuffer: 20 * 1024 * 1024
    });
    return { name, status: "passed", message: null };
  } catch (error) {
    return {
      name,
      status: "failed",
      message: error instanceof Error ? redactSecrets(error.message) : "Command failed"
    };
  }
}

async function shouldRunPnpmTest(cwd: string): Promise<boolean> {
  try {
    const [packageJsonRaw, lockfile] = await Promise.all([
      readFile(join(cwd, "package.json"), "utf8"),
      readFile(join(cwd, "pnpm-lock.yaml"), "utf8").catch(() => null)
    ]);
    const packageJson = JSON.parse(packageJsonRaw) as {
      scripts?: Record<string, string>;
    };
    return Boolean(lockfile && packageJson.scripts?.test);
  } catch {
    return false;
  }
}

function parseOpenCodeOutput(stdout: string): ParsedOpenCodeOutput {
  try {
    const lines = stdout.split("\n").filter((l) => l.trim().startsWith("{"));
    let explanation = "OpenCode generated a patch suggestion.";
    let confidence: number | null = null;
    const knownLimitations: string[] = [];

    for (const line of lines) {
      try {
        const obj = JSON.parse(line) as Record<string, unknown>;
        if (obj.part && typeof obj.part === "object") {
          const part = obj.part as Record<string, unknown>;
          if (part.type === "text" && typeof part.text === "string") {
            explanation = part.text;
          }
          if (part.state && typeof part.state === "object") {
            const state = part.state as Record<string, unknown>;
            if (typeof state.output === "string" && state.output.trim()) {
              explanation = state.output.trim();
            }
          }
        }
      } catch {
        // skip unparseable lines
      }
    }

    try {
      const legacy = JSON.parse(stdout) as Record<string, unknown>;
      if (typeof legacy.explanation === "string") explanation = legacy.explanation;
      if (typeof legacy.confidence === "number") confidence = legacy.confidence;
      if (Array.isArray(legacy.known_limitations)) {
        knownLimitations.push(
          ...(legacy.known_limitations as unknown[]).filter(
            (e): e is string => typeof e === "string"
          )
        );
      }
    } catch {
      // not legacy format, that's fine
    }

    return { explanation, confidence, knownLimitations };
  } catch {
    return {
      explanation: "OpenCode generated a patch suggestion.",
      confidence: null,
      knownLimitations: []
    };
  }
}

function splitLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function isTestPath(path: string): boolean {
  return /(^|\/)(__tests__|tests?)\//i.test(path) || /\.(test|spec)\.[cm]?[jt]sx?$/i.test(path);
}

function isForbiddenPath(path: string): boolean {
  return FORBIDDEN_PATHS.some((pattern) => pattern.test(path));
}

function hasFailed(steps: VerificationStep[]): boolean {
  return steps.some((step) => step.status === "failed");
}

function firstFailureMessage(steps: VerificationStep[]): string {
  return steps.find((step) => step.status === "failed")?.message ?? "Verification failed";
}
