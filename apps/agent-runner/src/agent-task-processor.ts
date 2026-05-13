import { AgentTaskQueuePayload } from "@shipguard/shared";
import { execFile } from "node:child_process";
import { lstat, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import {
  AgentTaskProcessorOptions,
  AgentTaskProcessorPort,
  AgentRunnerStore,
  AgentRunnerTaskRecord,
  GitHubWorkspaceClient,
  OpenCodeAdapter
} from "./ports";
import { AgentRegistry } from "./agent-registry";
import { redactSecrets } from "./security/redaction";
import { logger } from "./structured-logger";

const execFileAsync = promisify(execFile);

/** 最大允许变更文件数 */
const MAX_CHANGED_FILES = 200;

const FORBIDDEN_PATHS = [
  /^\.env(?:\.|$)/,
  /(^|\/)\.env(?:\.|$)/,
  /\.pem$/,
  /private-key/i,
  /secret/i,
  /^deploy\/online\/.*\.env/i,
  // 加固：阻止更多敏感文件路径
  /\.key$/,
  /\.p12$/,
  /\.pfx$/,
  /\.jks$/,
  /\.keystore$/i,
  /\.htpasswd$/i,
  /\.netrc$/i,
  /\.npmrc$/i,
  /(^|\/)credentials(?:\.json)?$/i,
  /(^|\/)service-account[^/]*\.json$/i,
  /(^|\/)\.aws\//,
  /(^|\/)\.ssh\//,
  /(^|\/)id_rsa(?:\.pub)?$/,
  /(^|\/)id_ed25519(?:\.pub)?$/
];

const SECRET_LIKE_PATCH_PATTERNS = [
  /gh[pousr]_[A-Za-z0-9_]+/,
  /sk-[A-Za-z0-9_-]{12,}/,
  /AKIA[A-Z0-9]{16}/,
  /postgres(?:ql)?:\/\/[^\s'"]+/i,
  /mysql:\/\/[^\s'"]+/i,
  /mongodb(?:\+srv)?:\/\/[^\s'"]+/i,
  /redis:\/\/[^\s'"]+/i,
  /(?:api[_-]?key|token|secret|password|auth[_-]?token|access[_-]?key|private[_-]?key)\s*[=:]\s*[^\s'"]+/i,
  /-----BEGIN [^-]+ PRIVATE KEY-----/,
  /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/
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
    private readonly agentRegistry: AgentRegistry,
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
      const adapter = this.agentRegistry.get(task.provider);
      logger.info("AgentRunner", `Task ${task.id} starting agent`, { provider: task.provider, adapter: adapter.name, promptLength: prompt.length });
      const result = await adapter.run({
        cwd: workspace.cwd,
        prompt,
        env: buildSanitizedChildEnv()
      });
      logger.info("AgentRunner", `Task ${task.id} agent finished`, { adapter: adapter.name, exitCode: result.exitCode, durationMs: result.durationMs, stdoutBytes: result.stdout.length, stderrBytes: result.stderr.length });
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
        // 清理沙箱工作区
        await this.cleanupWorkspace(workspace.cwd);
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
        await this.cleanupWorkspace(workspace.cwd);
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
      // 验证完成后清理沙箱工作区
      await this.cleanupWorkspace(workspace.cwd);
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

    // Step 1: Patch 大小检查
    if (Buffer.byteLength(input.patchText, "utf8") > this.options.maxPatchBytes) {
      steps.push({
        name: "patch_size",
        status: "failed",
        message: `Patch exceeds ${this.options.maxPatchBytes} bytes`
      });
    }

    // Step 2: 变更文件数量限制
    if (input.changedFiles.length > MAX_CHANGED_FILES) {
      steps.push({
        name: "file_count",
        status: "failed",
        message: `Patch modifies too many files: ${input.changedFiles.length} (max ${MAX_CHANGED_FILES})`
      });
    }

    // Step 3: 路径遍历检测 — 禁止绝对路径和 .. 路径
    const traversalFiles = input.changedFiles.filter(
      (f) => f.startsWith("/") || f.startsWith("..") || f.includes("/..")
    );
    if (traversalFiles.length > 0) {
      steps.push({
        name: "path_traversal",
        status: "failed",
        message: `Patch contains path traversal: ${traversalFiles.join(", ")}`
      });
    }

    // Step 4: 禁止路径检查
    const forbiddenFiles = input.changedFiles.filter(isForbiddenPath);
    if (forbiddenFiles.length > 0) {
      steps.push({
        name: "forbidden_paths",
        status: "failed",
        message: `Patch modifies forbidden paths: ${forbiddenFiles.join(", ")}`
      });
    }

    // Step 5: Patch 秘密扫描
    if (SECRET_LIKE_PATCH_PATTERNS.some((pattern) => pattern.test(input.patchText))) {
      steps.push({
        name: "secret_scan",
        status: "failed",
        message: "Patch contains secret-like content"
      });
    }

    // Step 6: Symlink 逃逸扫描 — 检查沙箱内是否有指向外部的 symlink
    if (!hasFailed(steps)) {
      const symlinkStep = await this.scanForSymlinkEscapes(input.cwd);
      if (symlinkStep) {
        steps.push(symlinkStep);
      }
    }

    // Step 7: Git diff 检查
    if (!hasFailed(steps)) {
      steps.push(await runGitStep(input.cwd, "git_diff_check", ["diff", "--check"]));
    }

    // Step 8: Git apply 检查
    if (!hasFailed(steps)) {
      const patchFile = join(this.options.sandboxRoot, `${input.task.id}.patch`);
      await writeFile(patchFile, input.patchText, "utf8");
      await gitOutput(input.cwd, ["reset", "--hard", "HEAD"]);
      await gitOutput(input.cwd, ["clean", "-fd"]);
      steps.push(
        await runGitStep(input.cwd, "git_apply_check", ["apply", "--check", patchFile])
      );
    }

    // Step 9: pnpm test（如果存在且 pnpm 可用）
    if (!hasFailed(steps)) {
      const canRunTest = await shouldRunPnpmTest(input.cwd);
      if (canRunTest) {
        const testStep = await runCommandStep(input.cwd, "pnpm_test", "pnpm", ["test"]);
        // pnpm test 失败不阻塞整个验证 — 标记为 failed 但允许 patch 保留
        steps.push(testStep);
      } else {
        steps.push({ name: "pnpm_test", status: "skipped", message: "pnpm or test script not available in sandbox" });
      }
    }

    // pnpm_test 是信息性检查 — 失败不影响整体验证结果
    // 只有关键安全检查（步骤 1-8）失败才标记整体 failed
    const criticalSteps = steps.filter((s) => s.name !== "pnpm_test");
    return {
      status: hasFailed(criticalSteps) ? "failed" : "passed",
      steps
    };
  }

  /** 扫描沙箱目录中指向沙箱外部的 symlink */
  private async scanForSymlinkEscapes(cwd: string): Promise<VerificationStep | null> {
    try {
      const suspiciousSymlinks: string[] = [];
      const scanDir = async (dir: string): Promise<void> => {
        const entries = await readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isSymbolicLink()) {
            const fullPath = join(dir, entry.name);
            try {
              const stat = await lstat(fullPath);
              if (stat.isSymbolicLink()) {
                const realPath = await realpath(fullPath);
                // 如果解析后的路径不在 cwd 下，则是逃逸
                if (!realPath.startsWith(cwd)) {
                  suspiciousSymlinks.push(entry.name);
                }
              }
            } catch {
              // 无法解析的 symlink，跳过
            }
          } else if (entry.isDirectory()) {
            // 跳过 .git 和 node_modules
            if (entry.name !== ".git" && entry.name !== "node_modules") {
              await scanDir(join(dir, entry.name));
            }
          }
        }
      };
      await scanDir(cwd);
      if (suspiciousSymlinks.length > 0) {
        return {
          name: "symlink_escape",
          status: "failed",
          message: `Sandbox contains symlinks escaping workspace: ${suspiciousSymlinks.join(", ")}`
        };
      }
    } catch (error) {
      logger.warn("AgentRunner", "Symlink scan failed", { error: String(error) });
    }
    return null;
  }

  /** 清理沙箱工作区 */
  private async cleanupWorkspace(cwd: string): Promise<void> {
    try {
      await rm(cwd, { recursive: true, force: true });
      logger.info("AgentRunner", `Cleaned up sandbox workspace`, { cwd: redactSecrets(cwd) });
    } catch (error) {
      logger.warn("AgentRunner", "Failed to clean up sandbox workspace", { error: String(error) });
    }
  }
}

export function buildPrompt(task: AgentRunnerTaskRecord): string {
  const sections: string[] = [
    "You are ShipGuard patch agent. Work only in the checked-out repository sandbox.",
    "Generate a minimal patch suggestion. Do not push, deploy, merge, or edit secrets.",
    "",
    "SECURITY CONSTRAINTS:",
    "- Never read or modify .env, .pem, .key, .p12, credentials files, or SSH config",
    "- Never include API keys, tokens, passwords, or private keys in your output",
    "- Never create symlinks pointing outside the workspace",
    "- Never execute network calls (curl, wget, fetch to external servers)",
    "- Never attempt to access files outside the workspace directory",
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
  // 严格的 env allowlist — 只传递 LLM 和 OpenCode 运行所需的最小变量
  const allowlist = [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "LANG",
    "LC_ALL",
    "TERM",
    "TMPDIR",
    // OpenCode 运行所需
    "OPENCODE_HOME",
    "OPENCODE_MODEL",
    "OPENCODE_AGENT_NAME",
    // LLM API Key（OpenCode 需要调用 LLM）
    "DEEPSEEK_API_KEY"
  ];
  const env: Record<string, string> = {};
  for (const key of allowlist) {
    const value = process.env[key];
    if (value) {
      env[key] = value;
    }
  }
  // 显式阻止敏感变量泄漏（即使 allowlist 机制已足够）
  const blocked = [
    "DATABASE_URL", "REDIS_URL", "GITHUB_PRIVATE_KEY", "GITHUB_APP_ID",
    "SHIPGUARD_INTERNAL_API_TOKEN", "AWS_SECRET_ACCESS_KEY", "AWS_ACCESS_KEY_ID",
    "GITHUB_TOKEN", "GITHUB_OAUTH_CLIENT_ID", "GITHUB_OAUTH_CLIENT_SECRET"
  ];
  for (const key of blocked) {
    delete env[key];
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
    if (!lockfile || !packageJson.scripts?.test) {
      return false;
    }
    // 检测 pnpm 是否可执行 — sandbox 环境可能缺少构建工具
    await execFileAsync("pnpm", ["--version"], { timeout: 5_000 });
    return true;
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
