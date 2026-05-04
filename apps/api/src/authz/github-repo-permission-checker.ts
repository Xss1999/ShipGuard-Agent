export const GITHUB_REPO_PERMISSION_CHECKER = Symbol(
  "GITHUB_REPO_PERMISSION_CHECKER"
);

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

export interface GithubRepoPermissionInput {
  installationId: number;
  owner: string;
  repo: string;
  githubLogin: string;
}

export interface RepositoryPermissionDecision {
  allowed: boolean;
  permission: string;
  roleName: string;
}

export interface GithubRepoPermissionChecker {
  getPermission(
    input: GithubRepoPermissionInput
  ): Promise<RepositoryPermissionDecision>;
}

export class GitHubAppRepoPermissionChecker
  implements GithubRepoPermissionChecker
{
  private app?: OctokitApp;

  async getPermission(
    input: GithubRepoPermissionInput
  ): Promise<RepositoryPermissionDecision> {
    try {
      const app = await this.getApp();
      const octokit = await app.getInstallationOctokit(input.installationId);
      const response = await octokit.request(
        "GET /repos/{owner}/{repo}/collaborators/{username}/permission",
        {
          owner: input.owner,
          repo: input.repo,
          username: input.githubLogin
        }
      );
      return toRepositoryPermissionDecision(response.data);
    } catch (error) {
      const denied = mapGithubPermissionError(error);
      if (denied) {
        return denied;
      }
      throw error;
    }
  }

  private async getApp(): Promise<OctokitApp> {
    if (this.app) {
      return this.app;
    }
    const appId = process.env.GITHUB_APP_ID;
    const privateKey = process.env.GITHUB_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (!appId || !privateKey) {
      throw new Error("GITHUB_APP_ID and GITHUB_PRIVATE_KEY are required");
    }

    const { App } = await dynamicImport("@octokit/app");
    this.app = new App({
      appId,
      privateKey
    });
    return this.app;
  }
}

export function toRepositoryPermissionDecision(
  response: Record<string, unknown>
): RepositoryPermissionDecision {
  const permission = stringValue(response.permission, "none");
  const roleName = stringValue(response.role_name, permission);
  return {
    allowed:
      isAllowedRepositoryPermission(permission) ||
      isAllowedRepositoryPermission(roleName),
    permission,
    roleName
  };
}

export function isAllowedRepositoryPermission(permission: string): boolean {
  return ["read", "triage", "write", "maintain", "admin"].includes(permission);
}

export function mapGithubPermissionError(
  error: unknown
): RepositoryPermissionDecision | null {
  const status =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : null;

  if (status === 401 || status === 403 || status === 404) {
    return {
      allowed: false,
      permission: "none",
      roleName: "none"
    };
  }
  return null;
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : fallback;
}
