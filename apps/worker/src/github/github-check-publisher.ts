import { GitHubCheckConclusion, GITHUB_CHECK_NAME } from "@shipguard/shared";
import { GithubCheckOutput } from "./github-check-renderer";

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

export interface GithubCheckPublishRequest {
  installationId: number;
  owner: string;
  repo: string;
  headSha: string;
  reportId: string;
  detailsUrl: string;
  conclusion: GitHubCheckConclusion;
  output: GithubCheckOutput;
  existingCheckRunId?: number | null;
}

export interface GithubCheckPublishResult {
  checkRunId: number;
  status: "completed";
  conclusion: GitHubCheckConclusion;
}

export interface CheckRunPayloadInput {
  owner: string;
  repo: string;
  headSha: string;
  reportId: string;
  detailsUrl: string;
  conclusion: GitHubCheckConclusion;
  output: GithubCheckOutput;
}

export interface GithubCheckPublisher {
  publish(request: GithubCheckPublishRequest): Promise<GithubCheckPublishResult>;
}

export class GitHubCheckPublishError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
    this.name = "GitHubCheckPublishError";
  }
}

export class NoopGithubCheckPublisher implements GithubCheckPublisher {
  async publish(): Promise<GithubCheckPublishResult> {
    return {
      checkRunId: 0,
      status: "completed",
      conclusion: "neutral"
    };
  }
}

export class GitHubAppCheckPublisher implements GithubCheckPublisher {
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

  async publish(
    request: GithubCheckPublishRequest
  ): Promise<GithubCheckPublishResult> {
    try {
      const app = await this.getApp();
      const octokit = await app.getInstallationOctokit(request.installationId);
      const response = request.existingCheckRunId
        ? await octokit.request(
            "PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}",
            toUpdateCheckRunRequest(request.existingCheckRunId, request)
          )
        : await octokit.request(
            "POST /repos/{owner}/{repo}/check-runs",
            toCreateCheckRunRequest(request)
          );

      return {
        checkRunId: Number(response.data.id),
        status: "completed",
        conclusion: request.conclusion
      };
    } catch (error) {
      throw mapGithubCheckPublishError(error);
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
}

export function toCreateCheckRunRequest(input: CheckRunPayloadInput) {
  return {
    owner: input.owner,
    repo: input.repo,
    name: GITHUB_CHECK_NAME,
    head_sha: input.headSha,
    details_url: input.detailsUrl,
    external_id: input.reportId,
    status: "completed",
    conclusion: input.conclusion,
    output: input.output
  };
}

export function toUpdateCheckRunRequest(
  checkRunId: number,
  input: CheckRunPayloadInput
) {
  return {
    owner: input.owner,
    repo: input.repo,
    check_run_id: checkRunId,
    details_url: input.detailsUrl,
    external_id: input.reportId,
    status: "completed",
    conclusion: input.conclusion,
    output: input.output
  };
}

export function mapGithubCheckPublishError(
  error: unknown
): GitHubCheckPublishError {
  if (error instanceof GitHubCheckPublishError) {
    return error;
  }

  const status =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : null;
  const message =
    error instanceof Error ? error.message : "GitHub Check publish failed";

  if (status === 429 || (status !== null && status >= 500)) {
    return new GitHubCheckPublishError(
      "github_check_retryable_error",
      message,
      true
    );
  }

  if (status === 401 || status === 403) {
    return new GitHubCheckPublishError("github_check_forbidden", message, false);
  }

  if (status === 404) {
    return new GitHubCheckPublishError("github_check_not_found", message, false);
  }

  if (status !== null) {
    return new GitHubCheckPublishError(
      "github_check_provider_error",
      message,
      false
    );
  }

  return new GitHubCheckPublishError("github_check_network_error", message, true);
}
