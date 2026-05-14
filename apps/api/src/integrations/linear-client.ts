import { Injectable } from "@nestjs/common";

/** Linear GraphQL API 响应中的 Issue 数据结构 */
export interface LinearIssue {
  id: string;
  title: string;
  description: string | null;
  labels: { nodes: Array<{ name: string }> };
  creator: { name: string } | null;
  url: string;
  createdAt: string;
  state: { name: string };
}

interface GraphQLError {
  message: string;
  extensions?: Record<string, unknown>;
}

interface GraphQLResponse<T> {
  data: T | null;
  errors?: GraphQLError[];
}

@Injectable()
export class LinearClient {
  private static readonly API_URL = "https://api.linear.app/graphql";

  constructor(private readonly apiKey: string) {}

  /** 根据 issue ID 获取 Linear Issue 详情 */
  async getIssue(issueId: string): Promise<LinearIssue> {
    const query = `
      query GetIssue($id: String!) {
        issue(id: $id) {
          id
          title
          description
          labels {
            nodes {
              name
            }
          }
          creator {
            name
          }
          url
          createdAt
          state {
            name
          }
        }
      }
    `;

    const response = await this.executeGraphQL<{ issue: LinearIssue }>(query, {
      id: issueId,
    });

    if (!response.issue) {
      throw new Error(`Linear issue not found: ${issueId}`);
    }

    return response.issue;
  }

  /** 在 Linear Issue 上发布评论 */
  async postComment(issueId: string, comment: string): Promise<void> {
    const mutation = `
      mutation CreateComment($issueId: String!, $body: String!) {
        commentCreate(input: { issueId: $issueId, body: $body }) {
          success
        }
      }
    `;

    const response = await this.executeGraphQL<{
      commentCreate: { success: boolean };
    }>(mutation, { issueId, body: comment });

    if (!response.commentCreate?.success) {
      throw new Error(
        `Failed to post comment to Linear issue ${issueId}`
      );
    }
  }

  /** 执行 GraphQL 请求并统一处理错误 */
  private async executeGraphQL<T>(
    query: string,
    variables: Record<string, unknown>
  ): Promise<T> {
    const response = await fetch(LinearClient.API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: this.apiKey,
      },
      body: JSON.stringify({ query, variables }),
    });

    // 处理 HTTP 层错误
    if (!response.ok) {
      const status = response.status;
      if (status === 401) {
        throw new Error("Linear API authentication failed (401): invalid API key");
      }
      if (status === 429) {
        throw new Error(
          "Linear API rate limit exceeded (429): please retry later"
        );
      }
      if (status >= 500) {
        throw new Error(
          `Linear API server error (${status}): service unavailable`
        );
      }
      throw new Error(`Linear API HTTP error: ${status} ${response.statusText}`);
    }

    const body = (await response.json()) as GraphQLResponse<T>;

    // 处理 GraphQL 层错误
    if (body.errors && body.errors.length > 0) {
      const messages = body.errors.map((e) => e.message).join("; ");
      const notFound = body.errors.some(
        (e) =>
          e.message.includes("not found") ||
          e.message.includes("Not found") ||
          e.message.includes("does not exist")
      );
      if (notFound) {
        throw new Error(`Linear resource not found: ${messages}`);
      }
      throw new Error(`Linear GraphQL error: ${messages}`);
    }

    if (body.data === null) {
      throw new Error("Linear API returned null data without errors");
    }

    return body.data;
  }
}
