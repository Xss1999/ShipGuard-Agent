import { Inject, Injectable, Optional } from "@nestjs/common";
import { SourceIssue } from "@shipguard/shared";
import { SourceProvider } from "./source-provider.port";
import { LinearClient } from "./linear-client";

/** 标记 Linear issue ID 前缀的常量 */
const LINEAR_ISSUE_PREFIX = "https://linear.app/";

@Injectable()
export class LinearSourceProvider implements SourceProvider {
  readonly type = "linear" as const;

  constructor(
    @Optional()
    @Inject(LinearClient)
    private readonly linearClient?: LinearClient
  ) {}

  async fetchIssue(issueIdOrUrl: string, _issueNumber: number): Promise<SourceIssue> {
    this.ensureClient();

    // repoFullName 参数在 Linear 场景下实际是 issue ID 或 URL
    const issueId = this.extractIssueId(issueIdOrUrl);

    const issue = await this.linearClient!.getIssue(issueId);

    return {
      title: issue.title ?? "",
      body: issue.description ?? null,
      labels: (issue.labels?.nodes ?? []).map((l) => l.name),
      author: issue.creator?.name ?? "",
      url: issue.url ?? "",
      created_at: issue.createdAt ?? "",
    };
  }

  async postComment(
    issueIdOrUrl: string,
    _issueNumber: number,
    comment: string
  ): Promise<void> {
    this.ensureClient();
    const issueId = this.extractIssueId(issueIdOrUrl);
    await this.linearClient!.postComment(issueId, comment);
  }

  /** 从 Issue ID 或 URL 中提取纯 issue ID */
  private extractIssueId(raw: string): string {
    if (raw.startsWith(LINEAR_ISSUE_PREFIX)) {
      const afterPrefix = raw.slice(LINEAR_ISSUE_PREFIX.length);
      // URL 格式: https://linear.app/team/issue/TEAM-123/...
      const parts = afterPrefix.split("/");
      // 查找包含 "-" 的部分作为 issue ID (e.g., TEAM-123)
      const issuePart = parts.find((p) => p.includes("-"));
      if (issuePart) {
        return issuePart;
      }
    }
    // 直接作为 issue ID 使用
    return raw;
  }

  private ensureClient(): void {
    if (!this.linearClient) {
      throw new Error(
        "Linear integration is not configured: set LINEAR_API_KEY environment variable"
      );
    }
  }
}
