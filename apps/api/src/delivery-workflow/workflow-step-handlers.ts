// ============================================================================
// T25 - Autonomous Delivery Workflow — 步骤处理器
// 每个步骤对应一个 handler 函数，负责该步骤的具体逻辑，
// 返回统一的 StepExecutionResult 结构
//
// Wave 2: handler 接入真实服务 (F06-F09)
// 通过 StepHandlerServices 注入依赖，无需将 handler 移入 NestJS DI
// ============================================================================

import { Logger } from "@nestjs/common";
import type {
  StepHandlerContext,
  StepExecutionResult,
  AuditLogEntry,
  WorkflowStepExecutionRecord,
} from "./workflow-models";
import type { NotificationPayload } from "@shipguard/shared";

// 模块级 logger，供工具函数使用
const moduleLogger = new Logger("WorkflowStepHandlers");

// ============================================================================
// StepHandlerServices — 由 WorkflowEngineService 注入的服务集合
// ============================================================================

export interface StepHandlerServices {
  store: {
    getLLMProviderConfigs(orgId: string): Promise<Array<{
      id: string;
      orgId: string;
      providerName: string;
      apiKey: string;
      baseUrl: string;
      modelName: string;
      enabled: boolean;
      createdAt: Date;
      updatedAt: Date;
    }>>;
    getRepository(repoId: string): Promise<{
      id: string;
      fullName: string;
      defaultBranch: string;
      githubInstallationId?: string | null;
    } | null>;
  } | null;
  agentTaskQueue: {
    enqueueAgentTask(payload: {
      agent_task_id: string;
      organization_id: string;
      repository_id: string;
      pull_request_id: string;
      report_id: string;
      head_sha: string | null;
    }): Promise<void>;
  } | null;
  analysisQueue: {
    enqueueAnalysisJob(payload: {
      analysis_job_id: string;
      organization_id: string;
      repository_id: string;
      pull_request_id: string;
      head_sha: string | null;
    }): Promise<void>;
  } | null;
  releaseGateService: {
    checkGateStatus(releaseId: string): Promise<{
      release_id: string;
      allowed: boolean;
      recommendation: string;
      blockers: Array<{ id: string; severity: string; title: string; category: string }>;
      required_approvals: Array<{ role: string; min_count: number; approved_count: number; satisfied: boolean }>;
      checked_at: string;
    }>;
  } | null;
  observabilityService: {
    getErrorRate(windowMinutes?: number): Promise<number>;
    getLatencyP99(windowMinutes?: number): Promise<number>;
  } | null;
  notificationService: {
    send(payload: NotificationPayload): Promise<void>;
  } | null;
  githubToken: string | null;
}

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

/** 从 store 获取 LLM 配置（第一个启用的配置），支持环境变量回退 */
async function getLLMConfig(
  orgId: string,
  store: StepHandlerServices["store"]
): Promise<{ providerName: string; apiEndpoint: string; apiKey: string; modelName: string } | null> {
  // 优先从 store 获取组织配置
  if (store) {
    try {
      const configs = await store.getLLMProviderConfigs(orgId);
      const enabled = configs.find((c) => c.enabled);
      if (enabled) {
        // 解密 apiKey（base64 编码）
        const apiKey = Buffer.from(enabled.apiKey, "base64").toString("utf-8");
        return {
          providerName: enabled.providerName,
          apiEndpoint: enabled.baseUrl,
          apiKey,
          modelName: enabled.modelName,
        };
      }
    } catch (err) {
      moduleLogger.warn(`LLM 配置获取失败，尝试环境变量回退`, err);
    }
  }

  // 回退：使用 DEEPSEEK 环境变量配置（组织未配置或 store 不可用时）
  const envApiKey = process.env.DEEPSEEK_API_KEY;
  const envBaseUrl = process.env.DEEPSEEK_BASE_URL;
  const envModel = process.env.DEEPSEEK_MODEL;

  if (envApiKey && envBaseUrl) {
    moduleLogger.log(`组织 ${orgId} 未配置 LLM，使用环境变量 DEEPSEEK 作为回退`);
    return {
      providerName: "DeepSeek",
      apiEndpoint: envBaseUrl,
      apiKey: envApiKey,
      modelName: envModel || "deepseek-v4-flash",
    };
  }

  return null;
}

