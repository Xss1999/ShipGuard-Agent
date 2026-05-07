import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { OpenCodeAdapter, OpenCodeRunResult } from "./ports";

const execFileAsync = promisify(execFile);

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
    try {
      const { stdout, stderr } = await execFileAsync(this.command, args, {
        cwd: input.cwd,
        env: input.env as NodeJS.ProcessEnv | undefined,
        encoding: "utf8",
        timeout: this.timeoutMs,
        maxBuffer: 20 * 1024 * 1024
      });
      return {
        exitCode: 0,
        stdout,
        stderr,
        durationMs: Date.now() - started
      };
    } catch (error: any) {
      return {
        exitCode:
          typeof error?.code === "number"
            ? error.code
            : error?.killed
              ? null
              : 1,
        stdout: typeof error?.stdout === "string" ? error.stdout : "",
        stderr:
          typeof error?.stderr === "string"
            ? error.stderr
            : error instanceof Error
              ? error.message
              : "OpenCode failed",
        durationMs: Date.now() - started
      };
    }
  }
}
