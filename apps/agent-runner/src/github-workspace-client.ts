import { execFile } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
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

  constructor(private readonly sandboxRoot: string) {}

  async prepareWorkspace(input: {
    agentTaskId: string;
    repositoryFullName?: string;
    headSha?: string | null;
    providerInstallationId?: number | null;
  }): Promise<{ cwd: string }> {
    if (!input.repositoryFullName) {
      throw new Error("repositoryFullName is required to prepare sandbox");
    }
    if (!input.providerInstallationId) {
      throw new Error("providerInstallationId is required to prepare sandbox");
    }

    const cwd = join(this.sandboxRoot, input.agentTaskId);
    await rm(cwd, { recursive: true, force: true });
    await mkdir(cwd, { recursive: true });

    const token = await this.getInstallationToken(input.providerInstallationId);
    const cloneUrl = `https://x-access-token:${token}@github.com/${input.repositoryFullName}.git`;
    await execFileAsync("git", ["clone", "--no-tags", "--depth", "1", cloneUrl, "."], {
      cwd,
      maxBuffer: 20 * 1024 * 1024
    });
    if (input.headSha) {
      await execFileAsync("git", ["fetch", "origin", input.headSha, "--depth", "1"], {
        cwd,
        maxBuffer: 20 * 1024 * 1024
      });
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
