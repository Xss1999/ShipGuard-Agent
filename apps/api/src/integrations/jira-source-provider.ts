import { Injectable } from "@nestjs/common";
import { SourceIssue } from "@shipguard/shared";
import { SourceProvider } from "./source-provider.port";
import { JiraClient, extractADFText } from "./jira-client";

@Injectable()
export class JiraSourceProvider implements SourceProvider {
  readonly type = "jira" as const;

  constructor(private readonly jiraClient: JiraClient) {}

  /**
   * 从 Jira 获取 issue 并映射为 SourceIssue
   *
   * 参数说明：
   * - `repoFullName` 被重新定义为 Jira project key（或 project key 前缀）
   *   例如 "PROJ" — 最终会组装成 `{repoFullName}-{issueNumber}` 格式的 issue key
   * - `issueNumber` 即 issue 编号，例如 123 → 最终 issue key "PROJ-123"
   */
  async fetchIssue(
    repoFullName: string,
    issueNumber: number
  ): Promise<SourceIssue> {
    const issueKey = `${repoFullName}-${issueNumber}`;
    const issue = await this.jiraClient.getIssue(issueKey);
    return this.mapToSourceIssue(issue);
  }

  /** 向 Jira issue 发布评论 */
  async postComment(
    repoFullName: string,
    issueNumber: number,
    comment: string
  ): Promise<void> {
    const issueKey = `${repoFullName}-${issueNumber}`;
    await this.jiraClient.postComment(issueKey, comment);
  }

  // ---- 映射逻辑 ----

  private mapToSourceIssue(issue: import("./jira-client").JiraIssue): SourceIssue {
    const fields = issue.fields;

    // description 可能是 ADF JSON 或纯文本
    const body = fields.description != null
      ? extractADFText(fields.description)
      : null;

    return {
      title: fields.summary ?? "",
      body,
      labels: fields.labels ?? [],
      url: issue.self ?? `${process.env.JIRA_INSTANCE_URL ?? ""}/browse/${issue.key}`,
      author: fields.creator?.displayName ?? "",
      created_at: fields.created ?? ""
    };
  }
}
