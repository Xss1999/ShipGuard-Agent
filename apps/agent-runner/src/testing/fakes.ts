import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  GitHubWorkspaceClient,
  OpenCodeAdapter,
  OpenCodeRunResult
} from "../ports";

const execFileAsync = promisify(execFile);

export class FakeGitHubWorkspaceClient implements GitHubWorkspaceClient {
  constructor(private readonly root: string) {}

  async prepareWorkspace(input: {
    agentTaskId: string;
  }): Promise<{ cwd: string }> {
    const cwd = join(this.root, input.agentTaskId);
    await mkdir(cwd, { recursive: true });
    await execFileAsync("git", ["init"], { cwd });
    await execFileAsync("git", ["config", "user.email", process.env.SHIPGUARD_GIT_USER_EMAIL || "shipguard@shipguard.dev"], {
      cwd
    });
    await execFileAsync("git", ["config", "user.name", "ShipGuard"], { cwd });
    await writeFile(join(cwd, "package.json"), JSON.stringify({ scripts: {} }));
    await execFileAsync("git", ["add", "."], { cwd });
    await execFileAsync("git", ["commit", "-m", "base"], { cwd });
    return { cwd };
  }
}

export class FakeOpenCodeAdapter implements OpenCodeAdapter {
  constructor(private readonly handler: (cwd: string) => Promise<OpenCodeRunResult>) {}

  run(input: { cwd: string }): Promise<OpenCodeRunResult> {
    return this.handler(input.cwd);
  }
}
