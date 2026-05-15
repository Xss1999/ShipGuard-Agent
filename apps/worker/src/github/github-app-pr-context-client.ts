import {
  GitHubPrContext,
  GitHubPrContextClient,
  GitHubPrContextRequest,
  GitHubCompareCommitsInput,
  GitHubCompareCommitsResult,
  toGitHubPrContextError
} from "./github-pr-context-client";
import { logger } from "../structured-logger";
import { parseCodeowners } from "./codeowners-parser";

type OctokitApp = {
  getInstallationOctokit(installationId: number): Promise<{
    request: (route: string, parameters: Record<string, unknown>) => Promise<any>;
  }>;
};

type OctokitAppConstructor = new (options: {
  appId: string;
  privateKey: string;
}) => OctokitApp;

const dynamicImport = new Function(
  "specifier",
  "return import(specifier)"
) as (specifier: string) => Promise<{ App: OctokitAppConstructor }>;

interface GitHubPullRequestLike {
  id?: number;
  number?: number;
  title?: string;
  body?: string | null;
  state?: string;
  user?: { login?: string };
  base?: { ref?: string; sha?: string };
  head?: { ref?: string; sha?: string };
}

interface GitHubFileLike {
  filename: string;
  status?: string;
  additions?: number;
  deletions?: number;
  changes?: number;
  patch?: string;
  sha?: string | null;
  previous_filename?: string;
}

interface GitHubCheckRunLike {
  id?: number;
  name?: string;
  status?: string;
  conclusion?: string | null;
  html_url?: string | null;
}

interface GitHubCommitStatusLike {
  id?: number;
  context?: string;
  state?: string;
  target_url?: string | null;
  description?: string | null;
}

export interface GitHubContextResponses {
  pullRequest: GitHubPullRequestLike;
  files: GitHubFileLike[];
  checkRuns: GitHubCheckRunLike[];
  commitStatuses: GitHubCommitStatusLike[];
}

/**
 * 分页获取 GitHub API 的全部数据。
 * 持续按 page 参数递增获取，直到返回的数组为空或少于 per_page。
 */
async function fetchAllPages(
  octokit: { request: (route: string, parameters: Record<string, unknown>) => Promise<any> },
  route: string,
  baseParams: Record<string, unknown>
): Promise<Record<string, unknown>[]> {
  const perPage = (baseParams.per_page as number) ?? 100;
  const allItems: Record<string, unknown>[] = [];
  let page = 1;

  while (true) {
    const resp = await octokit.request(route, {
      ...baseParams,
      page,
    });

    const items: unknown[] = Array.isArray(resp.data) ? resp.data : [];
    if (items.length === 0) {
      break;
    }

    allItems.push(...(items as Record<string, unknown>[]));

    // 少于 perPage 说明已是最后一页
    if (items.length < perPage) {
      break;
    }

    page++;
  }

  return allItems;
}

export class GitHubAppPrContextClient implements GitHubPrContextClient {
  private readonly appId: string;
  private readonly privateKey: string;
  private app?: OctokitApp;
  private lastInstallationId?: number;

  constructor() {
    const appId = process.env.GITHUB_APP_ID;
    const privateKey = process.env.GITHUB_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (!appId || !privateKey) {
      throw new Error("GITHUB_APP_ID and GITHUB_PRIVATE_KEY are required");
    }

    this.appId = appId;
    this.privateKey = privateKey;
  }

  async fetchPullRequestContext(
    request: GitHubPrContextRequest
  ): Promise<GitHubPrContext> {
    try {
      this.lastInstallationId = request.installationId;
      const app = await this.getApp();
      const octokit = await app.getInstallationOctokit(request.installationId);
      const [pullRequest, files, checkRuns, status] = await Promise.all([
        octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
          owner: request.owner,
          repo: request.repo,
          pull_number: request.pullNumber
        }),
        fetchAllPages(
          octokit,
          "GET /repos/{owner}/{repo}/pulls/{pull_number}/files",
          {
            owner: request.owner,
            repo: request.repo,
            pull_number: request.pullNumber,
            per_page: 100
          }
        ),
        octokit.request("GET /repos/{owner}/{repo}/commits/{ref}/check-runs", {
          owner: request.owner,
          repo: request.repo,
          ref: request.headSha ?? "HEAD",
          per_page: 100
        }),
        octokit.request("GET /repos/{owner}/{repo}/commits/{ref}/status", {
          owner: request.owner,
          repo: request.repo,
          ref: request.headSha ?? "HEAD"
        })
      ]);

      let codeowners: import("@shipguard/shared").CodeownersRuleDto[] | null = null;
      try {
        codeowners = await this.fetchCodeowners(octokit, request.owner, request.repo);
      } catch {
      }

