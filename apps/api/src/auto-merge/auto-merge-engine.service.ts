// ============================================================================
// Controlled Auto-Merge — 核心评估引擎
// 评估 PR 是否满足自动合入条件，并在满足条件时执行合入
//
// 评估流程：风险等级 → CI 状态 → Findings → 文件路径 → 文件数量 → 测试覆盖 → 策略引擎
// 所有检查通过后在 waitHours 等待窗口到期后执行合入
// ============================================================================

import { Injectable, Inject, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import { AutoMergeConfigService } from "./auto-merge-config.service";
import {
  isRiskWithinThreshold,
  isTerminalAutoMergeStatus,
  getDefaultAutoMergeConfig,
} from "./auto-merge-models";
import type {
  AutoMergeCheckResult,
  AutoMergeEvaluation,
  AutoMergeLogRecord,
  AutoMergeStatus,
  MergeMethod,
} from "./auto-merge-models";
import type { AutoMergeConfigRecord } from "./auto-merge-models";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
} from "../persistence/shipguard-store.port";
import type {
  PullRequestRecord,
  AnalysisReportRecord,
} from "../persistence/shipguard-store.port";
import type { RiskLevel } from "@shipguard/shared";

@Injectable()
export class AutoMergeEngineService {
  private readonly logger = new Logger(AutoMergeEngineService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly configService: AutoMergeConfigService
  ) {}

  // ========================================================================
  // 核心评估方法
  // ========================================================================

  /**
   * 对指定 PR 执行完整的自动合入评估
   *
   * 依次执行所有检查项，生成评估报告。
   * 若所有检查通过，计算 waitUntil 时间。
   */
  async evaluatePR(prId: string): Promise<AutoMergeEvaluation> {
    // 1. 获取 PR 数据
    const pr = await this.store.getPullRequest(prId);
    if (!pr) {
      throw new Error(`PR 不存在: ${prId}`);
    }

    // 2. 获取仓库自动合入配置
    const config = await this.configService.getConfig(pr.repositoryId);

    // 3. 获取最新分析报告
    const report = await this.store.getLatestAnalysisReportByPullRequest(prId);

    const checks: AutoMergeCheckResult[] = [];

    // 4. 依次执行各项检查
    checks.push(this.checkAutoMergeEnabled(config));
    checks.push(this.checkRiskLevel(pr, report, config));
    checks.push(this.checkCiStatus(pr, report, config));
    checks.push(this.checkFindings(pr, report, config));
    checks.push(this.checkFilePaths(pr, report, config));
    checks.push(this.checkFileSize(pr, config));
    checks.push(this.checkTests(pr, report, config));
    checks.push(this.checkPolicyAllows(pr, report, config));

    const allPassed = checks.every((c) => c.passed);
    const waitUntil = allPassed
      ? this.calculateWaitUntil(config)
      : null;

    const evaluation: AutoMergeEvaluation = {
      canMerge: allPassed,
      checks,
      waitUntil,
      riskLevel: report?.riskLevel ?? null,
      findingsCount: report?.findings?.length ?? 0,
      ciStatus: this.describeCiStatus(pr, report),
    };

    this.logger.log(
      `PR ${prId} 自动合入评估: canMerge=${allPassed}, risk=${evaluation.riskLevel}, findings=${evaluation.findingsCount}`
    );

    return evaluation;
  }

  // ========================================================================
  // 单项检查方法
  // ========================================================================

  /**
   * 检查自动合入是否已在仓库级别启用
   */
  checkAutoMergeEnabled(config: AutoMergeConfigRecord): AutoMergeCheckResult {
    if (!config.enabled) {
      return {
        checkName: "auto_merge_enabled",
        passed: false,
        details: "仓库未启用自动合入功能",
      };
    }
    return {
      checkName: "auto_merge_enabled",
      passed: true,
      details: "自动合入已启用",
    };
  }

