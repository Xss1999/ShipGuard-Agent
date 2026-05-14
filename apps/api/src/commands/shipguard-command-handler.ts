import { Inject, Injectable } from "@nestjs/common";
import { RepositorySettingsDto, normalizeRepositorySettings } from "@shipguard/shared";
import { SHIPGUARD_STORE, ShipGuardStore } from "../persistence/shipguard-store.port";
import { ANALYSIS_QUEUE, AnalysisQueue } from "../queues/analysis-queue.port";

/** 解析后的 @shipguard 命令 */
interface ParsedCommand {
  action: "re-analyze" | "status" | "explain" | "pause" | "resume";
  args?: string;
}

/** issue_comment webhook 载荷 */
export interface IssueCommentPayload {
  action: string;
  issue: {
    number: number;
    pull_request?: { url: string }; // 存在则说明是 PR 评论
    html_url: string;
  };
  comment: {
    id: number;
    body: string;
    user: { login: string };
  };
  repository: {
    id: number;
    name: string;
    full_name: string;
    owner: { login: string };
  };
  installation: { id: number };
}

@Injectable()
export class ShipGuardCommandHandler {
  private readonly logger = console;

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Inject(ANALYSIS_QUEUE) private readonly queue: AnalysisQueue,
  ) {}

  async handle(payload: IssueCommentPayload): Promise<void> {
    // 1. 仅处理 PR 上的评论（非普通 issue）
    if (!payload.issue.pull_request) return;

    // 2. 解析命令
    const command = this.parseCommand(payload.comment.body);
    if (!command) return;

    const owner = payload.repository.owner.login;
    const repo = payload.repository.name;
    const prNumber = payload.issue.number;
    const userLogin = payload.comment.user.login;

    this.logger.log?.(`[@shipguard] Command: ${command.action} by ${userLogin} on ${owner}/${repo}#${prNumber}`);

    try {
      let response: string;
      switch (command.action) {
        case "re-analyze":
          response = await this.handleReAnalyze(payload);
          break;
        case "status":
          response = await this.handleStatus(payload);
          break;
        case "explain":
          response = await this.handleExplain(payload, command.args);
          break;
        case "pause":
          response = await this.handlePause(payload);
          break;
        case "resume":
          response = await this.handleResume(payload);
          break;
        default:
          response = `未知命令: \`${command.action}\`。可用命令: re-analyze, status, explain, pause, resume。`;
      }

      await this.replyToComment(payload, response);
    } catch (err: any) {
      this.logger.error?.(`[@shipguard] Error handling command: ${err?.message}`);
      await this.replyToComment(
        payload,
        `⚠️ 错误: ${err?.message || "内部错误"}`
      ).catch(() => {});
    }
  }

  /** 从评论文本中解析 @shipguard 命令 */
  private parseCommand(body: string): ParsedCommand | null {
    const match = body.match(/@shipguard\s+(re-analyze|status|explain|pause|resume)(?:\s+(.+))?/i);
    if (!match) return null;
    return {
      action: match[1].toLowerCase() as ParsedCommand["action"],
      args: match[2]?.trim(),
    };
  }

  /** 重新触发分析 */
  private async handleReAnalyze(payload: IssueCommentPayload): Promise<string> {
    const owner = payload.repository.owner.login;
    const repo = payload.repository.name;
    const prNumber = payload.issue.number;

    const repoRecord = await this.store.findRepositoryByProviderRepoId(payload.repository.id);
    if (!repoRecord) {
      return `❌ 仓库 ${owner}/${repo} 未注册到 ShipGuard。`;
    }

    const prRecord = await this.store.findPullRequestByNumber(repoRecord.id, prNumber);
    if (!prRecord) {
      return `❌ PR #${prNumber} 未在 ShipGuard 中找到。`;
    }

    // 创建手动分析任务并入队
    const result = await this.store.createManualAnalysisJob({
      pullRequestId: prRecord.id,
      triggerRef: "manual_command",
      mode: "full",
    });

    if (!result) {
      return `❌ 无法创建分析任务。请稍后重试。`;
    }

    if (result.analysisJobCreated) {
      await this.queue.enqueueAnalysisJob({
        analysis_job_id: result.analysisJob.id,
        organization_id: result.analysisJob.organizationId,
        repository_id: result.analysisJob.repositoryId,
        pull_request_id: result.analysisJob.pullRequestId,
        head_sha: result.analysisJob.headSha ?? null,
      });
    }

    return `🔄 已触发 PR #${prNumber} 的重新分析。结果将以 GitHub Check 形式呈现。`;
  }

  /** 查看最新分析状态 */
  private async handleStatus(payload: IssueCommentPayload): Promise<string> {
    const repoRecord = await this.store.findRepositoryByProviderRepoId(payload.repository.id);
    if (!repoRecord) return `❌ 仓库未注册。`;

    const prRecord = await this.store.findPullRequestByNumber(repoRecord.id, payload.issue.number);
    if (!prRecord) return `❌ PR 未找到。`;

    const latestReport = await this.store.getLatestAnalysisReportByPullRequest(prRecord.id);
    if (!latestReport) {
      return `ℹ️ PR #${payload.issue.number} 暂无分析报告。`;
    }

    const findings = (latestReport as any).findings || [];
    const critical = findings.filter((f: any) => f.severity === "critical").length;
    const high = findings.filter((f: any) => f.severity === "high").length;
    const medium = findings.filter((f: any) => f.severity === "medium").length;
    const low = findings.filter((f: any) => f.severity === "low").length;
    const total = findings.length;

    return [
      `📊 **分析状态** — PR #${payload.issue.number}`,
      ``,
      `| 严重程度 | 数量 |`,
      `|----------|------|`,
      `| 🔴 Critical | ${critical} |`,
      `| 🟠 High | ${high} |`,
      `| 🟡 Medium | ${medium} |`,
      `| 🟢 Low | ${low} |`,
      `| **合计** | **${total}** |`,
      ``,
      `_报告 ID: \`${latestReport.id}\`_`,
    ].join("\n");
  }

  /** 查看/搜索 findings */
  private async handleExplain(payload: IssueCommentPayload, args?: string): Promise<string> {
    const repoRecord = await this.store.findRepositoryByProviderRepoId(payload.repository.id);
    if (!repoRecord) return `❌ 仓库未注册。`;

    const prRecord = await this.store.findPullRequestByNumber(repoRecord.id, payload.issue.number);
    if (!prRecord) return `❌ PR 未找到。`;

    const latestReport = await this.store.getLatestAnalysisReportByPullRequest(prRecord.id);
    if (!latestReport) return `ℹ️ 暂无分析报告。`;

    const findings = (latestReport as any).findings || [];

    if (args) {
      // 按关键词搜索
      const keyword = args.toLowerCase();
      const matched = findings.filter(
        (f: any) =>
          f.title?.toLowerCase().includes(keyword) ||
          f.description?.toLowerCase().includes(keyword) ||
          f.file_path?.toLowerCase().includes(keyword)
      );
      if (matched.length === 0) {
        return `ℹ️ 没有匹配 "${args}" 的 findings。`;
      }
      return matched
        .slice(0, 5)
        .map((f: any) =>
          [
            `### ${this.severityIcon(f.severity)} ${f.title}`,
            `**文件**: \`${f.file_path || "N/A"}\``,
            `**类别**: ${f.category}`,
            `**置信度**: ${((f.confidence ?? 0) * 100).toFixed(0)}%`,
            `${f.description || ""}`,
            f.recommendation ? `**建议**: ${f.recommendation}` : "",
          ].join("\n")
        )
        .join("\n---\n");
    }

    // 无参数：列出所有 findings 摘要
    return [
      `📋 **所有 Findings**（共 ${findings.length} 条）:`,
      ``,
      ...findings.slice(0, 10).map(
        (f: any, i: number) =>
          `${i + 1}. ${this.severityIcon(f.severity)} **${f.title}** — \`${f.file_path || "N/A"}\``
      ),
      findings.length > 10 ? `\n_...还有 ${findings.length - 10} 条。_` : "",
      ``,
      `_使用 \`@shipguard explain <关键词>\` 查看详情。_`,
    ].join("\n");
  }

  /** 暂停仓库自动分析 */
  private async handlePause(payload: IssueCommentPayload): Promise<string> {
    const repoRecord = await this.store.findRepositoryByProviderRepoId(payload.repository.id);
    if (!repoRecord) return `❌ 仓库未注册。`;

    const currentSettings = normalizeRepositorySettings(repoRecord.settings ?? {});
    const updatedSettings: RepositorySettingsDto = {
      ...currentSettings,
      auto_analyze_pr: false,
    };
    await this.store.updateRepositorySettings(repoRecord.id, updatedSettings);

    return `⏸️ 已**暂停** ${payload.repository.full_name} 的自动分析。使用 \`@shipguard resume\` 恢复。`;
  }

  /** 恢复仓库自动分析 */
  private async handleResume(payload: IssueCommentPayload): Promise<string> {
    const repoRecord = await this.store.findRepositoryByProviderRepoId(payload.repository.id);
    if (!repoRecord) return `❌ 仓库未注册。`;

    const currentSettings = normalizeRepositorySettings(repoRecord.settings ?? {});
    const updatedSettings: RepositorySettingsDto = {
      ...currentSettings,
      auto_analyze_pr: true,
    };
    await this.store.updateRepositorySettings(repoRecord.id, updatedSettings);

    return `▶️ 已**恢复** ${payload.repository.full_name} 的自动分析。`;
  }

  /** 获取严重程度的图标 */
  private severityIcon(severity: string): string {
    switch (severity) {
      case "critical": return "🔴";
      case "high": return "🟠";
      case "medium": return "🟡";
      case "low": return "🟢";
      default: return "⚪";
    }
  }

  /** 通过 GitHub API 回复评论 */
  private async replyToComment(payload: IssueCommentPayload, body: string): Promise<void> {
    try {
      const { App } = await import("@octokit/app");
      const appId = process.env.GITHUB_APP_ID;
      const privateKey = process.env.GITHUB_APP_PRIVATE_KEY?.replace(/\\n/g, "\n");
      if (!appId || !privateKey) {
        this.logger.error?.("[@shipguard] GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY 未配置");
        return;
      }
      const app = new App({ appId: parseInt(appId, 10), privateKey });
      const octokit = await app.getInstallationOctokit(payload.installation.id);

      await octokit.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", {
        owner: payload.repository.owner.login,
        repo: payload.repository.name,
        issue_number: payload.issue.number,
        body: `<!-- @shipguard response -->\n${body}`,
      });
    } catch (err: any) {
      this.logger.error?.(`[@shipguard] Failed to reply: ${err?.message}`);
    }
  }
}