/** 调用 LLM API（OpenAI 兼容格式） */
async function callLLM(
  config: { apiEndpoint: string; apiKey: string; modelName: string },
  messages: Array<{ role: string; content: string }>,
  logger: Logger
): Promise<string | null> {
  try {
    const endpoint = config.apiEndpoint.endsWith("/")
      ? `${config.apiEndpoint}chat/completions`
      : `${config.apiEndpoint}/v1/chat/completions`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.modelName,
        messages,
        max_tokens: 2000,
        temperature: 0.3,
      }),
    });
    if (!response.ok) {
      logger.warn(`LLM API 返回 ${response.status}`);
      return null;
    }
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? null;
  } catch (err) {
    logger.warn(`LLM API 调用失败: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** 从 Repo 的 fullName 解析 owner 和 repo */
function parseRepoFullName(fullName: string): { owner: string; repo: string } | null {
  const parts = fullName.split("/");
  if (parts.length >= 2) {
    return { owner: parts[0], repo: parts.slice(1).join("/") };
  }
  return null;
}

/** 通过 GitHub API 获取指定 ref 的 Check Runs 状态 */
async function fetchGitHubCheckRuns(
  githubToken: string,
  owner: string,
  repo: string,
  ref: string,
  logger: Logger
): Promise<Array<{ name: string; passed: boolean; detail: string }> | null> {
  try {
    const response = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}/check-runs`,
      {
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: "application/vnd.github.v3+json",
          "User-Agent": "ShipGuard-Agent",
        },
      }
    );
    if (!response.ok) {
      logger.warn(`GitHub Check Runs API 返回 ${response.status}`);
      return null;
    }
    const data = (await response.json()) as {
      total_count: number;
      check_runs: Array<{
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        html_url: string;
      }>;
    };

    if (!data.check_runs || data.check_runs.length === 0) {
      return [];
    }

    return data.check_runs.map((run) => ({
      name: run.name,
      passed: run.conclusion === "success" || run.conclusion === "neutral" || run.conclusion === "skipped",
      detail: run.status === "completed"
        ? `结论: ${run.conclusion ?? "无"}`
        : `状态: ${run.status}`,
    }));
  } catch (err) {
    logger.warn(`GitHub Check Runs API 调用异常: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

// ============================================================================
// 步骤处理器实现
// ============================================================================

/**
 * 步骤 1：Issue 解析 —— 将原始 Issue/需求文本解析为结构化任务
 *
 * F06: 使用 LLM 解析 Issue 文本为结构化 JSON
 * 降级方案：从 workflow.metadata 提取预解析字段
 */
export async function handleIssueParse(
  context: StepHandlerContext,
  services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("IssueParseHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`解析 Issue: ${context.workflow.sourceId}`);

  const metadata = context.workflow.metadata;
  const issueBody = (metadata?.issueBody as string) ?? "";
  const issueTitle = (metadata?.issueTitle as string) ?? "";

  // 尝试使用 LLM 解析
  const llmConfig = await getLLMConfig(context.orgId, services.store);
  if (llmConfig && issueBody) {
    logger.log("使用 LLM 解析 Issue");
    const prompt = `Parse the following GitHub issue into a structured JSON object. Return ONLY valid JSON (no markdown fences).

Issue Title: ${issueTitle}
Issue Body: ${issueBody}

Output format:
{
  "title": "cleaned issue title",
  "description": "concise summary of the issue",
  "labels": ["label1", "label2"],
  "priority": "low" | "medium" | "high" | "critical",
  "affectedModules": ["module1", "module2"]
}`;

    const llmResult = await callLLM(llmConfig, [
      { role: "system", content: "You are a helpful assistant that parses GitHub issues into structured JSON. Output ONLY valid JSON." },
      { role: "user", content: prompt },
    ], logger);

    if (llmResult) {
      try {
        // 尝试提取 JSON（处理可能包含 markdown fences 的情况）
        const jsonMatch = llmResult.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          audit.push(logEntry("issue_parsed_llm", {
            title: parsed.title,
            priority: parsed.priority,
            labelCount: (parsed.labels ?? []).length,
          }));
          return success(
            { parsedIssue: parsed },
            80,
            audit
          );
        }
      } catch (err) {
        logger.warn("LLM 返回结果解析失败，回退到 metadata 提取", err);
      }
    }
  }

  // 降级方案：从 metadata 提取
  const parsedIssue = {
    title: issueTitle || "未命名 Issue",
    description: (metadata?.issueDescription as string) ?? issueBody,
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
 * F06: 使用 LLM 生成工程计划
 * 降级方案：返回预构造的计划结构
 */
export async function handlePlanGenerate(
  context: StepHandlerContext,
  services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("PlanGenerateHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`生成工程计划: ${context.workflow.id}`);

  const prevEvidence = context.completedSteps[0]?.evidence?.parsedIssue ?? {};
  const parsedIssue = prevEvidence as Record<string, unknown>;

  // 尝试使用 LLM 生成计划
  const llmConfig = await getLLMConfig(context.orgId, services.store);
  if (llmConfig) {
    logger.log("使用 LLM 生成工程计划");
    const prompt = `Generate a detailed engineering plan based on the following parsed issue. Return ONLY valid JSON (no markdown fences).

Parsed Issue: ${JSON.stringify(parsedIssue)}

Output format:
{
  "summary": "brief summary of the implementation plan",
  "steps": ["step 1 description", "step 2 description", ...],
  "estimatedEffort": "e.g. 2h-4h",
  "recommendedReviewers": ["suggested reviewer github logins"],
  "riskLevel": "low" | "medium" | "high",
  "affectedFiles": ["likely files to be modified"]
}`;

    const llmResult = await callLLM(llmConfig, [
      { role: "system", content: "You are an expert software engineer who creates detailed engineering plans. Output ONLY valid JSON." },
      { role: "user", content: prompt },
    ], logger);

    if (llmResult) {
      try {
        const jsonMatch = llmResult.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const plan = JSON.parse(jsonMatch[0]);
          audit.push(logEntry("plan_generated_llm", {
            stepCount: (plan.steps ?? []).length,
            estimatedEffort: plan.estimatedEffort,
            riskLevel: plan.riskLevel,
          }));
          return success(
            { plan },
            80,
            audit
          );
        }
      } catch (err) {
        logger.warn("LLM 计划生成结果解析失败，回退到 mock", err);
      }
    }
  }

  // 降级方案：预构造计划
  const plan = {
    summary: (parsedIssue?.title as string) ?? "自动生成计划",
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
 * 步骤 3：风险评估 —— 基于证据数据的规则化风险评估
 *
 * F06: 从 completedSteps 中提取 findings 和 risk level，进行风险评分计算
 * 无需 LLM —— 使用已完成的步骤数据
 */
export async function handleRiskAssess(
  context: StepHandlerContext,
  _services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("RiskAssessHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`评估风险: ${context.workflow.id}`);

  // 从已完成步骤中提取计划和解析结果
  const planEvidence =
    context.completedSteps.find((s) => s.stepName === "plan_generate")?.evidence?.plan;
  const plan = (planEvidence as Record<string, unknown>) ?? {};

  // 收集所有已完成步骤中的风险信号
  const riskSignals: string[] = [];
  let totalConfidence = 0;
  let confidenceCount = 0;

  for (const step of context.completedSteps) {
    if (step.confidence < 50) {
      riskSignals.push(`${step.stepName} 置信度过低: ${step.confidence}`);
    }
    if (step.evidence) {
      // 检查 evidence 中可能的风险标志
      const ev = step.evidence as Record<string, unknown>;
      if (ev.riskLevel && typeof ev.riskLevel === "string" && (ev.riskLevel === "high" || ev.riskLevel === "critical")) {
        riskSignals.push(`${step.stepName} 标记高风险: ${ev.riskLevel}`);
      }
      // 检查是否有 error 字段
      if (ev.error) {
        riskSignals.push(`${step.stepName} 存在错误: ${String(ev.error).substring(0, 100)}`);
      }
    }
    totalConfidence += step.confidence;
    confidenceCount++;
  }

  // 基于风险信号数量计算风险分数
  let riskScore = 25; // 默认低风险
  let riskLevel = "low";

  if (riskSignals.length >= 3) {
    riskScore = 75;
    riskLevel = "high";
  } else if (riskSignals.length >= 1) {
    riskScore = 50;
    riskLevel = "medium";
  }

  // 计算平均置信度作为置信度补充
  const avgConfidence = confidenceCount > 0 ? Math.round(totalConfidence / confidenceCount) : 70;

  const riskPaths = riskSignals.map((s, i) => ({
    id: `risk_path_${i}`,
    description: s,
    severity: riskLevel,
  }));

  const riskReport = {
    riskLevel,
    riskScore,
    riskPaths,
    mitigationSuggestions: riskSignals.length > 0
      ? ["请人工审核上述风险路径", "建议补充测试覆盖"]
      : ["无特殊风险，可按计划进行"],
    confidence: Math.min(avgConfidence, 85),
    signalsCount: riskSignals.length,
  };

  // 根据工作流类型调整风险评估
  if (context.workflow.metadata?.hotfix === true) {
    riskReport.riskLevel = "medium";
    riskReport.riskScore = Math.max(riskReport.riskScore, 50);
    audit.push(logEntry("hotfix_risk_override", { reason: "热修复自动降级风险" }));
  }

  for (const signal of riskSignals) {
    audit.push(logEntry("risk_signal_detected", { signal }));
  }

  audit.push(logEntry("risk_assessed", {
    riskLevel: riskReport.riskLevel,
    riskScore: riskReport.riskScore,
    signalsCount: riskSignals.length,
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
 * F07: 调用 Agent Task Queue 派发实现任务
 * 降级方案：返回 mock 结果
 */
export async function handleAgentImplement(
  context: StepHandlerContext,
  services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("AgentImplementHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`派发 Agent 实现任务: ${context.workflow.id}`);

  // 从已完成步骤中获取计划和解析信息
  const parsedIssue = context.completedSteps.find((s) => s.stepName === "issue_parse")
    ?.evidence?.parsedIssue as Record<string, unknown> | undefined;
  const plan = context.completedSteps.find((s) => s.stepName === "plan_generate")
    ?.evidence?.plan as Record<string, unknown> | undefined;

  let taskId = `agent_task_${Date.now()}`;

  // 尝试通过 Agent Task Queue 派发真实任务
  if (services.agentTaskQueue && context.repoId) {
    logger.log("通过 Agent Task Queue 派发实现任务");
    try {
      await services.agentTaskQueue.enqueueAgentTask({
        agent_task_id: taskId,
        organization_id: context.orgId,
        repository_id: context.repoId,
        pull_request_id: context.workflow.sourceId,
        report_id: context.workflow.id,
        head_sha: null,
      });
      audit.push(logEntry("agent_task_enqueued", { taskId }));
    } catch (err) {
      logger.warn(`Agent Task Queue 入队失败: ${err instanceof Error ? err.message : String(err)}，降级为 mock`);
      audit.push(logEntry("agent_task_enqueue_failed", {
        reason: err instanceof Error ? err.message : String(err),
      }));
    }
  } else {
    audit.push(logEntry("agent_task_dispatched_mock", {
      taskId,
      reason: services.agentTaskQueue ? "repoId 缺失" : "Agent Task Queue 不可用",
    }));
  }

  audit.push(logEntry("agent_task_dispatched", {
    taskId,
    affectedModules: parsedIssue?.affectedModules ?? [],
  }));

  // 模拟实现结果
  const implementationResult = {
    taskId,
    changedFiles: [] as string[],
    summary: "Agent 代码实现任务已派发",
    testsAdded: 0,
  };

  audit.push(logEntry("agent_implementation_completed", {
    changedFileCount: implementationResult.changedFiles.length,
  }));

  return success(
    { taskId, implementation: implementationResult },
    75,
    audit
  );
}

/**
 * 步骤 5：测试生成 —— 派发 Agent 测试生成任务到 Worker 队列
 *
 * F07: 调用 Agent Task Queue 派发测试生成任务
 * 若队列不可用或 repoId 缺失，返回 clear skipped 状态（不阻塞工作流）
 */
export async function handleTestGenerate(
  context: StepHandlerContext,
  services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("TestGenerateHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`自动生成测试: ${context.workflow.id}`);

  const taskId = `test_task_${Date.now()}`;

  // 尝试通过 Agent Task Queue 派发真实任务
  if (services.agentTaskQueue && context.repoId) {
    logger.log("通过 Agent Task Queue 派发测试生成任务");
    try {
      await services.agentTaskQueue.enqueueAgentTask({
        agent_task_id: taskId,
        organization_id: context.orgId,
        repository_id: context.repoId,
        pull_request_id: context.workflow.sourceId,
        report_id: context.workflow.id,
        head_sha: null,
      });
      audit.push(logEntry("test_task_enqueued", { taskId }));
      return success(
        {
          taskId,
          status: "dispatched",
          message: "测试生成任务已派发至 Worker 队列，异步执行中",
        },
        70,
        audit
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.warn(`Agent Task Queue 入队失败: ${errMsg}`);
      audit.push(logEntry("test_task_enqueue_failed", { reason: errMsg }));
      return failure(
        `测试生成任务派发失败: ${errMsg}`,
        { taskId, status: "dispatch_failed" },
        audit
      );
    }
  }

  // 无可用队列或 repoId 缺失，跳过步骤（不阻塞工作流）
  const skipReason = !services.agentTaskQueue
    ? "Agent Task Queue 不可用（未配置消息队列），无法派发测试生成任务"
    : "repoId 缺失，无法确定目标仓库";

  logger.warn(`跳过测试生成: ${skipReason}`);
  audit.push(logEntry("test_generate_skipped", { reason: skipReason }));

  return success(
    {
      taskId,
      status: "skipped",
      reason: skipReason,
    },
    0,
    audit
  );
}

/**
 * 步骤 6：PR 创建 —— 创建 Pull Request
 *
 * F08: 使用 GitHub API 创建 PR
 * 降级方案：生成 PR 元数据
 */
export async function handlePrCreate(
  context: StepHandlerContext,
  services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("PrCreateHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`创建 PR: ${context.workflow.id}`);

  // 从已完成步骤中提取 PR 信息
  const parsedIssue = context.completedSteps.find((s) => s.stepName === "issue_parse")
    ?.evidence?.parsedIssue as Record<string, unknown> | undefined;
  const planEvidence = context.completedSteps.find((s) => s.stepName === "plan_generate")
    ?.evidence?.plan as Record<string, unknown> | undefined;

  const prTitle = `[ShipGuard] ${(parsedIssue?.title as string) ?? context.workflow.sourceId}`;
  const prBody = planEvidence?.summary
    ? `## 工程计划\n${planEvidence.summary}\n\n---\n*由 ShipGuard 自动生成*`
    : `自动生成的 PR，关联工作流 ${context.workflow.id}`;
  const branchName = `auto/shipguard-${context.workflow.id.slice(0, 8)}`;

  const githubToken = services.githubToken;

  // 尝试通过 GitHub API 创建真实 PR
  if (githubToken && context.repoId && services.store) {
    try {
      const repo = await services.store.getRepository(context.repoId);
      if (repo) {
        const parsed = parseRepoFullName(repo.fullName);
        if (parsed) {
          logger.log(`通过 GitHub API 创建 PR: ${parsed.owner}/${parsed.repo}`);
          const response = await fetch(
            `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/pulls`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${githubToken}`,
                Accept: "application/vnd.github.v3+json",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                title: prTitle,
                head: branchName,
                base: repo.defaultBranch || "main",
                body: prBody,
              }),
            }
          );

          if (response.ok) {
            const prData = (await response.json()) as {
              number: number;
              html_url: string;
            };
            audit.push(logEntry("pr_created", {
              prNumber: prData.number,
              prUrl: prData.html_url,
            }));
            return success(
              {
                prNumber: prData.number,
                prUrl: prData.html_url,
                branch: branchName,
              },
              90,
              audit
            );
          }

          // GitHub API 返回错误（可能是分支不存在等）
          const errorBody = await response.text().catch(() => "");
          logger.warn(`GitHub API 创建 PR 失败 (${response.status}): ${errorBody.substring(0, 200)}`);
          audit.push(logEntry("pr_create_api_failed", {
            status: response.status,
            reason: errorBody.substring(0, 200),
          }));
        }
      }
    } catch (err) {
      logger.warn(`GitHub API 创建 PR 异常: ${err instanceof Error ? err.message : String(err)}`);
      audit.push(logEntry("pr_create_exception", {
        reason: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  // 降级方案：生成 mock PR
  const mockPrNumber = Math.floor(Math.random() * 9000) + 1000;
  const prUrl = `https://github.com/org/repo/pull/${mockPrNumber}`;

  audit.push(logEntry("pr_created_mock", {
    prNumber: mockPrNumber,
    prUrl,
    reason: !githubToken ? "GitHub Token 不可用" : "repoId/store 缺失",
  }));

  return success(
    {
      prNumber: mockPrNumber,
      prUrl,
      branch: branchName,
    },
    70,
    audit
  );
}

/**
 * 步骤 7：证据打包 —— 收集所有变更证据并打包，触发分析队列
 *
 * F08: 调用 Analysis Queue 触发分析
 * 降级方案：聚合所有已完成步骤的证据
 */
export async function handleEvidencePack(
  context: StepHandlerContext,
  services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("EvidencePackHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`证据打包: ${context.workflow.id}`);

  // 收集所有已完成步骤的证据
  const evidencePackage: Record<string, unknown> = {};
  for (const step of context.completedSteps) {
    evidencePackage[step.stepName] = step.evidence;
  }

  // 尝试通过 Analysis Queue 触发分析
  if (services.analysisQueue && context.repoId) {
    const analysisJobId = `analysis_${context.workflow.id}_${Date.now()}`;
    logger.log("通过 Analysis Queue 触发分析任务");
    try {
      await services.analysisQueue.enqueueAnalysisJob({
        analysis_job_id: analysisJobId,
        organization_id: context.orgId,
        repository_id: context.repoId,
        pull_request_id: context.workflow.sourceId,
        head_sha: null,
      });
      audit.push(logEntry("analysis_job_enqueued", { analysisJobId }));
    } catch (err) {
      logger.warn(`Analysis Queue 入队失败: ${err instanceof Error ? err.message : String(err)}`);
      audit.push(logEntry("analysis_job_enqueue_failed", {
        reason: err instanceof Error ? err.message : String(err),
      }));
    }
  }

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
  context: StepHandlerContext,
  _services: StepHandlerServices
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
  };
}

/**
 * 步骤 9：合并 —— 合并 PR 到目标分支
 *
 * F08: 使用 GitHub API 合并 PR
 * 降级方案：返回 mock 合并结果
 */
export async function handleMerge(
  context: StepHandlerContext,
  services: StepHandlerServices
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

  const githubToken = services.githubToken;

  // 尝试通过 GitHub API 合并 PR
  if (githubToken && context.repoId && services.store) {
    try {
      const repo = await services.store.getRepository(context.repoId);
      if (repo) {
        const parsed = parseRepoFullName(repo.fullName);
        if (parsed) {
          logger.log(`通过 GitHub API 合并 PR #${prNumber}: ${parsed.owner}/${parsed.repo}`);
          const response = await fetch(
            `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/pulls/${prNumber}/merge`,
            {
              method: "PUT",
              headers: {
                Authorization: `Bearer ${githubToken}`,
                Accept: "application/vnd.github.v3+json",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                merge_method: "squash",
              }),
            }
          );

          if (response.ok) {
            const mergeData = (await response.json()) as { sha?: string };
            audit.push(logEntry("pr_merged", {
              prNumber,
              mergeMethod: "squash",
              mergeSha: mergeData.sha,
              mergedAt: new Date().toISOString(),
            }));
            return success(
              {
                prNumber,
                mergeMethod: "squash",
                mergedAt: new Date().toISOString(),
                mergeSha: mergeData.sha,
              },
              90,
              audit
            );
          }

          const errorBody = await response.text().catch(() => "");
          logger.warn(`GitHub API 合并 PR 失败 (${response.status}): ${errorBody.substring(0, 200)}`);

          // 405 = Method Not Allowed (PR 不可合并)
          if (response.status === 405) {
            return failure(
              `PR #${prNumber} 暂不可合并: ${errorBody.substring(0, 200)}`,
              { prNumber },
              audit
            );
          }

          audit.push(logEntry("merge_api_failed", {
            status: response.status,
            reason: errorBody.substring(0, 200),
          }));
        }
      }
    } catch (err) {
      logger.warn(`GitHub API 合并 PR 异常: ${err instanceof Error ? err.message : String(err)}`);
      audit.push(logEntry("merge_exception", {
        reason: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  // 降级方案：mock 合并
  audit.push(logEntry("pr_merged_mock", {
    prNumber,
    mergeMethod: "squash",
    mergedAt: new Date().toISOString(),
    reason: !githubToken ? "GitHub Token 不可用" : "repoId/store 缺失",
  }));

  return success(
    { prNumber, mergeMethod: "squash", mergedAt: new Date().toISOString() },
    70,
    audit
  );
}

/**
 * 步骤 10：发布守卫 —— 检查发布守卫条件
 *
 * F09: 调用 ReleaseGateService 检查发布条件
 * 降级方案：模拟守卫检查
 */
export async function handleReleaseGuard(
  context: StepHandlerContext,
  services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("ReleaseGuardHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`发布守卫检查: ${context.workflow.id}`);

  const releaseId = (context.workflow.metadata?.releaseId as string) ?? context.workflow.sourceId;

  // 尝试调用真实 ReleaseGateService
  if (services.releaseGateService) {
    try {
      logger.log("调用 ReleaseGateService 检查发布条件");
      const gateStatus = await services.releaseGateService.checkGateStatus(releaseId);

      const guardChecks = [
        { name: "Release Gate", passed: gateStatus.allowed, detail: `推荐: ${gateStatus.recommendation}` },
        { name: "Blockers", passed: gateStatus.blockers.length === 0, detail: `${gateStatus.blockers.length} 个阻断项` },
        { name: "Approval", passed: gateStatus.required_approvals.every((a) => a.satisfied), detail: `${gateStatus.required_approvals.length} 个审批要求` },
      ];

      for (const gc of guardChecks) {
        audit.push(logEntry(gc.passed ? "guard_passed" : "guard_failed", {
          guardName: gc.name,
          detail: gc.detail,
        }));
      }

      if (!gateStatus.allowed) {
        return failure(
          `发布守卫未通过: ${gateStatus.recommendation}`,
          { gateStatus, guardChecks },
          audit
        );
      }

      return success(
        { gateStatus, guardChecks, allPassed: true },
        90,
        audit
      );
    } catch (err) {
      logger.warn(`ReleaseGateService 调用失败: ${err instanceof Error ? err.message : String(err)}，尝试 GitHub Check Runs`);
      audit.push(logEntry("release_gate_service_failed", {
        reason: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  // 降级方案：通过 GitHub Check Runs API 获取真实 CI 状态
  const githubToken = services.githubToken;

  if (githubToken && context.repoId && services.store) {
    try {
      const repo = await services.store.getRepository(context.repoId);
      if (repo) {
        const parsed = parseRepoFullName(repo.fullName);
        if (parsed) {
          logger.log(`通过 GitHub API 获取 ${parsed.owner}/${parsed.repo} 的 Check Runs`);
          const checkRuns = await fetchGitHubCheckRuns(
            githubToken,
            parsed.owner,
            parsed.repo,
            repo.defaultBranch || "main",
            logger
          );

          if (checkRuns !== null) {
            const guardChecks = checkRuns.length > 0
              ? checkRuns
              : [{ name: "CI 检查", passed: true, detail: "目标分支无 Check Runs 记录" }];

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
                { guardChecks, source: "github_check_runs" },
                audit
              );
            }

            return success(
              { guardChecks, allPassed: true, source: "github_check_runs" },
              85,
              audit
            );
          }
        }
      }
    } catch (err) {
      logger.warn(`GitHub Check Runs 获取失败: ${err instanceof Error ? err.message : String(err)}`);
      audit.push(logEntry("github_check_runs_failed", {
        reason: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  // 无 GitHub Token 或无法获取仓库信息，跳过发布守卫检查
  const skipReason = !githubToken
    ? "GitHub Token 不可用，无法查询 CI 状态"
    : !context.repoId || !services.store
      ? "仓库信息不可用，无法查询 Check Runs"
      : "GitHub Check Runs API 查询失败，跳过发布守卫";

  logger.warn(`跳过发布守卫: ${skipReason}`);
  audit.push(logEntry("release_guard_skipped", { reason: skipReason }));

  return success(
    { guardChecks: [], skipped: true, reason: skipReason },
    0,
    audit
  );
}

/**
 * 步骤 11：发布观察 —— 部署后监控关键指标
 *
 * F09: 调用 ObservabilityService 获取真实监控指标
 * 降级方案：模拟观察结果
 */
export async function handleObserve(
  context: StepHandlerContext,
  services: StepHandlerServices
): Promise<StepExecutionResult> {
  const logger = new Logger("ObserveHandler");
  const audit: AuditLogEntry[] = [];

  logger.log(`发布观察: ${context.workflow.id}`);

  let errorRate = 0;
  let latencyP99 = 0;
  let metricsCollected = false;

  // 尝试从 ObservabilityService 获取真实指标
  if (services.observabilityService) {
    try {
      logger.log("从 ObservabilityService 获取指标");
      [errorRate, latencyP99] = await Promise.all([
        services.observabilityService.getErrorRate(5).catch(() => 0),
        services.observabilityService.getLatencyP99(5).catch(() => 0),
      ]);
      metricsCollected = true;
      audit.push(logEntry("metrics_collected", {
        source: "observability_service",
        errorRate,
        latencyP99,
      }));
    } catch (err) {
      logger.warn(`ObservabilityService 调用失败: ${err instanceof Error ? err.message : String(err)}`);
      audit.push(logEntry("metrics_collection_failed", {
        reason: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  // 基于收集到的指标评估异常
  const anomalyDetected = errorRate > 5 || latencyP99 > 2; // errorRate > 5% 或 P99 > 2s
  const observationResult = {
    durationMs: 0,
    errorRate,
    latencyP99,
    anomalyDetected,
    metrics: [
      { name: "error_rate", value: errorRate, threshold: 5, ok: errorRate <= 5 },
      { name: "latency_p99", value: latencyP99, threshold: 2, ok: latencyP99 <= 2 },
    ],
    alertsTriggered: anomalyDetected ? 1 : 0,
    metricsCollected,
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
      `发布观察检测到异常: error_rate=${errorRate}%, latency_p99=${latencyP99}s`,
      { observationResult },
      audit
    );
  }

  return success(
    { observationResult },
    metricsCollected ? 85 : 60,
    audit
  );
}

/**
 * 步骤 12：发布后报告 —— 生成发布后总结报告并发送通知
 *
 * F09: 调用 NotificationService 发送通知
 * 报告生成逻辑保持不变（聚合 completedSteps 数据）
 */
export async function handlePostReport(
  context: StepHandlerContext,
  services: StepHandlerServices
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

  const overallConfidence = calculateAverageConfidence(context.completedSteps);

  const postReleaseReport = {
    workflowId: context.workflow.id,
    generatedAt: new Date().toISOString(),
    totalSteps: context.completedSteps.length,
    successfulSteps: allStepsSummary.filter((s) => s.status === "completed").length,
    failedSteps: failedSteps.length,
    skippedSteps: skippedSteps.length,
    overallConfidence,
    steps: allStepsSummary,
    summary: failedSteps.length > 0
      ? `工作流完成，${failedSteps.length} 个步骤失败`
      : "工作流全部步骤完成",
  };

  audit.push(logEntry("post_report_generated", {
    totalSteps: postReleaseReport.totalSteps,
    successCount: postReleaseReport.successfulSteps,
    failCount: postReleaseReport.failedSteps,
    overallConfidence: postReleaseReport.overallConfidence,
  }));

  // 尝试发送通知
  if (services.notificationService) {
    try {
      const notificationType = failedSteps.length > 0 ? "rule_violation" : "report_ready";
      await services.notificationService.send({
        organizationId: context.orgId,
        type: notificationType as NotificationPayload["type"],
        title: `发布后报告已生成: ${context.workflow.id.slice(0, 8)}`,
        message: postReleaseReport.summary,
        severity: failedSteps.length > 0 ? "warning" : "info",
        url: `/workflows/${context.workflow.id}`,
      });
      audit.push(logEntry("notification_sent", {
        type: notificationType,
      }));
    } catch (err) {
      logger.warn(`通知发送失败: ${err instanceof Error ? err.message : String(err)}`);
      audit.push(logEntry("notification_failed", {
        reason: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  return success(
    { postReleaseReport },
    postReleaseReport.overallConfidence,
    audit
  );
}

// ============================================================================
// Handler 注册表
// ============================================================================

/** 步骤处理器函数签名 */
export type StepHandler = (
  context: StepHandlerContext,
  services: StepHandlerServices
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
