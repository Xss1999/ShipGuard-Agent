import {
  AnalysisJobQueuePayload,
  PULL_REQUEST_CONTEXT_VERSION,
  CHANGEGRAPH_LITE_VERSION,
  normalizeRepositorySettings,
  DEFAULT_REPOSITORY_SETTINGS
} from "@shipguard/shared";
import { DefaultRepoYamlConfigLoader } from "../config/repo-yaml-config-loader";
import { createHash } from "node:crypto";
import { logger } from "../structured-logger";
import {
  GitHubPrContextClient,
  GitHubPrContextError,
  toGitHubPrContextError
} from "../github/github-pr-context-client";
import {
  LlmAnalysisEngine,
  LlmAnalysisError,
  toLlmAnalysisError
} from "./llm-analysis-engine";
import {
  AnalysisJobExecutionBundle,
  AnalysisReportRecord,
  PullRequestContextRecord,
  WorkerStore
} from "../persistence/worker-store.port";
import {
  GithubCheckPublisher,
  GitHubCheckPublishError,
  NoopGithubCheckPublisher
} from "../github/github-check-publisher";
import {
  GithubReviewPublisher,
  NoopGithubReviewPublisher
} from "../github/github-review-publisher";
import {
  checkConclusionForRecommendation,
  renderGithubCheckOutput
} from "../github/github-check-renderer";
import {
  buildChangeGraphLite,
  applyRecommendationGuardrail,
  shouldApplyGuardrail
} from "./changegraph-lite";
import {
  detectPromptInjection,
  buildDiffText
} from "../security/prompt-injection-detector";
import { redactRecord } from "../security/redaction";
import {
  applyTemplateRuleRecommendationFloor,
  evaluateTemplateRules
} from "./template-rules";
import { generateDeterministicUncertaintyNotes } from "./uncertainty-notes";
import { shouldUseChunking, chunkDiffFiles } from "./diff-chunker";
import { CostTracker } from "./cost-tracker";
import { computeIncrementalDiff, mergeIncrementalFindings } from "./incremental-merge";

export const MAX_ANALYSIS_JOB_ATTEMPTS = 3;

/** 分析任务执行超时错误（非可重试） */
export class StaleRunningError extends Error {
  public readonly code = "stale_running";
  public readonly retryable = false;

  constructor(timeoutMs: number) {
    super(`分析执行超时（${Math.round(timeoutMs / 1000)}s），标记为 stale_running`);
    this.name = "StaleRunningError";
  }
}

export class AnalysisJobProcessor {
  constructor(
    private readonly store: WorkerStore,
    private readonly github: GitHubPrContextClient,
    private readonly analysisEngine: LlmAnalysisEngine,
    private readonly checkPublisher: GithubCheckPublisher = new NoopGithubCheckPublisher(),
    private readonly reviewPublisher: GithubReviewPublisher = new NoopGithubReviewPublisher()
  ) {}