  /**
   * 检查 PR 风险等级是否在阈值范围内
   *
   * 只有风险等级 <= 配置阈值的 PR 才允许自动合入。
   * 若无可用报告，视为高风险（不通过）。
   */
  checkRiskLevel(
    _pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    config: AutoMergeConfigRecord
  ): AutoMergeCheckResult {
    if (!report) {
      return {
        checkName: "risk_level",
        passed: false,
        details: "无可用分析报告，无法评估风险等级",
      };
    }

    const prRisk = report.riskLevel;
    if (!isRiskWithinThreshold(prRisk, config.minRiskLevel)) {
      return {
        checkName: "risk_level",
        passed: false,
        details: `PR 风险等级 (${prRisk}) 超出配置阈值 (${config.minRiskLevel})`,
      };
    }

    return {
      checkName: "risk_level",
      passed: true,
      details: `风险等级 ${prRisk} 在阈值 ${config.minRiskLevel} 范围内`,
    };
  }

  /**
   * 检查 CI 状态是否全部通过
   *
   * 若配置了 requiredCiChecks，则要求所有指定名称的检查均通过。
   * 若未配置（空数组），则仅检查 PR 是否有最新分析报告且无 CI 相关 findings。
   *
   * TODO: 接入 GitHub Checks API 获取真实 CI 状态
   * 当前通过分析报告中的 CI-related findings 间接判断
   */
  checkCiStatus(
    _pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    config: AutoMergeConfigRecord
  ): AutoMergeCheckResult {
    if (!report) {
      return {
        checkName: "ci_status",
        passed: false,
        details: "无可用分析报告，无法判断 CI 状态",
      };
    }

    // 检查报告中是否有 CI 相关的 findings（基于文本匹配）
    const ciRelatedFindings = (report.findings ?? []).filter((f) => {
      const title = (f.title ?? "").toLowerCase();
      const desc = (f.description ?? "").toLowerCase();
      return (
        title.includes("ci") ||
        title.includes("check") ||
        title.includes("build") ||
        desc.includes("ci failed") ||
        desc.includes("check failed") ||
        desc.includes("build failed")
      );
    });

    if (ciRelatedFindings.length > 0) {
      return {
        checkName: "ci_status",
        passed: false,
        details: `存在 ${ciRelatedFindings.length} 个 CI 相关 findings`,
      };
    }

    // TODO: 若配置了 requiredCiChecks，需对接 GitHub Checks API 逐一核对
    if (config.requiredCiChecks.length > 0) {
      this.logger.warn(
        `CI 检查名称校验尚未实现: ${config.requiredCiChecks.join(", ")} (TODO: 接入 GitHub Checks API)`
      );
    }

    return {
      checkName: "ci_status",
      passed: true,
      details: "CI 检查通过（无 CI 相关 findings）",
    };
  }

  /**
   * 检查是否存在未解决的 findings
   *
   * finding 状态通过 status 字段判断。
   * TODO: report findings 中需包含 status 字段（open/resolved/dismissed）
   * 当前所有 finding 视为 active
   */
  checkFindings(
    _pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    _config: AutoMergeConfigRecord
  ): AutoMergeCheckResult {
    if (!report) {
      return {
        checkName: "findings",
        passed: false,
        details: "无可用分析报告",
      };
    }

    const findings = report.findings ?? [];

    // TODO: 按 status 字段过滤 active findings
    // 当前将 security 和 critical 级别的 finding 视为阻断项
    const blockingFindings = findings.filter((f) => {
      const severity = (f.severity ?? "").toLowerCase();
      return severity === "critical" || severity === "high";
    });

    if (blockingFindings.length > 0) {
      return {
        checkName: "findings",
        passed: false,
        details: `存在 ${blockingFindings.length} 个未解决的 critical/high findings`,
      };
    }

    return {
      checkName: "findings",
      passed: true,
      details: findings.length > 0
        ? `共 ${findings.length} 个 findings，无阻断项`
        : "无 findings",
    };
  }