      return {
        ...mapGitHubContextResponses({
          pullRequest: pullRequest.data,
          files: files as unknown as GitHubFileLike[],
          checkRuns: checkRuns.data.check_runs,
          commitStatuses: status.data.statuses
        }),
        codeowners
      };
    } catch (error) {
      throw toGitHubPrContextError(error);
    }
  }

  async fetchShipguardYaml(owner: string, repo: string, ref: string): Promise<string | null> {
    try {
      const octokit = await this.getOctokit();
      const response = await octokit.request("GET /repos/{owner}/{repo}/contents/.shipguard.yaml", {
        owner,
        repo,
        ref,
        headers: { accept: "application/vnd.github.v3.raw" },
      });
      return typeof response.data === "string" ? response.data : null;
    } catch (err: any) {
      if (err?.status === 404) return null;
      logger.warn("GitHubAppPrContextClient", "Failed to fetch .shipguard.yaml", { error: err?.message ?? String(err) });
      return null;
    }
  }

  async fetchCompareCommits(input: GitHubCompareCommitsInput): Promise<GitHubCompareCommitsResult> {
    try {
      this.lastInstallationId = input.installationId;
      const app = await this.getApp();
      const octokit = await app.getInstallationOctokit(input.installationId);
      const response = await octokit.request(
        "GET /repos/{owner}/{repo}/compare/{basehead}",
        {
          owner: input.owner,
          repo: input.repo,
          basehead: `${input.baseSha}...${input.headSha}`
        }
      );
      const fileList = Array.isArray(response.data?.files) ? response.data.files : [];
      return {
        files: fileList.map((f: any) => ({
          filename: f.filename ?? "",
          status: f.status ?? "unknown",
          additions: f.additions ?? 0,
          deletions: f.deletions ?? 0
        }))
      };
    } catch (error) {
      throw toGitHubPrContextError(error);
    }
  }

  private async getApp(): Promise<OctokitApp> {
    if (!this.app) {
      const { App } = await dynamicImport("@octokit/app");
      this.app = new App({
        appId: this.appId,
        privateKey: this.privateKey
      });
    }
    return this.app;
  }

  private async getOctokit(): Promise<{
    request: (route: string, parameters: Record<string, unknown>) => Promise<any>;
  }> {
    if (!this.lastInstallationId) {
      throw new Error("No installation context available for fetchShipguardYaml");
    }
    const app = await this.getApp();
    return app.getInstallationOctokit(this.lastInstallationId);
  }

  private async fetchCodeowners(
    octokit: { request: (route: string, parameters: Record<string, unknown>) => Promise<any> },
    owner: string,
    repo: string
  ): Promise<import("@shipguard/shared").CodeownersRuleDto[] | null> {
    const paths = [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"];
    for (const path of paths) {
      try {
        const resp = await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", {
          owner,
          repo,
          path
        });
        if (resp.data?.content) {
          const content = Buffer.from(resp.data.content, "base64").toString("utf-8");
          const rules = parseCodeowners(content);
          return rules.length > 0 ? rules : null;
        }
      } catch (e: any) {
        if (e?.status === 404) continue;
      }
    }
    return null;
  }
}

export function mapGitHubContextResponses(
  responses: GitHubContextResponses
): GitHubPrContext {
  const changedFiles = responses.files.map((file) => ({
    path: file.filename,
    status: file.status ?? "unknown",
    additions: file.additions ?? 0,
    deletions: file.deletions ?? 0,
    changes: file.changes ?? 0,
    sha: file.sha ?? null,
    previous_path: file.previous_filename ?? null,
    patch_present: Boolean(file.patch)
  }));
  const diffChunks = responses.files
    .filter((file) => Boolean(file.patch))
    .map((file) => ({
      file_path: file.filename,
      patch: file.patch,
      additions: file.additions ?? 0,
      deletions: file.deletions ?? 0
    }));
  const unverifiedAreas = responses.files
    .filter((file) => !file.patch)
    .map((file) => ({
      type: "missing_patch",
      file_path: file.filename,
      reason: "GitHub did not provide a text patch for this file"
    }));

  return {
    prMetadata: {
      id: responses.pullRequest.id ?? null,
      number: responses.pullRequest.number ?? null,
      title: responses.pullRequest.title ?? "",
      description: responses.pullRequest.body ?? null,
      author: responses.pullRequest.user?.login ?? null,
      state: responses.pullRequest.state ?? "unknown",
      base_branch: responses.pullRequest.base?.ref ?? null,
      base_sha: responses.pullRequest.base?.sha ?? null,
      head_branch: responses.pullRequest.head?.ref ?? null,
      head_sha: responses.pullRequest.head?.sha ?? null
    },
    changedFiles,
    diffChunks,
    checkRuns: responses.checkRuns.map((checkRun) => ({
      id: checkRun.id ?? null,
      name: checkRun.name ?? "",
      status: checkRun.status ?? "unknown",
      conclusion: checkRun.conclusion ?? null,
      url: checkRun.html_url ?? null
    })),
    commitStatuses: responses.commitStatuses.map((status) => ({
      id: status.id ?? null,
      context: status.context ?? "",
      state: status.state ?? "unknown",
      target_url: status.target_url ?? null,
      description: status.description ?? null
    })),
    unverifiedAreas,
    fetchErrors: [],
    codeowners: null
  };
}
