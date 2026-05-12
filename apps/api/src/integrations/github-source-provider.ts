import { Injectable } from "@nestjs/common";
import { SourceIssue } from "@shipguard/shared";
import { SourceProvider } from "./source-provider.port";
import { ShipGuardStore } from "../persistence/shipguard-store.port";

@Injectable()
export class GitHubSourceProvider implements SourceProvider {
  readonly type = "github" as const;

  constructor() {}

  async fetchIssue(repoFullName: string, issueNumber: number): Promise<SourceIssue> {
    const token = process.env.GITHUB_APP_PRIVATE_KEY;
    const response = await fetch(
      `https://api.github.com/repos/${repoFullName}/issues/${issueNumber}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      }
    );
    if (!response.ok) {
      throw new Error(`GitHub API error: ${response.status} ${response.statusText}`);
    }
    const data = await response.json() as any;
    return {
      title: data.title ?? "",
      body: data.body ?? null,
      labels: (data.labels ?? []).map((l: any) => typeof l === "string" ? l : l.name),
      url: data.html_url ?? "",
      author: data.user?.login ?? "",
      created_at: data.created_at ?? ""
    };
  }
}