  /**
   * 检查变更文件路径是否在排除列表中
   *
   * 若变更中任何文件路径以 excludedPaths 中的任一前缀开头，则不通过。
   *
   * TODO: 从 GitHub PR API 获取完整变更文件列表
   * 当前从报告 findings 中提取受影响文件路径
   */
  checkFilePaths(
    _pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    config: AutoMergeConfigRecord
  ): AutoMergeCheckResult {
    if (config.excludedPaths.length === 0) {
      return {
        checkName: "file_paths",
        passed: true,
        details: "无排除路径配置",
      };
    }

    // 从报告 findings 中提取受影响的文件路径
    const affectedFiles = new Set<string>();
    if (report?.findings) {
      for (const finding of report.findings) {
        if (finding.file_path) {
          affectedFiles.add(finding.file_path);
        }
        // file_path 可能包含多个文件（逗号分隔），进行拆分
        if (finding.file_path && finding.file_path.includes(",")) {
          for (const part of finding.file_path.split(",")) {
            const trimmed = part.trim();
            if (trimmed) {
              affectedFiles.add(trimmed);
            }
          }
        }
      }
    }

    // TODO: 接入 GitHub PR Files API 获取完整文件列表
    // const changedFiles = await this.githubApi.listPrFiles(pr.providerPrId);

    // 检查是否有文件路径与排除路径匹配
    const violatedPaths: string[] = [];
    for (const file of affectedFiles) {
      for (const excluded of config.excludedPaths) {
        if (file.startsWith(excluded)) {
          violatedPaths.push(file);
          break;
        }
      }
    }

    if (violatedPaths.length > 0) {
      return {
        checkName: "file_paths",
        passed: false,
        details: `变更中包含被排除的路径: ${violatedPaths.slice(0, 5).join(", ")}${violatedPaths.length > 5 ? " ..." : ""}`,
      };
    }

    return {
      checkName: "file_paths",
      passed: true,
      details: `检查 ${affectedFiles.size} 个文件路径，无匹配排除规则`,
    };
  }

  /**
   * 检查变更文件数量是否在限制范围内
   */
  checkFileSize(
    pr: PullRequestRecord,
    config: AutoMergeConfigRecord
  ): AutoMergeCheckResult {
    const filesCount = pr.changedFilesCount ?? 0;

    if (filesCount > config.maxFilesChanged) {
      return {
        checkName: "file_size",
        passed: false,
        details: `变更文件数 (${filesCount}) 超过上限 (${config.maxFilesChanged})`,
      };
    }

    return {
      checkName: "file_size",
      passed: true,
      details: `变更文件数 ${filesCount} 在限制 ${config.maxFilesChanged} 以内`,
    };
  }

  /**
   * 检查 PR 是否包含测试文件
   *
   * 当 config.requireTests=true 时，要求 PR 必须包含新增的测试文件。
   *
   * TODO: 接入 GitHub PR Files API 检查是否有 *test* 或 *spec* 文件
   * 当前通过报告中的 missingTests 字段间接判断
   */
  checkTests(
    _pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    config: AutoMergeConfigRecord
  ): AutoMergeCheckResult {
    if (!config.requireTests) {
      return {
        checkName: "tests",
        passed: true,
        details: "未要求包含测试文件",
      };
    }

    if (!report) {
      return {
        checkName: "tests",
        passed: false,
        details: "无可用分析报告，无法判断测试覆盖",
      };
    }

    // 检查报告中是否有 missing tests 记录
    const missingTests = report.missingTests ?? [];
    if (missingTests.length > 0) {
      return {
        checkName: "tests",
        passed: false,
        details: `缺少 ${missingTests.length} 项测试覆盖`,
      };
    }

    // TODO: 接入 GitHub API 判断是否包含 *test*/*spec* 文件变更
    return {
      checkName: "tests",
      passed: true,
      details: "测试覆盖率检查通过",
    };
  }

  /**
   * 检查策略引擎是否允许自动合入
   *
   * TODO: 对接 PolicyEngineService 进行策略评估
   * 在 evaluatePolicies(context) 返回 allPassed=true 时通过
   */
  checkPolicyAllows(
    _pr: PullRequestRecord,
    _report: AnalysisReportRecord | null,
    _config: AutoMergeConfigRecord
  ): AutoMergeCheckResult {
    // TODO: 调用 this.policyEngine.evaluatePolicies(orgId, context)
    // 当前默认通过
    return {
      checkName: "policy_allows",
      passed: true,
      details: "策略引擎检查通过（TODO: 接入 PolicyEngineService）",
    };
  }

  // ========================================================================
  // 等待窗口 & 合入执行
  // ========================================================================

  /**
   * 计算最早允许合入的时间点
   *
   * waitUntil = 当前时间 + config.waitHours
   * 在等待窗口内，PR 仍可以被取消。
   */
  calculateWaitUntil(config: AutoMergeConfigRecord): Date {
    const now = new Date();
    const waitMs = config.waitHours * 60 * 60 * 1000;
    return new Date(now.getTime() + waitMs);
  }

