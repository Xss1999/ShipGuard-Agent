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
import type { RiskLevel, AnalysisFindingDto } from "@shipguard/shared";
import { PolicyEngineService } from "../policy-engine/policy-engine.service";
import type { PolicyEvaluationContext } from "../policy-engine/policy-models";
import type { PolicyEvaluationSummary } from "../policy-engine/policy-evaluator.service";

@Injectable()
export class AutoMergeEngineService {
  private readonly logger = new Logger(AutoMergeEngineService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly configService: AutoMergeConfigService,
    private readonly policyEngine: PolicyEngineService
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
    checks.push(await this.checkCiStatus(pr, report, config));
    checks.push(await this.checkFindings(pr, report, config));
    checks.push(await this.checkFilePaths(pr, report, config));
    checks.push(this.checkFileSize(pr, config));
    checks.push(await this.checkTests(pr, report, config));
    checks.push(await this.checkPolicyAllows(pr, report, config));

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
   * 使用 GitHub Combined Status API 获取真实 CI 状态。
   * 若配置了 requiredCiChecks，则要求所有指定名称的检查均通过。
   * 若未配置（空数组），则要求 combined state 为 "success"。
   */
  async checkCiStatus(
    pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    config: AutoMergeConfigRecord
  ): Promise<AutoMergeCheckResult> {
    // 获取仓库信息以构建 GitHub API 路径
    const ciFindings = ((report?.findings ?? []) as AnalysisFindingDto[]).filter((finding) => {
      const haystack = [
        finding.category,
        finding.title,
        finding.description,
        finding.evidence,
      ].filter(Boolean).join(" ");
      return /\b(ci|build|pipeline|workflow)\b/i.test(haystack);
    });
    if (ciFindings.length > 0) {
      return {
        checkName: "ci_status",
        passed: false,
        details: `CI 相关 findings: ${ciFindings.length}`,
      };
    }

    const repo = await this.store.getRepository(pr.repositoryId);
    if (!repo) {
      return {
        checkName: "ci_status",
        passed: false,
        details: "无法获取仓库信息",
      };
    }

    const headSha = pr.headSha;
    if (!headSha) {
      return {
        checkName: "ci_status",
        passed: false,
        details: "PR 缺少 head SHA，无法查询 CI 状态",
      };
    }

    try {
      const token = process.env.GITHUB_APP_TOKEN;
      if (!token) {
        return {
          checkName: "ci_status",
          passed: false,
          details: "GITHUB_APP_TOKEN 未配置，无法查询 CI 状态",
        };
      }

      // 调用 GitHub Combined Status API
      const statusUrl = `https://api.github.com/repos/${repo.owner}/${repo.name}/commits/${headSha}/status`;
      const response = await fetch(statusUrl, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
        },
      });

      if (!response.ok) {
        this.logger.warn(
          `GitHub Status API 返回 ${response.status}: ${response.statusText}`
        );
        return {
          checkName: "ci_status",
          passed: false,
          details: `GitHub API 错误 (${response.status})`,
        };
      }

      const data = (await response.json()) as {
        state: string;
        statuses: Array<{ context: string; state: string }>;
      };

      // 若配置了 requiredCiChecks，逐一核对
      if (config.requiredCiChecks.length > 0) {
        const missing: string[] = [];
        const failed: string[] = [];

        for (const required of config.requiredCiChecks) {
          const match = data.statuses.find(
            (s) => s.context === required || s.context.endsWith(`/${required}`)
          );
          if (!match) {
            missing.push(required);
          } else if (match.state !== "success") {
            failed.push(`${required}=${match.state}`);
          }
        }

        if (missing.length > 0 || failed.length > 0) {
          const reasons: string[] = [];
          if (missing.length > 0) {
            reasons.push(`缺少: ${missing.join(", ")}`);
          }
          if (failed.length > 0) {
            reasons.push(`未通过: ${failed.join(", ")}`);
          }
          return {
            checkName: "ci_status",
            passed: false,
            details: reasons.join("; "),
          };
        }

        return {
          checkName: "ci_status",
          passed: true,
          details: `所有 ${config.requiredCiChecks.length} 个必选 CI 检查均通过`,
        };
      }

      // 未配置 requiredCiChecks，检查 overall state
      if (data.state === "success") {
        return {
          checkName: "ci_status",
          passed: true,
          details: `CI 状态: success (共 ${data.statuses.length} 个检查)`,
        };
      }

      if (data.state === "pending") {
        return {
          checkName: "ci_status",
          passed: false,
          details: `CI 尚未完成 (state=pending)`,
        };
      }

      return {
        checkName: "ci_status",
        passed: false,
        details: `CI 状态: ${data.state}`,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`CI 状态查询异常: ${msg}`);
      return {
        checkName: "ci_status",
        passed: false,
        details: `CI 查询异常: ${msg.slice(0, 200)}`,
      };
    }
  }

  /**
   * 检查是否存在未解决的 findings
   *
   * 仅将 status="open" 的 finding 视为活跃项。
   * critical/high 级别且未解决的 finding 视为阻断项。
   */
  async checkFindings(
    _pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    _config: AutoMergeConfigRecord
  ): Promise<AutoMergeCheckResult> {
    if (!report) {
      return {
        checkName: "findings",
        passed: false,
        details: "无可用分析报告",
      };
    }

    const findings = (report.findings ?? []) as AnalysisFindingDto[];

    // 仅统计 status="open" 的活跃 findings
    const activeFindings = findings.filter(
      (f) => !f.status || f.status === "open"
    );

    // critical/high 级别的活跃 finding 视为阻断项
    const blockingFindings = activeFindings.filter((f) => {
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
      details: activeFindings.length > 0
        ? `共 ${activeFindings.length} 个活跃 findings，无阻断项 (${findings.length - activeFindings.length} 个已关闭)`
        : findings.length > 0
          ? `共 ${findings.length} 个 findings 均已关闭`
          : "无 findings",
    };
  }

  /**
   * 检查变更文件路径是否在排除列表中
   *
   * 通过 GitHub PR Files API 获取完整变更文件列表。
   * 若变更中任何文件路径以 excludedPaths 中的任一前缀开头，则不通过。
   */
  async checkFilePaths(
    pr: PullRequestRecord,
    _report: AnalysisReportRecord | null,
    config: AutoMergeConfigRecord
  ): Promise<AutoMergeCheckResult> {
    if (config.excludedPaths.length === 0) {
      return {
        checkName: "file_paths",
        passed: true,
        details: "无排除路径配置",
      };
    }

    // 从 GitHub PR Files API 获取变更文件列表
    const changedFiles = await this.fetchPrChangedFiles(pr);
    if (changedFiles === null) {
      // API 调用失败时回退到 findings 推断
      return this.checkFilePathsFromFindings(pr, _report, config);
    }

    // 检查是否有文件路径与排除路径匹配
    const violatedPaths: string[] = [];
    for (const file of changedFiles) {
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
      details: `检查 ${changedFiles.length} 个文件路径，无匹配排除规则`,
    };
  }

  /**
   * 文件路径检查回退方案：从报告 findings 中提取受影响文件路径
   */
  private checkFilePathsFromFindings(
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
   * 通过 GitHub PR Files API 获取文件列表，检查是否包含 *test* 或 *spec* 文件变更。
   * 同时参考报告中的 missingTests 字段。
   */
  async checkTests(
    pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    config: AutoMergeConfigRecord
  ): Promise<AutoMergeCheckResult> {
    if (!config.requireTests) {
      return {
        checkName: "tests",
        passed: true,
        details: "未要求包含测试文件",
      };
    }

    // 从 GitHub PR Files API 获取变更文件列表
    const changedFiles = await this.fetchPrChangedFiles(pr);

    if (changedFiles !== null) {
      // 检查是否包含测试文件（匹配 *test*, *spec*, *.test.*, *.spec.* 等模式）
      const testFilePattern = /(?:^|[\\/])(?:.*\.(?:test|spec)\.[^.]+$|.*(?:test|spec|__tests__)[\\/].*$)/i;
      const hasTestFiles = changedFiles.some((f) => testFilePattern.test(f));

      if (hasTestFiles) {
        return {
          checkName: "tests",
          passed: true,
          details: `包含测试文件变更 (共 ${changedFiles.length} 个变更文件)`,
        };
      }

      // 同时参考 missingTests 报告
      const missingTests = report?.missingTests ?? [];
      if (missingTests.length > 0) {
        return {
          checkName: "tests",
          passed: false,
          details: `缺少 ${missingTests.length} 项测试覆盖，且未检测到测试文件变更`,
        };
      }

      return {
        checkName: "tests",
        passed: false,
        details: "未检测到测试文件变更（*test* 或 *spec* 文件）",
      };
    }

    // API 调用失败，回退到报告判断
    if (!report) {
      return {
        checkName: "tests",
        passed: false,
        details: "无可用分析报告，无法判断测试覆盖",
      };
    }

    const missingTests = report.missingTests ?? [];
    if (missingTests.length > 0) {
      return {
        checkName: "tests",
        passed: false,
        details: `缺少 ${missingTests.length} 项测试覆盖`,
      };
    }

    return {
      checkName: "tests",
      passed: true,
      details: "测试覆盖率检查通过（基于报告推断）",
    };
  }

  /**
   * 检查策略引擎是否允许自动合入
   *
   * 调用 PolicyEngineService.evaluatePolicies(orgId, context) 进行策略评估。
   * 若所有策略均通过（allPassed=true），则允许合入。
   */
  async checkPolicyAllows(
    pr: PullRequestRecord,
    report: AnalysisReportRecord | null,
    _config: AutoMergeConfigRecord
  ): Promise<AutoMergeCheckResult> {
    try {
      const context = await this.buildPolicyEvaluationContext(pr, report);
      const summary: PolicyEvaluationSummary = await this.policyEngine.evaluatePolicies(
        pr.organizationId,
        context
      );

      if (summary.allPassed) {
        return {
          checkName: "policy_allows",
          passed: true,
          details: `策略引擎检查通过 (${summary.passedCount} 条策略全部通过)`,
        };
      }

      const failedList = summary.results
        .filter((r) => !r.passed)
        .map((r) => r.policyName)
        .join(", ");

      return {
        checkName: "policy_allows",
        passed: false,
        details: `${summary.failedCount} 条策略未通过: ${failedList}`,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`策略引擎评估异常: ${msg}`);
      // 策略评估失败时，为安全起见不通过
      return {
        checkName: "policy_allows",
        passed: false,
        details: `策略引擎评估异常: ${msg.slice(0, 200)}`,
      };
    }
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
    const logs = await this.store.listAutoMergeLogs(prId);
    const activeLog =
      logs.find((l) => !isTerminalAutoMergeStatus(l.status as AutoMergeStatus)) ??
      null;
    if (!activeLog) {
      const latestLog = logs[0];
      if (latestLog?.status === "merged") {
        throw new Error(`Cannot cancel auto-merge with status "${latestLog.status}"`);
      }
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
    pr: PullRequestRecord,
    _report: AnalysisReportRecord | null
  ): string {
    if (pr.headSha) {
      return `head_sha=${pr.headSha.slice(0, 7)} (由 ci_status 检查项评估)`;
    }
    return "unknown (缺少 head SHA)";
  }

  /**
   * 从 GitHub PR Files API 获取变更文件列表
   *
   * @returns 文件路径数组，失败时返回 null
   */
  private async fetchPrChangedFiles(
    pr: PullRequestRecord
  ): Promise<string[] | null> {
    try {
      const repo = await this.store.getRepository(pr.repositoryId);
      if (!repo) return null;

      const token = process.env.GITHUB_APP_TOKEN;
      if (!token) return null;

      const url = `https://api.github.com/repos/${repo.owner}/${repo.name}/pulls/${pr.providerPrId}/files?per_page=100`;
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
        },
      });

      if (!response.ok) {
        this.logger.warn(
          `GitHub PR Files API 返回 ${response.status}: ${response.statusText}`
        );
        return null;
      }

      const files = (await response.json()) as Array<{ filename: string }>;
      return files.map((f) => f.filename);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`获取 PR 变更文件列表失败: ${msg}`);
      return null;
    }
  }

  /**
   * 构建策略评估上下文（PolicyEvaluationContext）
   *
   * 从 PR、报告和仓库数据中提取必要的上下文信息。
   */
  private async buildPolicyEvaluationContext(
    pr: PullRequestRecord,
    report: AnalysisReportRecord | null
  ): Promise<PolicyEvaluationContext> {
    const repo = await this.store.getRepository(pr.repositoryId);

    // 活跃 findings（status="open"）
    const allFindings = (report?.findings ?? []) as AnalysisFindingDto[];
    const openFindings = allFindings.filter(
      (f) => !f.status || f.status === "open"
    );

    // 按严重性分组计数
    const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const f of openFindings) {
      const sev = (f.severity ?? "").toLowerCase();
      if (sev in bySeverity) {
        bySeverity[sev as keyof typeof bySeverity]++;
      }
    }

    // 提取受影响的文件路径（去重）
    const affectedFiles = [
      ...new Set(
        openFindings
          .map((f) => f.file_path)
          .filter((p): p is string => !!p)
          .flatMap((p) => p.split(",").map((s) => s.trim()).filter(Boolean))
      ),
    ];

    return {
      organizationId: pr.organizationId,
      repositoryId: pr.repositoryId,
      pr: {
        title: pr.title,
        description: pr.description,
        headBranch: pr.headBranch,
        baseBranch: pr.baseBranch,
        authorLogin: pr.authorLogin,
        changedFilesCount: pr.changedFilesCount ?? 0,
        additions: pr.additions ?? 0,
        deletions: pr.deletions ?? 0,
        changedFiles: [],
        approvedReviewersCount: 0,
        autoMergeEnabled: true,
      },
      repo: {
        fullName: repo?.fullName ?? "",
        defaultBranch: repo?.defaultBranch ?? "main",
        primaryLanguage: repo?.primaryLanguage,
      },
      findings: {
        totalCount: openFindings.length,
        bySeverity,
        hasSecurityFindings: openFindings.some(
          (f) => f.category === "security"
        ),
        maxSecuritySeverity: null,
        affectedFiles,
      },
      ciResults: {
        totalChecks: 0,
        passedChecks: 0,
        failedChecks: 0,
        dryRunMigrationPassed: false,
        hasCanaryCheck: false,
        hasEngineeringPlanApproval: false,
      },
    };
  }
}
