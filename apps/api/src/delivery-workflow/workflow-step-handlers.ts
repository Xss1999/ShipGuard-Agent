// ============================================================================
// T25 - Autonomous Delivery Workflow — 步骤处理器
// 每个步骤对应一个 handler 函数，负责该步骤的具体逻辑，
// 返回统一的 StepExecutionResult 结构
// ============================================================================

import { Logger } from "@nestjs/common";
import type {
  StepHandlerContext,
  StepExecutionResult,
  AuditLogEntry,
} from "./workflow-models";

// ============================================================================
// 辅助函数
// ============================================================================

/** 创建审计日志条目 */
function logEntry(
  event: string,
  details: Record<string, unknown> = {}
): AuditLogEntry {
  return {
    timestamp: new Date().toISOString(),
    event,
    details,
  };
}

/** 创建成功的步骤执行结果 */
function success(
  evidence: Record<string, unknown>,
  confidence: number,
  auditLog: AuditLogEntry[]
): StepExecutionResult {
  return { success: true, evidence, confidence, auditLog };
}

/** 创建失败的步骤执行结果 */
function failure(
  error: string,
  evidence: Record<string, unknown> = {},
  auditLog: AuditLogEntry[] = []
): StepExecutionResult {
  return { success: false, evidence, confidence: 0, auditLog, error };
}

// ============================================================================
// 步骤处理器实现
// ============================================================================

/**
 * 步骤 1：Issue 解析 —— 将原始 Issue/需求文本解析为结构化任务
 *
 * TODO: 调用外部 NLP/LLM 服务解析 Issue 内容
 * 当前 mock 实现：直接返回从 metadata 中提取的结构化数据
 */