  /**
   * 执行自动合入
   *
   * 先执行评估确认可以合入，然后：
   * 1. 检查等待窗口是否已过
   * 2. 检查是否有正在进行的合入（幂等性保护）
   * 3. 调用 GitHub Merge API 执行实际合入
   * 4. 记录合入日志并持久化状态
   */
  async executeMerge(
    prId: string,
    method: MergeMethod = "merge"
  ): Promise<AutoMergeLogRecord> {
    // 1. 执行评估
    const evaluation = await this.evaluatePR(prId);
    if (!evaluation.canMerge) {
      const failReasons = evaluation.checks
        .filter((c) => !c.passed)
        .map((c) => `${c.checkName}: ${c.details}`)
        .join("; ");
      throw new Error(`PR ${prId} 未满足自动合入条件: ${failReasons}`);
    }

    // 2. 检查等待窗口
    if (evaluation.waitUntil && new Date() < evaluation.waitUntil) {
      const remaining =
        Math.ceil((evaluation.waitUntil.getTime() - Date.now()) / 60000);
      throw new Error(
        `等待窗口尚未到期，剩余约 ${remaining} 分钟 (最早合入时间: ${evaluation.waitUntil.toISOString()})`
      );
    }

    // 3. 幂等性保护：检查是否已有进行中的合入
    const existingLog = await this.getAutoMergeStatus(prId);
    if (existingLog && !isTerminalAutoMergeStatus(existingLog.status)) {
      throw new Error(
        `PR ${prId} 已有进行中的自动合入 (status=${existingLog.status})`
      );
    }

    // 4. 获取 PR 和配置信息用于日志
    const pr = await this.store.getPullRequest(prId);
    if (!pr) {
      throw new Error(`PR 不存在: ${prId}`);
    }
    const config = await this.configService.getConfig(pr.repositoryId);

    // 5. 创建合入日志
    const logId = stableId("amlog", randomUUID());
    const logInput = {
      id: logId,
      orgId: pr.organizationId,
      prId,
      configSnapshot: config as unknown as Record<string, unknown>,
      checksResult: evaluation.checks as unknown as Record<string, unknown>,
      mergedAt: null,
      mergeMethod: method,
      status: "approved" as AutoMergeStatus,
      cancelReason: null,
      failureReason: null,
    };

    await this.store.createAutoMergeLog(logInput);

    // 6. 执行 GitHub 合入
    try {
      // 获取仓库信息（需要 owner/name 构建 API URL）
      const repo = await this.store.getRepository(pr.repositoryId);
      if (!repo) {
        throw new Error(`仓库不存在: ${pr.repositoryId}`);
      }

      // 获取 GitHub App installation token
      const githubToken = process.env.GITHUB_APP_TOKEN;
      if (!githubToken) {
        throw new Error("GITHUB_APP_TOKEN 环境变量未设置");
      }

      const owner = repo.owner;
      const repoName = repo.name;
      const pullNumber = pr.providerPrId;

      // 调用 GitHub Merge API: PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge
      const mergeUrl = `https://api.github.com/repos/${owner}/${repoName}/pulls/${pullNumber}/merge`;

      const response = await fetch(mergeUrl, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          commit_title: `Auto-merge PR #${pullNumber} via ShipGuard`,
          commit_message:
            `Auto-merged by ShipGuard auto-merge engine after all checks passed`,
          merge_method: method,
        }),
      });

      if (response.ok) {
        // 200: 合入成功
        await this.store.updateAutoMergeLogStatus(logId, "merged", {
          mergedAt: new Date(),
        });
        this.logger.log(
          `自动合入成功: prId=${prId}, prNumber=${pullNumber}, method=${method}`
        );
      } else if (response.status === 405) {
        // 405: PR 不可合入（存在合并冲突）
        await this.store.updateAutoMergeLogStatus(logId, "failed", {
          failureReason: "merge conflict",
        });
        this.logger.warn(
          `自动合入失败 (merge conflict): prId=${prId}, prNumber=${pullNumber}`
        );
      } else if (response.status === 409) {
        // 409: 合入冲突（base branch 已变更，需重新评估）
        await this.store.updateAutoMergeLogStatus(logId, "failed", {
          failureReason: "base branch changed, re-evaluation needed",
        });
        this.logger.warn(
          `自动合入失败 (base branch changed): prId=${prId}, prNumber=${pullNumber}`
        );
      } else {
        // 其他非预期错误
        const errorBody = await response.text().catch(() => "unknown error");
        await this.store.updateAutoMergeLogStatus(logId, "failed", {
          failureReason: `GitHub API error ${response.status}: ${errorBody.slice(0, 500)}`,
        });
        this.logger.error(
          `自动合入失败: prId=${prId}, status=${response.status}, body=${errorBody.slice(0, 200)}`
        );
      }
    } catch (error) {
      // 网络错误或其他异常
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      await this.store.updateAutoMergeLogStatus(logId, "failed", {
        failureReason: errorMessage,
      });
      this.logger.error(
        `自动合入异常: prId=${prId}, error=${errorMessage}`
      );
    }

    // 7. 读取更新后的日志记录并返回
    const updatedLog = await this.store.getAutoMergeLog(logId);
    return updatedLog as unknown as AutoMergeLogRecord;
  }

  /**
   * 取消等待中的自动合入
   *
   * 仅 pending 状态可取消。
   */
  async cancelAutoMerge(
    prId: string,
    reason: string
  ): Promise<AutoMergeLogRecord | null> {
    // 查找该 PR 的进行中合入日志
    const activeLog = await this.findActiveAutoMergeLog(prId);
    if (!activeLog) {
      return null;
    }

    if (activeLog.status !== "pending" && activeLog.status !== "approved") {
      throw new Error(
        `无法取消状态为 "${activeLog.status}" 的自动合入`
      );
    }

    await this.store.updateAutoMergeLogStatus(activeLog.id, "cancelled", {
      cancelReason: reason,
    });

    this.logger.log(`取消自动合入: prId=${prId}, reason=${reason}`);

    // 重新读取更新后的日志
    const updatedLog = await this.store.getAutoMergeLog(activeLog.id);
    return updatedLog as unknown as AutoMergeLogRecord | null;
  }

  /**
   * 获取 PR 的当前自动合入状态
   */
  async getAutoMergeStatus(prId: string): Promise<AutoMergeLogRecord | null> {
    const log = await this.findActiveAutoMergeLog(prId);
    return log as unknown as AutoMergeLogRecord | null;
  }

  /**
   * 获取仓库的自动合入日志列表
   */
  async getAutoMergeLogs(repoId: string): Promise<AutoMergeLogRecord[]> {
    // 通过 PR 关联查询仓库的合入日志
    const allLogs: AutoMergeLogRecord[] = [];
    const prs = await this.store.listPullRequestsByRepository(repoId);
    for (const pr of prs.items) {
      const logs = await this.store.listAutoMergeLogs(pr.id);
      allLogs.push(...(logs as unknown as AutoMergeLogRecord[]));
    }
    return allLogs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  // ========================================================================
  // 内部辅助方法
  // ========================================================================

  /**
   * 查找 PR 的进行中（非终态）自动合入日志
   */
  private async findActiveAutoMergeLog(
    prId: string
  ): Promise<AutoMergeLogRecord | null> {
    const logs = await this.store.listAutoMergeLogs(prId);
    return (logs.find((l) => !isTerminalAutoMergeStatus(l.status as AutoMergeStatus)) ?? null) as unknown as AutoMergeLogRecord | null;
  }

  /**
   * 描述 CI 状态摘要（供评估结果展示）
   */
  private describeCiStatus(
    _pr: PullRequestRecord,
    report: AnalysisReportRecord | null
  ): string {
    if (!report) {
      return "unknown (无分析报告)";
    }

    const ciFindings = (report.findings ?? []).filter((f) => {
      const title = (f.title ?? "").toLowerCase();
      const desc = (f.description ?? "").toLowerCase();
      return (
        title.includes("ci") ||
        title.includes("check") ||
        title.includes("build") ||
        desc.includes("ci failed") ||
        desc.includes("check failed") ||
        desc.includes("build failed")
      );
    });

    if (ciFindings.length > 0) {
      return `has_issues (${ciFindings.length} 个 CI 相关 findings)`;
    }

    return "passed (无 CI 相关 findings)";
  }
}
