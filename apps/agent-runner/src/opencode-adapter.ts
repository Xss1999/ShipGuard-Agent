import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { OpenCodeAdapter, OpenCodeRunResult } from "./ports";

const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;

export class OpenCodeCliAdapter implements OpenCodeAdapter {
  constructor(
    private readonly command = process.env.OPENCODE_COMMAND ?? "opencode",
    private readonly agentName = process.env.OPENCODE_AGENT_NAME ?? "shipguard-patch",
    private readonly model = process.env.OPENCODE_MODEL,
    private readonly timeoutMs = Number(process.env.OPENCODE_MAX_RUNTIME_SECONDS ?? 900) * 1000
  ) {}

  async run(input: {
    cwd: string;
    prompt?: string;
    env?: Record<string, string>;
  }): Promise<OpenCodeRunResult> {
    const args = [
      "run",
      "--format",
      "json",
      "--agent",
      this.agentName,
      ...(this.model ? ["--model", this.model] : []),
      input.prompt ?? ""
    ];
    const started = Date.now();

    return new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      let settled = false;
      let forceKillTimer: NodeJS.Timeout | undefined;

      const child = spawn(this.command, args, {
        cwd: input.cwd,
        detached: process.platform !== "win32",
        env: input.env as NodeJS.ProcessEnv | undefined,
        stdio: ["ignore", "pipe", "pipe"]
      });

      const finish = (result: OpenCodeRunResult): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeout);
        if (forceKillTimer) {
          clearTimeout(forceKillTimer);
        }
        resolve(result);
      };

      const timeout = setTimeout(() => {
        timedOut = true;
        stderr = appendOutput(
          stderr,
          `\nOpenCode timed out after ${Math.round(this.timeoutMs / 1000)} seconds.`
        );
        const processTree = collectProcessTree(child.pid);
        terminateProcessTree(processTree);
        forceKillTimer = setTimeout(() => {
          terminateProcessTree(processTree, "SIGKILL");
        }, 5_000);
      }, this.timeoutMs);

      child.stdout?.on("data", (chunk: Buffer) => {
        stdout = appendOutput(stdout, chunk.toString("utf8"));
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr = appendOutput(stderr, chunk.toString("utf8"));
      });
      child.on("error", (error) => {
        finish({
          exitCode: 1,
          stdout,
          stderr: appendOutput(stderr, error.message),
          durationMs: Date.now() - started
        });
      });
      child.on("close", (code) => {
        finish({
          exitCode: timedOut ? null : code,
          stdout,
          stderr,
          durationMs: Date.now() - started
        });
      });
    });
  }
}

function appendOutput(current: string, next: string): string {
  const combined = current + next;
  if (Buffer.byteLength(combined, "utf8") <= MAX_OUTPUT_BYTES) {
    return combined;
  }
  return combined.slice(-MAX_OUTPUT_BYTES);
}

function terminateProcessTree(
  pids: number[],
  signal: NodeJS.Signals = "SIGTERM"
): void {
  if (pids.length === 0) {
    return;
  }
  const [rootPid] = pids;
  try {
    if (process.platform === "win32") {
      process.kill(rootPid, signal);
      return;
    }
    process.kill(-rootPid, signal);
  } catch {
    // Fall through to explicit descendant termination.
  }
  for (const pid of [...pids].reverse()) {
    try {
      process.kill(pid, signal);
    } catch {
      // Process already exited.
    }
  }
}

function collectProcessTree(pid: number | undefined): number[] {
  if (!pid) {
    return [];
  }
  if (process.platform === "win32") {
    return [pid];
  }
  const seen = new Set<number>();
  const collect = (currentPid: number): void => {
    if (seen.has(currentPid)) {
      return;
    }
    seen.add(currentPid);
    for (const childPid of readChildPids(currentPid)) {
      collect(childPid);
    }
  };
  collect(pid);
  return [...seen];
}

function readChildPids(pid: number): number[] {
  try {
    return readFileSync(`/proc/${pid}/task/${pid}/children`, "utf8")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0);
  } catch {
    return [];
  }
}
