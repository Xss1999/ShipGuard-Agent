import { execFile } from "node:child_process";
import { chmod, cp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { GitHubWorkspaceClient } from "./ports";

const execFileAsync = promisify(execFile);
const dynamicImport = new Function(
  "specifier",
  "return import(specifier)"
) as (specifier: string) => Promise<{ App: any }>;

export class GitHubAppWorkspaceClient implements GitHubWorkspaceClient {
  private app?: any;

  constructor(
    private readonly sandboxRoot: string,
    private readonly localRepositoryRoot = process.env.AGENT_LOCAL_REPOSITORY_ROOT
  ) {}

  async prepareWorkspace(input: {
    agentTaskId: string;
    repositoryFullName?: string;
    headSha?: string | null;
    providerInstallationId?: number | null;
  }): Promise<{ cwd: string }> {
    if (!input.repositoryFullName) {
      throw new Error("repositoryFullName is required to prepare sandbox");
    }

    const cwd = join(this.sandboxRoot, input.agentTaskId);
    await rm(cwd, { recursive: true, force: true });
    await mkdir(cwd, { recursive: true });

    // 优先使用本地仓库副本 — 不需要 GitHub 网络访问和 installation token
    if (this.localRepositoryRoot) {
      const localRepositoryPath = join(
        this.localRepositoryRoot,
        ...input.repositoryFullName.split("/")
      );
      if (await directoryExists(localRepositoryPath)) {
        await copyLocalRepository(localRepositoryPath, cwd);
        return { cwd };
      }
    }

    // 本地副本不可用，需要 git clone — 此时才需要 installationId
    if (!input.providerInstallationId) {
      throw new Error("providerInstallationId is required when no local repository is available");
    }

    const token = await this.getInstallationToken(input.providerInstallationId);
    const gitEnv: Record<string, string> = {
      ...process.env as Record<string, string>,
      GIT_TERMINAL_PROMPT: "0",
      GITHUB_TOKEN: token
    };

    await cloneWithToken(cwd, input.repositoryFullName, token, gitEnv);

    if (input.headSha) {
      const askPassPath = await writeAskPass(cwd, token);
      try {
        await execFileAsync("git", ["fetch", "origin", input.headSha, "--depth", "1"], {
          cwd,
          env: { ...gitEnv, GIT_ASKPASS: askPassPath },
          maxBuffer: 20 * 1024 * 1024
        });
      } finally {
        await rm(askPassPath, { force: true });
      }
      await execFileAsync("git", ["checkout", "--detach", input.headSha], {
        cwd,
        maxBuffer: 20 * 1024 * 1024
      });
    }

    return { cwd };
  }

  private async getInstallationToken(installationId: number): Promise<string> {
    const app = await this.getApp();
    const octokit = await app.getInstallationOctokit(installationId);
    if (typeof octokit.auth === "function") {
      const authResult = await octokit.auth({ type: "installation" });
      if (authResult?.token) {
        return authResult.token;
      }
    }
    const response = await app.octokit.request(
      "POST /app/installations/{installation_id}/access_tokens",
      {
        installation_id: installationId
      }
    );
    return response.data.token;
  }

  private async getApp(): Promise<any> {
    if (!this.app) {
      const appId = process.env.GITHUB_APP_ID;
      const privateKey = process.env.GITHUB_PRIVATE_KEY?.replace(/\\n/g, "\n");
      if (!appId || !privateKey) {
        throw new Error("GITHUB_APP_ID and GITHUB_PRIVATE_KEY are required");
      }
      const { App } = await dynamicImport("@octokit/app");
      this.app = new App({ appId, privateKey });
    }
    return this.app;
  }
}

async function writeAskPass(cwd: string, token: string): Promise<string> {
  const askPassPath = `${cwd}.git-askpass.sh`;
  await writeFile(
    askPassPath,
    [
      "#!/bin/sh",
      "case \"$1\" in",
      "*Username*) echo x-access-token ;;",
      "*) echo \"$GITHUB_TOKEN\" ;;",
      "esac",
      ""
    ].join("\n"),
    "utf8"
  );
  await chmod(askPassPath, 0o700);
  return askPassPath;
}

async function cloneWithToken(
  cwd: string,
  repositoryFullName: string,
  token: string,
  gitEnv: Record<string, string>
): Promise<void> {
  const askPassPath = await writeAskPass(cwd, token);
  try {
    await execFileAsync(
      "git",
      ["clone", "--no-tags", "--depth", "1", `https://github.com/${repositoryFullName}.git`, "."],
      { cwd, env: { ...gitEnv, GIT_ASKPASS: askPassPath }, maxBuffer: 20 * 1024 * 1024 }
    );
  } catch {
    await rm(askPassPath, { force: true });
    await execFileAsync(
      "git",
      ["clone", "--no-tags", `https://x-access-token:${token}@github.com/${repositoryFullName}.git`, "."],
      { cwd, env: gitEnv, maxBuffer: 20 * 1024 * 1024 }
    );
  } finally {
    await rm(askPassPath, { force: true });
  }
}

async function copyLocalRepository(source: string, cwd: string): Promise<void> {
  await cp(source, cwd, {
    recursive: true,
    filter: (path) =>
      !/(^|[\\/])(\.git|node_modules|dist|\.next|\.test-dist)([\\/]|$)/.test(path)
  });
  await execFileAsync("git", ["init"], { cwd });
  await execFileAsync("git", ["config", "user.email", process.env.SHIPGUARD_GIT_USER_EMAIL || "shipguard@shipguard.dev"], {
    cwd
  });
  await execFileAsync("git", ["config", "user.name", "ShipGuard"], { cwd });
  await execFileAsync("git", ["add", "."], { cwd });
  await execFileAsync("git", ["commit", "-m", "shipguard sandbox base"], { cwd });
}

async function directoryExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}
