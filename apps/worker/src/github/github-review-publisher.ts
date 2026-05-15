import { AnalysisFindingDto, RiskLevel } from "@shipguard/shared";
import { logger } from "../structured-logger";

// ---- Octokit dynamic import (same pattern as github-check-publisher.ts) ----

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

// ---- 严重程度排序（用于筛选最小严重程度） ----

const RISK_LEVEL_ORDER: Record<RiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

/** GitHub Review 单条评论上限 */
const MAX_REVIEW_COMMENTS = 50;

// ---- 严重程度图标映射 ----

const SEVERITY_ICONS: Record<RiskLevel, string> = {
  critical: "🔴",
  high: "🟠",
  medium: "🟡",
  low: "🟢",
};

// ---- 接口与类型 ----

export interface ReviewPublishInput {
  installationId: number;
  owner: string;
  repo: string;
  pullNumber: number;
  headSha: string;
  findings: AnalysisFindingDto[];
  reportId: string;
  /** review_comment_mode: "check_only" | "inline_comments" | "inline_with_check" */
  commentMode: string;
  /** review_comment_min_severity: "high" | "medium" | "low" */
  minSeverity: string;
}

interface ReviewComment {
  path: string;
  line: number;
  body: string;
}

export interface GithubReviewPublisher {
  publish(input: ReviewPublishInput): Promise<void>;
}

// ---- Noop 实现 ----

export class NoopGithubReviewPublisher implements GithubReviewPublisher {
  async publish(): Promise<void> {}
}

// ---- GitHub App 实现 ----

export class GitHubAppReviewPublisher implements GithubReviewPublisher {
  private readonly appId: string;
  private readonly privateKey: string;
  private app?: OctokitApp;

  constructor() {
    const appId = process.env.GITHUB_APP_ID;
    const privateKey = process.env.GITHUB_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (!appId || !privateKey) {
      throw new Error("GITHUB_APP_ID and GITHUB_PRIVATE_KEY are required for review publisher");
    }
    this.appId = appId;
    this.privateKey = privateKey;
  }

  async publish(input: ReviewPublishInput): Promise<void> {
    const comments = this.buildReviewComments(input);
    if (comments.length === 0) {
      return;
    }

    try {
      const app = await this.getApp();
      const octokit = await app.getInstallationOctokit(input.installationId);

      await octokit.request(
        "POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews",
        {
          owner: input.owner,
          repo: input.repo,
          pull_number: input.pullNumber,
          commit_id: input.headSha,
          event: "COMMENT",
          comments,
        }
      );
    } catch (err) {
      // 非阻塞：评审评论发布失败只记录警告，不中断分析任务
      const message = err instanceof Error ? err.message : String(err);
      logger.warn("ReviewPublisher", "Failed to publish inline review comments", { reportId: input.reportId, error: message });
    }
  }

  /** 根据最小严重程度过滤 findings 并生成 ReviewComment 数组 */
  private buildReviewComments(input: ReviewPublishInput): ReviewComment[] {
    const minLevel = RISK_LEVEL_ORDER[input.minSeverity as RiskLevel] ?? 1;

    const eligible = input.findings.filter((f) => {
      // 1. 严重程度达标
      const severityLevel = RISK_LEVEL_ORDER[f.severity] ?? 0;
      if (severityLevel < minLevel) return false;

      // 2. 必须有 file_path
      if (!f.file_path) return false;

      // 3. 必须有 source_refs 且至少有第一条含 start_line
      const firstRef = f.source_refs?.[0];
      if (!firstRef || firstRef.start_line == null) return false;

      return true;
    });

    // GitHub Review API 单次最多 50 条评论
    const limited = eligible.slice(0, MAX_REVIEW_COMMENTS);

    return limited.map((f) => {
      const firstRef = f.source_refs[0];
      const line = firstRef.end_line ?? firstRef.start_line!;
      const icon = SEVERITY_ICONS[f.severity] ?? "⚪";
      const body = this.formatCommentBody(icon, f);
      return { path: f.file_path!, line, body };
    });
  }

  /** 格式化单条评论正文 */
  private formatCommentBody(icon: string, finding: AnalysisFindingDto): string {
    const parts: string[] = [];
    parts.push(`${icon} **${finding.title}**`);
    parts.push("");
    parts.push(finding.description);
    if (finding.recommendation) {
      parts.push("");
      parts.push(`> 💡 **建议**: ${finding.recommendation}`);
    }
    return parts.join("\n");
  }

  private async getApp(): Promise<OctokitApp> {
    if (!this.app) {
      const { App } = await dynamicImport("@octokit/app");
      this.app = new App({
        appId: this.appId,
        privateKey: this.privateKey,
      });
    }
    return this.app;
  }
}
