import {
  GitHubPrContext,
  GitHubPrContextClient,
  GitHubPrContextRequest,
  toGitHubPrContextError
} from "./github-pr-context-client";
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

export class GitHubAppPrContextClient implements GitHubPrContextClient {
  private readonly appId: string;
  private readonly privateKey: string;
  private app?: OctokitApp;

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
      const app = await this.getApp();
      const octokit = await app.getInstallationOctokit(request.installationId);
      const [pullRequest, files, checkRuns, status] = await Promise.all([
        octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
          owner: request.owner,
          repo: request.repo,
          pull_number: request.pullNumber
        }),
        octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}/files", {
          owner: request.owner,
          repo: request.repo,
          pull_number: request.pullNumber,
          per_page: 100
        }),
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
          files: files.data,
          checkRuns: checkRuns.data.check_runs,
          commitStatuses: status.data.statuses
        }),
        codeowners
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
