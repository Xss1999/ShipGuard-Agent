import { GITHUB_PROVIDER } from "@shipguard/shared";
import { joinStableId, stableId } from "../ids";
import {
  AnalysisJobRecord,
  InstallationSyncInput,
  PullRequestSyncInput,
  RepositoryRecord
} from "../persistence/shipguard-store.port";

interface GitHubAccount {
  login: string;
  type?: string;
}

interface GitHubRepositoryPayload {
  id: number;
  full_name: string;
  name: string;
  owner: GitHubAccount;
  default_branch?: string;
  language?: string | null;
}

interface GitHubInstallationPayload {
  id: number;
  account?: GitHubAccount;
  permissions?: Record<string, unknown>;
  repository_selection?: string;
}

interface InstallationCreatedPayload {
  action: string;
  installation: GitHubInstallationPayload;
  repositories?: GitHubRepositoryPayload[];
}

interface PullRequestPayload {
  action: string;
  installation?: GitHubInstallationPayload;
  repository: GitHubRepositoryPayload;
  pull_request: {
    id: number;
    number: number;
    title: string;
    body?: string | null;
    user?: { login: string };
    state: string;
    base: { ref: string; sha?: string };
    head: { ref: string; sha?: string };
    changed_files?: number;
    additions?: number;
    deletions?: number;
    created_at?: string;
    updated_at?: string;
    closed_at?: string | null;
    merged_at?: string | null;
  };
}

export function mapInstallationCreatedPayload(
  payload: InstallationCreatedPayload
): InstallationSyncInput {
  const accountLogin = payload.installation.account?.login ?? "unknown";
  const accountType = payload.installation.account?.type ?? "Organization";
  const organizationId = stableId("org", accountLogin);
  const installationId = stableId("inst", payload.installation.id);

  return {
    organization: {
      id: organizationId,
      name: accountLogin,
      slug: accountLogin.toLowerCase()
    },
    installation: {
      id: installationId,
      organizationId,
      providerInstallationId: payload.installation.id,
      accountLogin,
      accountType,
      permissions: payload.installation.permissions ?? {},
      repositorySelection: payload.installation.repository_selection ?? null
    },
    repositories: (payload.repositories ?? []).map((repository) =>
      mapRepository(repository, organizationId, installationId)
    )
  };
}

export function mapPullRequestPayload(
  payload: PullRequestPayload
): PullRequestSyncInput {
  const owner = payload.repository.owner.login;
  const organizationId = stableId("org", owner);
  const installationId = payload.installation
    ? stableId("inst", payload.installation.id)
    : null;
  const repository = mapRepository(
    payload.repository,
    organizationId,
    installationId
  );
  const pullRequestId = joinStableId("pr", [
    repository.id,
    payload.pull_request.number
  ]);
  const headSha = payload.pull_request.head.sha ?? null;
  const analysisJob: AnalysisJobRecord = {
    id: joinStableId("job", [pullRequestId, headSha ?? "unknown"]),
    organizationId,
    repositoryId: repository.id,
    pullRequestId,
    triggerType: "webhook",
    triggerRef: payload.action,
    mode: "full",
    status: "queued",
    priority: 100,
    headSha,
    retryCount: 0
  };

  return {
    organization: {
      id: organizationId,
      name: owner,
      slug: owner.toLowerCase()
    },
    installationId,
    repository,
    pullRequest: {
      id: pullRequestId,
      organizationId,
      repositoryId: repository.id,
      provider: GITHUB_PROVIDER,
      providerPrId: payload.pull_request.id,
      number: payload.pull_request.number,
      title: payload.pull_request.title,
      description: payload.pull_request.body ?? null,
      authorLogin: payload.pull_request.user?.login ?? null,
      state: payload.pull_request.state,
      baseBranch: payload.pull_request.base.ref,
      headBranch: payload.pull_request.head.ref,
      baseSha: payload.pull_request.base.sha ?? null,
      headSha,
      changedFilesCount: payload.pull_request.changed_files ?? null,
      additions: payload.pull_request.additions ?? null,
      deletions: payload.pull_request.deletions ?? null,
      openedAt: payload.pull_request.created_at
        ? new Date(payload.pull_request.created_at)
        : null,
      closedAt: payload.pull_request.closed_at
        ? new Date(payload.pull_request.closed_at)
        : null,
      mergedAt: payload.pull_request.merged_at
        ? new Date(payload.pull_request.merged_at)
        : null
    },
    analysisJob
  };
}

export function mapPullRequestInstallationPayload(
  payload: PullRequestPayload
): InstallationSyncInput | null {
  if (!payload.installation) {
    return null;
  }

  const accountLogin = payload.repository.owner.login;
  const accountType = payload.repository.owner.type ?? "Organization";
  const organizationId = stableId("org", accountLogin);
  const installationId = stableId("inst", payload.installation.id);

  return {
    organization: {
      id: organizationId,
      name: accountLogin,
      slug: accountLogin.toLowerCase()
    },
    installation: {
      id: installationId,
      organizationId,
      providerInstallationId: payload.installation.id,
      accountLogin,
      accountType,
      permissions: payload.installation.permissions ?? {},
      repositorySelection: payload.installation.repository_selection ?? null
    },
    repositories: [mapRepository(payload.repository, organizationId, installationId)]
  };
}

function mapRepository(
  repository: GitHubRepositoryPayload,
  organizationId: string,
  installationId?: string | null
): RepositoryRecord {
  return {
    id: stableId("repo", repository.id),
    organizationId,
    githubInstallationId: installationId ?? null,
    provider: GITHUB_PROVIDER,
    providerRepoId: repository.id,
    owner: repository.owner.login,
    name: repository.name,
    fullName: repository.full_name,
    defaultBranch: repository.default_branch ?? "main",
    primaryLanguage: repository.language ?? null,
    isActive: true
  };
}

interface IssuePayload {
  action: string;
  installation?: GitHubInstallationPayload;
  repository: GitHubRepositoryPayload;
  issue: {
    id: number;
    number: number;
    title: string;
    body?: string | null;
    user?: { login: string };
    state: string;
    html_url: string;
    labels?: Array<{ name: string }>;
    created_at?: string;
    updated_at?: string;
  };
}

export interface IssueMappedResult {
  organization: { id: string; name: string; slug: string };
  repository: RepositoryRecord;
  installationId: string | null;
  issue: {
    id: number;
    number: number;
    title: string;
    body: string | null;
    authorLogin: string | null;
    state: string;
    htmlUrl: string;
    labels: string[];
  };
}

export function mapIssuePayload(payload: IssuePayload): IssueMappedResult | null {
  if (!payload.installation) return null;

  const owner = payload.repository.owner.login;
  const organizationId = stableId("org", owner);
  const installationId = payload.installation
    ? stableId("inst", payload.installation.id)
    : null;
  const repository = mapRepository(
    payload.repository,
    organizationId,
    installationId
  );

  return {
    organization: {
      id: organizationId,
      name: owner,
      slug: owner.toLowerCase()
    },
    repository,
    installationId,
    issue: {
      id: payload.issue.id,
      number: payload.issue.number,
      title: payload.issue.title,
      body: payload.issue.body ?? null,
      authorLogin: payload.issue.user?.login ?? null,
      state: payload.issue.state,
      htmlUrl: payload.issue.html_url,
      labels: (payload.issue.labels ?? []).map((l) => l.name)
    }
  };
}
