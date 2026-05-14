import { Injectable, Logger } from "@nestjs/common";

/** Jira Cloud REST API v3 返回的 issue 数据形态 */
export interface JiraIssue {
  key: string;
  fields: {
    summary: string;
    description?: unknown; // 可能是 ADF JSON 或纯文本
    labels: string[];
    creator?: {
      displayName?: string;
      emailAddress?: string;
    };
    status?: {
      name?: string;
    };
    created?: string;
  };
  self?: string;
}

/** JiraClient 配置 */
export interface JiraClientConfig {
  /** Jira Cloud 实例 URL，例如 https://myorg.atlassian.net */
  instanceUrl: string;
  /** Jira 账户邮箱 */
  userEmail: string;
  /** Jira API Token（前往 https://id.atlassian.com/manage-profile/security/api-tokens 生成） */
  apiToken: string;
}

@Injectable()
export class JiraClient {
  private readonly config: JiraClientConfig;

  constructor(config: JiraClientConfig) {
    this.config = config;
  }

  /** 是否已配置有效的连接信息 */
  get isConfigured(): boolean {
    return Boolean(
      this.config.instanceUrl?.trim() &&
        this.config.userEmail?.trim() &&
        this.config.apiToken?.trim()
    );
  }

  /**
   * 调用 Jira REST API v3 获取单个 issue 详情
   *
   * @param issueKey - Jira issue key，例如 "PROJ-123"
   * @returns JiraIssue 对象
   * @throws 401 / 404 / 429 / 5xx 等错误
   */
  async getIssue(issueKey: string): Promise<JiraIssue> {
    this.ensureConfigured();

    const url = `${this.config.instanceUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=summary,description,labels,creator,status,created`;
    const response = await fetch(url, { headers: this.authHeaders() });
    await this.handleResponseError(response, `获取 issue ${issueKey}`);
    return (await response.json()) as JiraIssue;
  }

  /**
   * 向 Jira issue 发布一条评论（Atlassian Document Format）
   *
   * @param issueKey - Jira issue key，例如 "PROJ-123"
   * @param comment - 纯文本评论内容
   */
  async postComment(issueKey: string, comment: string): Promise<void> {
    this.ensureConfigured();

    const url = `${this.config.instanceUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`;
    const body = {
      body: plainTextToADF(comment)
    };

    const response = await fetch(url, {
      method: "POST",
      headers: {
        ...this.authHeaders(),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });

    await this.handleResponseError(response, `为 issue ${issueKey} 发布评论`);
  }

  // ---- 内部工具方法 ----

  private authHeaders(): Record<string, string> {
    const credential = Buffer.from(
      `${this.config.userEmail}:${this.config.apiToken}`
    ).toString("base64");
    return {
      Authorization: `Basic ${credential}`,
      Accept: "application/json"
    };
  }

  private ensureConfigured(): void {
    if (!this.isConfigured) {
      throw new Error(
        "Jira 集成未配置，请设置环境变量 JIRA_INSTANCE_URL / JIRA_USER_EMAIL / JIRA_API_TOKEN"
      );
    }
  }

  private async handleResponseError(
    response: Response,
    context: string
  ): Promise<void> {
    if (response.ok) return;

    let detail = "";
    try {
      const body = await response.text();
      detail = body ? ` — ${body.slice(0, 500)}` : "";
    } catch {
      // 读取失败，忽略
    }

    const status = response.status;
    if (status === 401) {
      throw new Error(`Jira API 401 (未授权，请检查 JIRA_USER_EMAIL / JIRA_API_TOKEN)${detail}`);
    }
    if (status === 404) {
      throw new Error(`Jira API 404 (issue 不存在或无权访问)${detail}`);
    }
    if (status === 429) {
      throw new Error(`Jira API 429 (请求过于频繁，请稍后重试)${detail}`);
    }
    if (status >= 500) {
      throw new Error(`Jira API ${status} (服务端错误)${detail}`);
    }

    throw new Error(
      `Jira API ${status} ${response.statusText}${detail}`
    );
  }
}

// ============================================================
// ADF (Atlassian Document Format) 工具函数
// ============================================================

/**
 * 从 ADF JSON 文档中提取纯文本
 *
 * ADF 结构示例：
 * { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }] }
 */
export function extractADFText(doc: unknown): string {
  if (typeof doc === "string") return doc;
  if (!doc || typeof doc !== "object") return String(doc ?? "");

  const parts: string[] = [];
  walkADFNodes(doc, parts);
  return parts.length > 0 ? parts.join("\n") : "";
}

function walkADFNodes(node: unknown, parts: string[]): void {
  if (typeof node === "string") {
    parts.push(node);
    return;
  }
  if (!node || typeof node !== "object") return;

  const obj = node as Record<string, unknown>;

  // 文本节点
  if (obj.type === "text" && typeof obj.text === "string") {
    parts.push(obj.text);
    return;
  }

  // 硬换行
  if (obj.type === "hardBreak") {
    parts.push("\n");
    return;
  }

  // 代码块（保留内嵌文本）
  if (obj.type === "codeBlock" || obj.type === "code") {
    if (typeof obj.text === "string") {
      parts.push(obj.text);
    }
    return;
  }

  // 递归处理 content 数组
  if (Array.isArray(obj.content)) {
    for (const child of obj.content) {
      walkADFNodes(child, parts);
    }
    // 段落或块级元素后追加换行
    if (
      obj.type === "paragraph" ||
      obj.type === "heading" ||
      obj.type === "bulletList" ||
      obj.type === "orderedList" ||
      obj.type === "listItem" ||
      obj.type === "blockquote" ||
      obj.type === "codeBlock" ||
      obj.type === "panel"
    ) {
      parts.push("\n");
    }
  }
}

/**
 * 将纯文本转换为 ADF JSON（用于评论 body）
 */
export function plainTextToADF(text: string): object {
  const lines = text.split("\n");
  // 如果只有一行且非空，使用单个段落
  if (lines.length <= 1) {
    return {
      type: "doc",
      version: 1,
      content: [
        {
          type: "paragraph",
          content: text
            ? [{ type: "text", text }]
            : []
        }
      ]
    };
  }

  // 多行文本：每行一个段落
  return {
    type: "doc",
    version: 1,
    content: lines.map((line) => ({
      type: "paragraph",
      content: line ? [{ type: "text", text: line }] : []
    }))
  };
}