export async function handleIssueParse(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("IssueParseHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`解析 Issue: ${context.workflow.sourceId}`);

  // TODO: 实际调用外部 LLM 解析服务
  // const parsedIssue = await issueParser.parse(context.workflow.metadata?.issueBody as string ?? "");
  // 当前从 metadata 中提取预解析字段
  const metadata = context.workflow.metadata;
  const parsedIssue = {
    title: (metadata?.issueTitle as string) ?? "未命名 Issue",
    description: (metadata?.issueDescription as string) ?? "",
    labels: (metadata?.issueLabels as string[]) ?? [],
    priority: (metadata?.issuePriority as string) ?? "medium",
    affectedModules: (metadata?.affectedModules as string[]) ?? [],
  };

  audit.push(logEntry("issue_parsed", {
    title: parsedIssue.title,
    priority: parsedIssue.priority,
    labelCount: parsedIssue.labels.length,
  }));

  // 校验解析必要性
  if (!parsedIssue.title || parsedIssue.title === "未命名 Issue") {
    audit.push(logEntry("issue_parse_warning", { reason: "Issue 标题缺失" }));
    logger.warn("Issue 标题为空或为默认值");
  }

  return success(
    { parsedIssue },
    85,
    audit
  );
}

/**
 * 步骤 2：计划生成 —— 根据解析结果生成详细工程计划
 *
 * TODO: 调用 LLM 计划生成服务
 * 当前 mock 实现：返回一个预构造的计划结构
 */
export async function handlePlanGenerate(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("PlanGenerateHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`生成工程计划: ${context.workflow.id}`);

  // TODO: 实际调用 LLM 计划生成
  // const plan = await planGenerator.generate(context.completedSteps[0]?.evidence?.parsedIssue);
  const prevEvidence = context.completedSteps[0]?.evidence?.parsedIssue ?? {};

  const plan = {
    summary: (prevEvidence as Record<string, unknown>)?.title ?? "自动生成计划",
    steps: [
      "分析变更影响范围",
      "实现核心逻辑",
      "编写单元测试",
      "集成测试验证",
      "代码审查",
    ],
    estimatedEffort: "2h-4h",
    recommendedReviewers: [] as string[],
    riskLevel: "low",
  };

  audit.push(logEntry("plan_generated", {
    stepCount: plan.steps.length,
    estimatedEffort: plan.estimatedEffort,
  }));

  return success(
    { plan },
    80,
    audit
  );
}

/**
 * 步骤 3：风险评估 —— 评估计划的风险等级和风险路径
 *
 * TODO: 调用风险评估服务（可复用现有 risk analysis 模块）
 * 当前 mock 实现：基于 meta 和计划内容简单评估
 */
export async function handleRiskAssess(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("RiskAssessHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`评估风险: ${context.workflow.id}`);

  // 从已完成步骤中提取计划
  const planEvidence =
    context.completedSteps.find((s) => s.stepName === "plan_generate")?.evidence?.plan;
  const plan = (planEvidence as Record<string, unknown>) ?? {};

  // TODO: 调用实际风险评估服务
  // const riskReport = await riskAnalyzer.analyze(plan, context.repoId);

  const riskReport = {
    riskLevel: (plan.riskLevel as string) ?? "low",
    riskScore: plan.riskLevel === "high" ? 75 : plan.riskLevel === "medium" ? 50 : 25,
    riskPaths: [] as string[],
    mitigationSuggestions: [] as string[],
    confidence: 70,
  };

  // 根据工作流类型调整风险评估
  if (context.workflow.metadata?.hotfix === true) {
    riskReport.riskLevel = "medium";
    riskReport.riskScore = 50;
    audit.push(logEntry("hotfix_risk_override", { reason: "热修复自动降级风险" }));
  }

  audit.push(logEntry("risk_assessed", {
    riskLevel: riskReport.riskLevel,
    riskScore: riskReport.riskScore,
  }));

  return success(
    { riskReport },
    riskReport.confidence,
    audit
  );
}

/**
 * 步骤 4：Agent 执行 —— 派发 Agent 任务来执行代码实现
 *
 * TODO: 调用 Agent 任务队列派发实现任务
 * 当前 mock 实现：模拟派发成功
 */
export async function handleAgentImplement(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("AgentImplementHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`派发 Agent 实现任务: ${context.workflow.id}`);

  // 从已完成步骤中获取计划和解析信息
  const parsedIssue = context.completedSteps.find((s) => s.stepName === "issue_parse")
    ?.evidence?.parsedIssue as Record<string, unknown> | undefined;
  const plan = context.completedSteps.find((s) => s.stepName === "plan_generate")
    ?.evidence?.plan as Record<string, unknown> | undefined;

  // TODO: 实际调用 Agent 任务队列
  // const taskId = await agentTaskQueue.enqueueAgentTask({
  //   orgId: context.orgId,
  //   repoId: context.repoId,
  //   instructions: JSON.stringify({ issue: parsedIssue, plan }),
  //   taskType: "implementation",
  // });
  // audit.push(logEntry("agent_task_dispatched", { taskId }));

  const mockTaskId = `agent_task_${Date.now()}`;

  audit.push(logEntry("agent_task_dispatched", {
    taskId: mockTaskId,
    affectedModules: parsedIssue?.affectedModules ?? [],
  }));

  // 模拟实现结果
  const implementationResult = {
    taskId: mockTaskId,
    changedFiles: [] as string[],
    summary: "Agent 代码实现已完成（mock）",
    testsAdded: 0,
  };

  audit.push(logEntry("agent_implementation_completed", {
    changedFileCount: implementationResult.changedFiles.length,
  }));

  return success(
    { taskId: mockTaskId, implementation: implementationResult },
    75,
    audit
  );
}

/**
 * 步骤 5：测试生成 —— 自动生成测试用例并执行
 *
 * TODO: 调用测试生成服务
 * 当前 mock 实现：返回模拟测试结果
 */
export async function handleTestGenerate(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("TestGenerateHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`自动生成测试: ${context.workflow.id}`);

  // TODO: 实际调用测试生成服务
  // const testResult = await testGenerator.generateAndRun({
  //   orgId: context.orgId,
  //   repoId: context.repoId,
  //   implementationResult: context.completedSteps.find(s => s.stepName === "agent_implement")?.evidence,
  // });

  const testResult = {
    totalTests: 0,
    passedTests: 0,
    failedTests: 0,
    coverage: 0,
    framework: "jest",
    testCode: "",
  };

  audit.push(logEntry("tests_generated", {
    total: testResult.totalTests,
    passed: testResult.passedTests,
    coverage: testResult.coverage,
  }));

  if (testResult.failedTests > 0) {
    audit.push(logEntry("test_failures_detected", {
      failedCount: testResult.failedTests,
    }));
    return failure(
      `${testResult.failedTests} 个测试失败`,
      { testResult },
      audit
    );
  }

  return success(
    { testResult },
    testResult.coverage > 0 ? 85 : 60,
    audit
  );
}

/**
 * 步骤 6：PR 创建 —— 创建 Pull Request 并关联工程计划
 *
 * TODO: 调用 GitHub PR API 创建 PR
 * 当前 mock 实现：生成 PR 元数据
 */
export async function handlePrCreate(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("PrCreateHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`创建 PR: ${context.workflow.id}`);

  // TODO: 实际调用 GitHub API 创建 PR
  // const pr = await githubPrService.createPr({
  //   orgId: context.orgId,
  //   repoId: context.repoId!,
  //   title: prTitle,
  //   body: prBody,
  //   headBranch: branchName,
  //   baseBranch: "main",
  // });

  const mockPrNumber = Math.floor(Math.random() * 9000) + 1000;
  const prUrl = `https://github.com/org/repo/pull/${mockPrNumber}`;

  audit.push(logEntry("pr_created", {
    prNumber: mockPrNumber,
    prUrl,
  }));

  return success(
    {
      prNumber: mockPrNumber,
      prUrl,
      branch: `auto/shipguard-${context.workflow.id.slice(0, 8)}`,
    },
    90,
    audit
  );
}

/**
 * 步骤 7：证据打包 —— 收集所有变更证据并打包
 *
 * TODO: 调用 evidence pack 服务
 * 当前 mock 实现：聚合所有已完成步骤的证据
 */
export async function handleEvidencePack(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("EvidencePackHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`证据打包: ${context.workflow.id}`);

  // 收集所有已完成步骤的证据
  const evidencePackage: Record<string, unknown> = {};
  for (const step of context.completedSteps) {
    evidencePackage[step.stepName] = step.evidence;
  }

  // TODO: 实际调用证据打包服务，生成结构化的 EvidencePack
  // const pack = await evidencePackBuilder.buildFromSteps(context.completedSteps);

  const packSummary = {
    totalSteps: context.completedSteps.length,
    includedEvidence: Object.keys(evidencePackage),
    generatedAt: new Date().toISOString(),
  };

  audit.push(logEntry("evidence_packed", {
    stepCount: packSummary.totalSteps,
    evidenceKeys: packSummary.includedEvidence,
  }));

  return success(
    { evidencePackage, summary: packSummary },
    95,
    audit
  );
}

/**
 * 步骤 8：人工审核 —— 等待人工审批（此 handler 仅设置等待状态）
 *
 * 实际审批通过 approveStep 方法触发，
 * 本 handler 仅标记步骤进入 waiting_approval 状态。
 */
export async function handleHumanReview(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("HumanReviewHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`等待人工审核: ${context.workflow.id}`);

  // 收集审核人需要的信息
  const reviewContext = {
    workflowId: context.workflow.id,
    sourceType: context.workflow.sourceType,
    sourceId: context.workflow.sourceId,
    currentStep: context.stepName,
    prUrl: context.completedSteps
      .find((s) => s.stepName === "pr_create")
      ?.evidence?.prUrl as string | undefined,
    evidenceSummary: context.completedSteps
      .find((s) => s.stepName === "evidence_pack")
      ?.evidence?.summary as Record<string, unknown> | undefined,
  };

  audit.push(logEntry("awaiting_review", {
    workflowId: context.workflow.id,
    prUrl: reviewContext.prUrl ?? "N/A",
  }));

  // 此处不返回 success = true，因为步骤状态为 waiting_approval，
  // 将在 approveStep 中完成。返回 success = false（等待状态），但不视为错误。
  return {
    success: false,
    evidence: { reviewContext },
    confidence: 0,
    auditLog: audit,
    // 注意：引擎会根据此状态将 step status 设为 waiting_approval
  };
}

/**
 * 步骤 9：合并 —— 合并 PR 到目标分支
 *
 * TODO: 调用 GitHub API 合并 PR
 * 当前 mock 实现：返回合并成功结果
 */
export async function handleMerge(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("MergeHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`合并 PR: ${context.workflow.id}`);

  // 从 PR 创建步骤获取 PR 信息
  const prEvidence = context.completedSteps.find(
    (s) => s.stepName === "pr_create"
  )?.evidence;

  const prNumber = prEvidence?.prNumber as number | undefined;

  if (!prNumber) {
    return failure("无法获取 PR 编号，合并失败");
  }

  // TODO: 实际调用 GitHub API 合并 PR
  // const mergeResult = await githubPrService.mergePr({
  //   orgId: context.orgId,
  //   repoId: context.repoId!,
  //   prNumber,
  //   mergeMethod: "squash",
  // });

  audit.push(logEntry("pr_merged", {
    prNumber,
    mergeMethod: "squash",
    mergedAt: new Date().toISOString(),
  }));

  return success(
    { prNumber, mergeMethod: "squash", mergedAt: new Date().toISOString() },
    90,
    audit
  );
}

/**
 * 步骤 10：发布守卫 —— 检查发布守卫条件
 *
 * TODO: 调用 ReleaseGateService 检查发布条件
 * 当前 mock 实现：模拟守卫检查
 */
export async function handleReleaseGuard(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("ReleaseGuardHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`发布守卫检查: ${context.workflow.id}`);

  // TODO: 调用发布守卫服务
  // const guardResult = await releaseGateService.checkGates({
  //   orgId: context.orgId,
  //   repoId: context.repoId!,
  //   releaseId: context.workflow.metadata?.releaseId as string,
  // });

  const guardChecks = [
    { name: "CI 通过", passed: true, detail: "所有 CI 检查已通过" },
    { name: "代码覆盖率", passed: true, detail: "覆盖率 85%（阈值 80%）" },
    { name: "安全扫描", passed: true, detail: "无高危漏洞" },
    { name: "依赖检查", passed: true, detail: "无过期关键依赖" },
  ];

  const allPassed = guardChecks.every((g) => g.passed);

  for (const gc of guardChecks) {
    audit.push(logEntry(gc.passed ? "guard_passed" : "guard_failed", {
      guardName: gc.name,
      detail: gc.detail,
    }));
  }

  if (!allPassed) {
    const failedGuards = guardChecks.filter((g) => !g.passed);
    return failure(
      `发布守卫未通过: ${failedGuards.map((g) => g.name).join(", ")}`,
      { guardChecks },
      audit
    );
  }

  return success(
    { guardChecks, allPassed: true },
    90,
    audit
  );
}

/**
 * 步骤 11：发布观察 —— 部署后监控关键指标
 *
 * TODO: 调用 ObservabilityService 监控指标
 * 当前 mock 实现：模拟观察结果
 */
export async function handleObserve(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("ObserveHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`发布观察: ${context.workflow.id}`);

  // TODO: 调用可观测性服务检查指标
  // const observation = await observabilityService.checkMetrics({
  //   orgId: context.orgId,
  //   deploymentId: context.workflow.metadata?.deploymentId as string,
  //   durationMs: 5 * 60 * 1000, // 观察 5 分钟
  // });

  const observationResult = {
    durationMs: 0,
    errorRate: 0,
    latencyP99: 0,
    anomalyDetected: false,
    metrics: [] as Array<{ name: string; value: number; threshold: number; ok: boolean }>,
    alertsTriggered: 0,
  };

  audit.push(logEntry("observation_completed", {
    errorRate: observationResult.errorRate,
    latencyP99: observationResult.latencyP99,
    anomalyDetected: observationResult.anomalyDetected,
  }));

  if (observationResult.anomalyDetected) {
    audit.push(logEntry("anomaly_detected", {
      alertsTriggered: observationResult.alertsTriggered,
    }));
    return failure(
      `发布观察检测到 ${observationResult.alertsTriggered} 个异常`,
      { observationResult },
      audit
    );
  }

  return success(
    { observationResult },
    80,
    audit
  );
}

/**
 * 步骤 12：发布后报告 —— 生成发布后总结报告
 *
 * TODO: 调用报告生成服务
 * 当前 mock 实现：聚合所有步骤数据生成报告
 */
export async function handlePostReport(
  context: StepHandlerContext
): Promise<StepExecutionResult> {
  const logger = new Logger("PostReportHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`生成发布后报告: ${context.workflow.id}`);

  // 收集所有步骤的摘要数据
  const allStepsSummary = context.completedSteps.map((step) => ({
    stepName: step.stepName,
    status: step.status,
    confidence: step.confidence,
    completedAt: step.completedAt?.toISOString() ?? null,
  }));

  // 标记失败和跳过的步骤
  const failedSteps = allStepsSummary.filter((s) => s.status === "failed");
  const skippedSteps = allStepsSummary.filter((s) => s.status === "skipped");

  // TODO: 调用报告生成服务
  // const report = await reportGenerator.generatePostReleaseReport({
  //   orgId: context.orgId,
  //   workflowId: context.workflow.id,
  //   allSteps: context.completedSteps,
  // });

  const postReleaseReport = {
    workflowId: context.workflow.id,
    generatedAt: new Date().toISOString(),
    totalSteps: context.completedSteps.length,
    successfulSteps: allStepsSummary.filter((s) => s.status === "completed").length,
    failedSteps: failedSteps.length,
    skippedSteps: skippedSteps.length,
    overallConfidence: calculateAverageConfidence(context.completedSteps),
    steps: allStepsSummary,
    summary: "发布后报告已生成（mock）",
  };

  audit.push(logEntry("post_report_generated", {
    totalSteps: postReleaseReport.totalSteps,
    successCount: postReleaseReport.successfulSteps,
    failCount: postReleaseReport.failedSteps,
    overallConfidence: postReleaseReport.overallConfidence,
  }));

  return success(
    { postReleaseReport },
    postReleaseReport.overallConfidence,
    audit
  );
}

// ============================================================================
// Handler 注册表
// ============================================================================

/** 步骤名称到 handler 函数的映射 */
export type StepHandler = (
  context: StepHandlerContext
) => Promise<StepExecutionResult>;

/** handler 注册表 —— 每个 WorkflowStepName 对应一个 handler 函数 */
export const STEP_HANDLERS: Record<
  string,
  StepHandler
> = {
  issue_parse: handleIssueParse,
  plan_generate: handlePlanGenerate,
  risk_assess: handleRiskAssess,
  agent_implement: handleAgentImplement,
  test_generate: handleTestGenerate,
  pr_create: handlePrCreate,
  evidence_pack: handleEvidencePack,
  human_review: handleHumanReview,
  merge: handleMerge,
  release_guard: handleReleaseGuard,
  observe: handleObserve,
  post_report: handlePostReport,
};

/**
 * 获取指定步骤的 handler 函数
 * @param stepName 步骤名称
 * @returns handler 函数，若不存在则返回 undefined
 */
export function getStepHandler(stepName: string): StepHandler | undefined {
  return STEP_HANDLERS[stepName];
}

// ============================================================================
// 私有辅助函数
// ============================================================================

import type { WorkflowStepExecutionRecord } from "./workflow-models";

/**
 * 计算已完成步骤的平均置信度
 */
function calculateAverageConfidence(
  steps: WorkflowStepExecutionRecord[]
): number {
  if (steps.length === 0) return 0;
  const total = steps.reduce((sum, s) => sum + s.confidence, 0);
  return Math.round(total / steps.length);
}