  async process(payload: AnalysisJobQueuePayload): Promise<void> {
    const bundle = await this.store.getAnalysisJobExecutionBundle(
      payload.analysis_job_id
    );
    if (!bundle) {
      throw new Error(`Analysis job not found: ${payload.analysis_job_id}`);
    }

    if (bundle.analysisJob.status === "cancelled") {
      return;
    }

    await this.store.markAnalysisJobRunning(bundle.analysisJob.id);

    try {
      if (!bundle.installation) {
        throw new GitHubPrContextError(
          "github_installation_missing",
          "Repository is not linked to a GitHub installation",
          false
        );
      }

      const context = await this.github.fetchPullRequestContext({
        installationId: bundle.installation.providerInstallationId,
        owner: bundle.repository.owner,
        repo: bundle.repository.name,
        pullNumber: bundle.pullRequest.number,
        headSha: bundle.analysisJob.headSha
      });

      const contextRecord = {
        id: contextId(bundle.analysisJob.id),
        organizationId: bundle.analysisJob.organizationId,
        repositoryId: bundle.analysisJob.repositoryId,
        pullRequestId: bundle.analysisJob.pullRequestId,
        analysisJobId: bundle.analysisJob.id,
        headSha: bundle.analysisJob.headSha,
        baseSha: bundle.pullRequest.baseSha ?? null,
        contextVersion: PULL_REQUEST_CONTEXT_VERSION,
        prMetadata: context.prMetadata,
        changedFiles: context.changedFiles,
        diffChunks: context.diffChunks,
        checkRuns: context.checkRuns,
        commitStatuses: context.commitStatuses,
        unverifiedAreas: context.unverifiedAreas,
        fetchErrors: context.fetchErrors,
        codeowners: context.codeowners,
        isComplete: true,
        fetchedAt: new Date()
      };
      await this.store.savePullRequestContext(contextRecord);

      const changeGraph = buildChangeGraphLite(contextRecord);
      await this.store.saveChangeGraph({
        id: changeGraphId(bundle.analysisJob.id),
        organizationId: bundle.analysisJob.organizationId,
        repositoryId: bundle.analysisJob.repositoryId,
        pullRequestId: bundle.analysisJob.pullRequestId,
        analysisJobId: bundle.analysisJob.id,
        headSha: bundle.analysisJob.headSha,
        graphVersion: CHANGEGRAPH_LITE_VERSION,
        fileClassifications: changeGraph.file_classifications as unknown as Record<string, unknown>[],
        dependencyEdges: changeGraph.dependency_edges as unknown as Record<string, unknown>[],
        testMappings: changeGraph.test_mappings as unknown as Record<string, unknown>[],
        highRiskPaths: changeGraph.high_risk_paths as unknown as Record<string, unknown>[],
        verifiedChecks: changeGraph.verified_checks as unknown as Record<string, unknown>[],
        unverifiedAreas: changeGraph.unverified_areas as unknown as Record<string, unknown>[],
        riskSignals: changeGraph.risk_signals as unknown as Record<string, unknown>[],
        testSignals: changeGraph.test_signals as unknown as Record<string, unknown>[],
        owners: changeGraph.owners as unknown as Record<string, unknown>[],
        generatedAt: new Date()
      });

      const prMetadata = contextRecord.prMetadata as Record<string, unknown>;
      const injectionSignals = detectPromptInjection({
        title: typeof prMetadata.title === "string" ? prMetadata.title : null,
        description: typeof prMetadata.description === "string" ? prMetadata.description : null,
        diffText: buildDiffText(contextRecord.diffChunks as Record<string, unknown>[])
      });
      const securitySignals = {
        prompt_injection_signals: injectionSignals,
        redaction_applied: true
      };
      // 获取仓库级 .shipguard.yaml 配置并合并到 DB 设置
      const yamlContent = await this.github.fetchShipguardYaml(
        bundle.repository.owner,
        bundle.repository.name,
        bundle.pullRequest.headBranch,
      ).catch(() => null);

      const yamlConfigLoader = new DefaultRepoYamlConfigLoader();
      const mergedSettings = yamlConfigLoader.loadAndMerge(
        yamlContent,
        bundle.repository.settings ?? {},
        DEFAULT_REPOSITORY_SETTINGS as unknown as Record<string, unknown>,
      );
      const repositorySettings = normalizeRepositorySettings(mergedSettings);
      const templateRules = evaluateTemplateRules({
        settings: repositorySettings,
        context: contextRecord,
        changeGraph
      });

      const customRules = await this.store.listEnabledRulesByOrganization(
        bundle.analysisJob.organizationId
      );

      const teamMemories = await this.store.listActiveTeamMemories(
        bundle.analysisJob.organizationId
      );

      const highRiskPathsWithoutCI = changeGraph.high_risk_paths.filter((hrp) =>
        !changeGraph.verified_checks.some((vc) => vc.conclusion === "success")
      ).length;

      const deterministicUncertaintyNotes = generateDeterministicUncertaintyNotes({
        contextIsComplete: contextRecord.isComplete,
        fetchErrors: contextRecord.fetchErrors as Record<string, unknown>[],
        security: securitySignals,
        changeGraph,
        hasCodeowners: (contextRecord as any).codeowners != null && (contextRecord as any).codeowners.length > 0,
        highRiskPathsWithoutCI
      });

      const timeoutMs = bundle.analysisJob.maxDuration * 1000;

      // ---- 增量分析：检测 synchronize 事件并复用上次 findings ----
      let analysisContext: PullRequestContextRecord = contextRecord;
      let incrementalReusedFindings: import("@shipguard/shared").AnalysisFindingDto[] | null = null;

      if (
        bundle.analysisJob.triggerRef === "synchronize" &&
        bundle.pullRequest.latestReportId
      ) {
        try {
          const previousReport = await this.store.getAnalysisReport(
            bundle.pullRequest.latestReportId
          );
          if (previousReport?.headSha && previousReport.findings?.length > 0) {
            const headSha = bundle.pullRequest.headSha ?? bundle.analysisJob.headSha ?? "";
            const compareResult = await this.github.fetchCompareCommits({
              installationId: bundle.installation!.providerInstallationId,
              owner: bundle.repository.owner,
              repo: bundle.repository.name,
              baseSha: previousReport.headSha,
              headSha,
            });

            const currentFiles = (contextRecord.changedFiles as Record<string, unknown>[]).map(
              (f) => f.path as string
            );

            const incrementalDiff = computeIncrementalDiff(
              currentFiles,
              previousReport.findings,
              compareResult.files,
            );

            // 全部文件未变更 → 完全复用上次报告
            if (incrementalDiff.changedFiles.length === 0) {
              const reusedReport: AnalysisReportRecord = {
                ...previousReport,
                id: `${bundle.analysisJob.id}_incremental`,
                analysisJobId: bundle.analysisJob.id,
                headSha,
                uncertaintyNotes: [
                  ...(previousReport.uncertaintyNotes || []),
                  { note: "增量分析：未检测到文件变更，复用上次 findings。", impact: "none" },
                ],
              };
              await this.store.saveAnalysisReport(reusedReport);
              await this.publishGithubCheck(bundle, reusedReport);
              await this.store.markAnalysisJobSucceeded(
                bundle.analysisJob.id,
                PULL_REQUEST_CONTEXT_VERSION,
                reusedReport.promptVersions,
                reusedReport.modelInfo
              );
              return;
            }

            // 部分文件变更 → 过滤分析上下文，仅分析变更文件
            const changedFileSet = new Set(incrementalDiff.changedFiles);
            analysisContext = {
              ...contextRecord,
              changedFiles: (contextRecord.changedFiles as Record<string, unknown>[]).filter(
                (f) => changedFileSet.has(f.path as string)
              ),
              diffChunks: (contextRecord.diffChunks as Record<string, unknown>[]).filter(
                (dc) => changedFileSet.has(dc.file_path as string)
              ),
            };
            incrementalReusedFindings = incrementalDiff.reusedFindings;

            logger.info("AnalysisJobProcessor", "Incremental analysis", {
              changedCount: incrementalDiff.changedFiles.length,
              reusedCount: incrementalDiff.reusedFindings.length,
              unchangedCount: incrementalDiff.unchangedFiles.length
            });
          }
        } catch (err) {
          // 增量分析失败时回退到全量分析
          logger.warn("AnalysisJobProcessor", "Incremental detection failed, falling back to full analysis", { error: String(err) });
        }
      }

      const useChunking = shouldUseChunking(
        analysisContext.changedFiles as Record<string, unknown>[],
        analysisContext.diffChunks as Record<string, unknown>[]
      );

      const costTracker = new CostTracker();

      let analysisReport: AnalysisReportRecord;

      if (useChunking) {
        const diffChunks = chunkDiffFiles(
          analysisContext.diffChunks as Record<string, unknown>[]
        );
        analysisReport = await Promise.race([
          this.analysisEngine.chunkAndAnalyze(
            bundle,
            analysisContext,
            diffChunks,
            changeGraph,
            securitySignals,
            templateRules,
            customRules,
            teamMemories,
            costTracker
          ),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new StaleRunningError(timeoutMs)),
              timeoutMs
            )
          )
        ]);
      } else {
        analysisReport = await Promise.race([
          this.analysisEngine.analyze(
            bundle,
            analysisContext,
            changeGraph,
            securitySignals,
            templateRules,
            customRules,
            teamMemories,
            costTracker
          ),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new StaleRunningError(timeoutMs)),
              timeoutMs
            )
          )
        ]);
      }

      // ---- 增量分析：将新 findings 与复用的 findings 合并 ----
      if (incrementalReusedFindings) {
        analysisReport = {
          ...analysisReport,
          findings: mergeIncrementalFindings(
            incrementalReusedFindings,
            analysisReport.findings,
          ),
          uncertaintyNotes: [
            ...(analysisReport.uncertaintyNotes || []),
            { note: "增量分析：仅对变更文件进行了重新分析。", impact: "low" },
          ],
        };
      }

      analysisReport = {
        ...analysisReport,
        rawOutputs: redactRecord(analysisReport.rawOutputs ?? {}),
        uncertaintyNotes: [
          ...deterministicUncertaintyNotes,
          ...(analysisReport.uncertaintyNotes ?? [])
        ]
      };

      if (injectionSignals.length > 0) {
        analysisReport = {
          ...analysisReport,
          recommendation: applyRecommendationGuardrail(
            analysisReport.recommendation
          )
        };
      }

      if (shouldApplyGuardrail(changeGraph, changeGraph.verified_checks)) {
        analysisReport = {
          ...analysisReport,
          recommendation: applyRecommendationGuardrail(
            analysisReport.recommendation
          )
        };
      }
      analysisReport = {
        ...analysisReport,
        recommendation: applyTemplateRuleRecommendationFloor(
          analysisReport.recommendation,
          templateRules.matches
        )
      };
      await this.store.saveAnalysisReport(analysisReport);
      await this.publishGithubCheck(bundle, analysisReport);
      await this.store.markAnalysisJobSucceeded(
        bundle.analysisJob.id,
        PULL_REQUEST_CONTEXT_VERSION,
        analysisReport.promptVersions,
        analysisReport.modelInfo
      );
    } catch (error) {
      // FIX: StaleRunningError 直接标记为失败，不走重试逻辑
      if (error instanceof StaleRunningError) {
        await this.store.markAnalysisJobFailed(
          bundle.analysisJob.id,
          error.code,
          error.message
        );
        return;
      }

      const contextError = toAnalysisProcessingError(error);
      const nextRetryCount = bundle.analysisJob.retryCount + 1;
      if (
        contextError.retryable &&
        nextRetryCount < MAX_ANALYSIS_JOB_ATTEMPTS
      ) {
        await this.store.markAnalysisJobRetrying(
          bundle.analysisJob.id,
          contextError.code,
          contextError.message
        );
        throw contextError;
      }

      if (contextError.retryable) {
        await this.store.markAnalysisJobRetrying(
          bundle.analysisJob.id,
          contextError.code,
          contextError.message
        );
      }
      await this.store.markAnalysisJobFailed(
        bundle.analysisJob.id,
        contextError.code,
        contextError.message
      );
    }
  }

  private async publishGithubCheck(
    bundle: AnalysisJobExecutionBundle,
    report: AnalysisReportRecord
  ): Promise<void> {
    if (!bundle.installation) {
      return;
    }

    const detailsUrl = reportDetailsUrl(report.id);
    const existing = await this.store.getGithubCheckRunByReport(report.id);
    try {
      const result = await this.checkPublisher.publish({
        installationId: bundle.installation.providerInstallationId,
        owner: bundle.repository.owner,
        repo: bundle.repository.name,
        headSha: report.headSha ?? bundle.analysisJob.headSha ?? "",
        reportId: report.id,
        detailsUrl,
        conclusion: checkConclusionForRecommendation(report.recommendation, {
          failOnHighRisk: normalizeRepositorySettings(
            bundle.repository.settings ?? {}
          ).fail_check_on_high_risk,
          riskLevel: report.riskLevel
        }),
        output: renderGithubCheckOutput(report, detailsUrl),
        existingCheckRunId: existing?.checkRunId ?? null
      });

      await this.store.saveGithubCheckRun({
        id: checkRecordId(report.id),
        organizationId: report.organizationId,
        repositoryId: report.repositoryId,
        pullRequestId: report.pullRequestId,
        analysisJobId: report.analysisJobId,
        analysisReportId: report.id,
        headSha: report.headSha,
        checkRunId: result.checkRunId,
        status: result.status,
        conclusion: result.conclusion,
        detailsUrl,
        publishError: null,
        retryCount: existing?.retryCount ?? 0,
        publishedAt: new Date()
      });

      // 内联 PR 评论（非阻塞）
      const settings = normalizeRepositorySettings(
        bundle.repository.settings ?? {}
      );
      if (settings.publish_pr_comment || settings.review_comment_mode !== "check_only") {
        try {
          await this.reviewPublisher.publish({
            installationId: bundle.installation.providerInstallationId,
            owner: bundle.repository.owner,
            repo: bundle.repository.name,
            pullNumber: bundle.pullRequest.number,
            headSha: report.headSha ?? bundle.analysisJob.headSha ?? "",
            findings: report.findings,
            reportId: report.id,
            commentMode: settings.review_comment_mode ?? "inline_with_check",
            minSeverity: settings.review_comment_min_severity ?? "medium",
          });
        } catch (err) {
          // 评审评论失败不中断任务
          const message = err instanceof Error ? err.message : String(err);
          logger.warn("AnalysisJobProcessor", "Failed to publish inline review comments", { error: message });
        }
      }
    } catch (error) {
      const publishError = toGithubCheckPublishError(error);
      await this.store.saveGithubCheckRun({
        id: checkRecordId(report.id),
        organizationId: report.organizationId,
        repositoryId: report.repositoryId,
        pullRequestId: report.pullRequestId,
        analysisJobId: report.analysisJobId,
        analysisReportId: report.id,
        headSha: report.headSha,
        checkRunId: existing?.checkRunId ?? null,
        status: "publish_failed",
        conclusion: null,
        detailsUrl,
        publishError: publishError.message,
        retryCount: (existing?.retryCount ?? 0) + 1,
        publishedAt: null
      });
      throw publishError;
    }
  }
}

type AnalysisProcessingError =
  | GitHubPrContextError
  | LlmAnalysisError
  | GitHubCheckPublishError;

function toAnalysisProcessingError(
  error: unknown
): AnalysisProcessingError {
  if (error instanceof LlmAnalysisError) {
    return error;
  }
  if (error instanceof GitHubPrContextError) {
    return error;
  }
  if (error instanceof GitHubCheckPublishError) {
    return error;
  }
  if (isProcessingErrorLike(error)) {
    return new GitHubCheckPublishError(
      error.code,
      error.message,
      error.retryable
    );
  }

  const maybeStatus =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number";
  if (maybeStatus) {
    return toGitHubPrContextError(error);
  }

  return toLlmAnalysisError(error);
}

function toGithubCheckPublishError(error: unknown): GitHubCheckPublishError {
  if (error instanceof GitHubCheckPublishError) {
    return error;
  }
  if (isProcessingErrorLike(error)) {
    return new GitHubCheckPublishError(
      error.code,
      error.message,
      error.retryable
    );
  }
  const message =
    error instanceof Error ? error.message : "GitHub Check publish failed";
  return new GitHubCheckPublishError(
    "github_check_publish_error",
    message,
    true
  );
}

function isProcessingErrorLike(
  error: unknown
): error is Error & { code: string; retryable: boolean } {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string" &&
    "retryable" in error &&
    typeof (error as { retryable?: unknown }).retryable === "boolean"
  );
}

function contextId(analysisJobId: string): string {
  return `ctx_${createHash("sha256")
    .update(analysisJobId)
    .digest("hex")
    .slice(0, 24)}`;
}

function changeGraphId(analysisJobId: string): string {
  return `cg_${createHash("sha256")
    .update(analysisJobId)
    .digest("hex")
    .slice(0, 24)}`;
}

function checkRecordId(reportId: string): string {
  return `check_${createHash("sha256").update(reportId).digest("hex").slice(0, 24)}`;
}

function reportDetailsUrl(reportId: string): string {
  const baseUrl =
    process.env.SHIPGUARD_PUBLIC_WEB_BASE_URL ?? "https://shipguard.local";
  return `${baseUrl.replace(/\/+$/, "")}/reports/${reportId}`;
}
