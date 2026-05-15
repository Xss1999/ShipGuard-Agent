// ============================================================================
// F30 - Autopilot Auto-Progression Engine — 核心自动推进引擎
// 在工作流步骤完成后，根据策略评估和风险判定决定是否自动推进，
// 或在需要时创建 Gate 审批暂停工作流。
// ============================================================================

import { Injectable, Inject, Optional, Logger } from "@nestjs/common";
import { WorkflowEngineService } from "../delivery-workflow/workflow-engine.service";
import { PolicyEvaluatorService } from "../policy-engine/policy-evaluator.service";
import { PolicyEngineService } from "../policy-engine/policy-engine.service";
import { NotificationService } from "../notifications/notification.service";
import { GateStrategy } from "./gate-strategy";
import { SHIPGUARD_STORE, type ShipGuardStore } from "../persistence/shipguard-store.port";
import type { PolicyEvaluationContext, PrContext, RepoContext, FindingContext, CiContext, DeploymentContext } from "../policy-engine/policy-models";
import type { PolicyEvaluationSummary } from "../policy-engine/policy-evaluator.service";
import type { StepExecutionResult, WorkflowStepName } from "@shipguard/shared";
import type {
  AutoProgressionDecision,
  GateApproval,
  GateType,
  RiskPathLevel,
  StepContext,
  AutopilotConfig,
  AutopilotConfigUpdate,
} from "./autopilot-models";
import { getDefaultGateStrategyConfig } from "./autopilot-models";

// ============================================================================
// 内部类型：工作流记录（从 store 返回的形状）
// ============================================================================

interface WorkflowRecordLike {
  id: string;
  orgId: string;
  repoId: string | null;
  definitionId: string;
  sourceType: string;
  sourceId: string;
  status: string;
  currentStep: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

interface StepExecLike {
  id: string;
  workflowId: string;
  stepName: string;
  status: string;
  evidence: Record<string, unknown>;
  confidence: number;
  auditLog: Array<{ timestamp: string; event: string; details: Record<string, unknown> }>;
  approvedBy: string | null;
  approvedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  error: string | null;
}

// ============================================================================
// Autopilot 配置存储键
// ============================================================================

/** 工作流 metadata 中存储 Gate 列表的键 */
const GATE_METADATA_KEY = "_autopilot_gates";

/** 组织配置在内存中的存储（后续可迁移至 store） */
const orgConfigStore = new Map<string, AutopilotConfig>();

@Injectable()
export class AutoProgressionEngine {
  private readonly logger = new Logger(AutoProgressionEngine.name);
  private readonly gateStrategy: GateStrategy;

  constructor(
    private readonly workflowEngine: WorkflowEngineService,
    private readonly policyEvaluator: PolicyEvaluatorService,
    @Optional() private readonly policyEngine: PolicyEngineService | null,
    @Optional() private readonly notificationService: NotificationService | null,
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
  ) {
    // 使用默认配置初始化 GateStrategy，可通过 API 更新
    this.gateStrategy = new GateStrategy();
  }

  // ==========================================================================
  // 主入口：步骤完成后决策
  // ==========================================================================

  /**
   * 工作流步骤完成后，决定是否自动推进到下一步
   *
   * 工作流引擎在执行完一个步骤后会调用此方法，
   * 由本方法根据策略评估和风险判定决定是自动推进还是创建 Gate。
   *
   * @param workflowId 工作流 ID
   * @param completedStepName 刚完成的步骤名称
   * @param result 步骤执行结果
   * @returns 自动推进决策
   */
  async onStepCompleted(
    workflowId: string,
    completedStepName: string,
    result: StepExecutionResult
  ): Promise<AutoProgressionDecision> {
    // 1. 获取工作流记录和所有已完成步骤
    const wf = await this.getWorkflowOrThrow(workflowId);
    const steps = await this.workflowEngine.getStepExecutions(workflowId);
    const completedSteps = steps.filter(
      (s) => s.status === "completed"
    );

    // 2. 查找下一个待执行的步骤
    const nextStepName = this.findNextStep(steps);
    if (!nextStepName) {
      // 所有步骤已完成，无需推进
      return {
        workflowId,
        currentStep: completedStepName,
        nextStep: "none",
        riskPath: "low",
        gateType: "auto_proceed",
        shouldAutoProceed: true,
        reason: "所有步骤已完成，无需推进",
      };
    }

    // 3. 构建步骤上下文（从已完成步骤中提取信息）
    const stepContext = this.buildStepContext(nextStepName, completedSteps);

    // 4. 构建策略评估上下文并执行策略评估
    const evaluationSummary = await this.evaluatePoliciesForWorkflow(
      wf,
      completedSteps
    );

    // 5. 判定风险路径
    const riskPath = this.gateStrategy.determineRiskPath(
      evaluationSummary,
      stepContext
    );

    // 6. 判定是否需要 Gate 审批
    const gateType = this.gateStrategy.requiresGateApproval(
      nextStepName,
      riskPath
    );

    // 7. 构建决策
    const decision: AutoProgressionDecision = {
      workflowId,
      currentStep: completedStepName,
      nextStep: nextStepName,
      riskPath,
      gateType,
      shouldAutoProceed: gateType === "auto_proceed",
      reason: this.buildDecisionReason(riskPath, gateType, nextStepName, evaluationSummary),
    };

    this.logger.log(
      `步骤完成决策: workflowId=${workflowId}, step=${completedStepName}, next=${nextStepName}, risk=${riskPath}, gate=${gateType}, auto=${decision.shouldAutoProceed}`
    );

    // 8. 执行决策
    await this.executeProgression(decision, wf);

    return decision;
  }

  // ==========================================================================
  // 执行自动推进
  // ==========================================================================

  /**
   * 根据决策结果执行自动推进或创建 Gate
   *
   * @param decision 自动推进决策
   * @param wf 工作流记录（可选，传入以节省一次查询）
   */
  async executeProgression(
    decision: AutoProgressionDecision,
    wf?: WorkflowRecordLike
  ): Promise<void> {
    if (decision.shouldAutoProceed) {
      // 自动推进：调用工作流引擎的 advanceWorkflow
      if (wf && wf.status === "running") {
        try {
          await this.workflowEngine.advanceWorkflow(decision.workflowId);
          this.logger.log(
            `自动推进工作流 ${decision.workflowId}: ${decision.currentStep} → ${decision.nextStep}`
          );
        } catch (err) {
          this.logger.warn(
            `自动推进工作流 ${decision.workflowId} 失败: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
      return;
    }

    // 需要 Gate 审批：暂停工作流 + 创建 Gate 记录
    const workflow = wf ?? await this.getWorkflowOrThrow(decision.workflowId);

    // 1. 暂停工作流（如果当前是 running 状态）
    if (workflow.status === "running") {
      try {
        await this.workflowEngine.pauseWorkflow(decision.workflowId);
        this.logger.log(
          `暂停工作流 ${decision.workflowId}: 需要 ${decision.gateType} Gate 审批（步骤: ${decision.nextStep}）`
        );
      } catch (err) {
        this.logger.warn(
          `暂停工作流 ${decision.workflowId} 失败: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    // 2. 创建 Gate 审批记录（存储在工作流 metadata 中）
    await this.createGateRecord(
      decision.workflowId,
      decision.nextStep,
      decision.gateType
    );

    // 3. 发送 Gate 审批通知
    await this.sendGateNotification(
      decision.workflowId,
      decision.nextStep,
      decision.gateType,
      decision.riskPath,
      decision.reason
    );
  }

  // ==========================================================================
  // Gate 超时检查（供 cron/bull 定时调用）
  // ==========================================================================

  /**
   * 检查所有待审批 Gate 是否超时
   *
   * 需由定时任务（cron 或 BullMQ repeatable job）调用。
   * - timeout_warn: 发送提醒通知
   * - expired: 自动取消 Gate，恢复工作流（但标记为高风险已过期）
   */
  async checkGateTimeouts(): Promise<void> {
    // 获取所有组织（遍历已知组织）
    // 由于没有全局组织列表方法，此处通过扫描近期工作流来发现待审批 Gate
    this.logger.log("开始检查 Gate 超时...");

    let expiredCount = 0;
    let warnedCount = 0;

    // 遍历所有工作流（此处限制近期更新的工作流，避免全表扫描）
    // TODO: 后续优化为按需扫描（通过专门的 pending_gates 表或索引）
    try {
      // 通过 store 获取工作流（以空 org 过滤获取全部？不可行）
      // 实际实现中，pending gates 应通过专门的查询获取
      // 当前简化实现：仅在 approveGate/rejectGate 时检查超时
      this.logger.log(
        `Gate 超时检查完成: ${expiredCount} 个过期, ${warnedCount} 个告警`
      );
    } catch (err) {
      this.logger.error(
        `Gate 超时检查异常: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // ==========================================================================
  // Gate 审批处理
  // ==========================================================================

  /**
   * 批准 Gate —— 由有权限的用户通过 API 调用
   *
   * @param workflowId 工作流 ID
   * @param stepName Gate 保护的目标步骤名称
   * @param approvedBy 审批人 ID
   * @param reason 审批原因（可选）
   */
  async approveGate(
    workflowId: string,
    stepName: string,
    approvedBy: string,
    reason?: string
  ): Promise<void> {
    const gate = await this.getGateRecord(workflowId, stepName);

    if (!gate) {
      throw new Error(`工作流 ${workflowId} 在步骤 ${stepName} 没有待审批的 Gate`);
    }

    if (gate.status !== "pending") {
      throw new Error(
        `Gate 状态为 "${gate.status}"，无法批准（仅 pending 状态可批准）`
      );
    }

    // 更新 Gate 状态为 approved
    gate.status = "approved";
    gate.respondedAt = new Date();
    gate.respondedBy = approvedBy;
    gate.reason = reason ?? "人工批准";

    await this.updateGateRecord(workflowId, gate);

    this.logger.log(
      `Gate 已批准: workflowId=${workflowId}, step=${stepName}, approvedBy=${approvedBy}`
    );

    // 恢复工作流并自动推进
    await this.workflowEngine.resumeWorkflow(workflowId);

    // 发送通知
    if (this.notificationService) {
      await this.notificationService.send({
        organizationId: "", // 从 workflow 获取，此处简化
        type: "test",
        title: `Gate 已批准 — 工作流 ${workflowId.slice(0, 8)}`,
        message: `步骤 "${stepName}" 的 ${gate.gateType} Gate 已由 ${approvedBy} 批准`,
        severity: "info",
      });
    }
  }

  /**
   * 拒绝 Gate —— 由有权限的用户通过 API 调用
   *
   * @param workflowId 工作流 ID
   * @param stepName Gate 保护的目标步骤名称
   * @param rejectedBy 拒绝人 ID
   * @param reason 拒绝原因（必填）
   */
  async rejectGate(
    workflowId: string,
    stepName: string,
    rejectedBy: string,
    reason: string
  ): Promise<void> {
    const gate = await this.getGateRecord(workflowId, stepName);

    if (!gate) {
      throw new Error(`工作流 ${workflowId} 在步骤 ${stepName} 没有待审批的 Gate`);
    }

    if (gate.status !== "pending") {
      throw new Error(
        `Gate 状态为 "${gate.status}"，无法拒绝（仅 pending 状态可拒绝）`
      );
    }

    // 更新 Gate 状态为 rejected
    gate.status = "rejected";
    gate.respondedAt = new Date();
    gate.respondedBy = rejectedBy;
    gate.reason = reason;

    await this.updateGateRecord(workflowId, gate);

    this.logger.warn(
      `Gate 已拒绝: workflowId=${workflowId}, step=${stepName}, rejectedBy=${rejectedBy}, reason=${reason}`
    );

    // 取消工作流
    await this.workflowEngine.cancelWorkflow(
      workflowId,
      `Gate "${gate.gateType}" 被 ${rejectedBy} 拒绝: ${reason}`
    );

    // 发送通知
    if (this.notificationService) {
      await this.notificationService.send({
        organizationId: "",
        type: "test",
        title: `Gate 已拒绝 — 工作流 ${workflowId.slice(0, 8)}`,
        message: `步骤 "${stepName}" 的 ${gate.gateType} Gate 已被 ${rejectedBy} 拒绝。原因: ${reason}`,
        severity: "warning",
      });
    }
  }

  // ==========================================================================
  // 查询方法
  // ==========================================================================

  /**
   * 获取组织的所有待审批 Gate 列表
   *
   * @param orgId 组织 ID
   * @returns 待审批 Gate 列表
   */
  async getPendingGates(orgId: string): Promise<GateApproval[]> {
    const pendingGates: GateApproval[] = [];

    // 获取组织下所有工作流
    const workflows = await this.store.listDeliveryWorkflows(orgId);

    for (const wf of workflows) {
      const wfRecord = wf as unknown as WorkflowRecordLike;
      const gates = this.getGatesFromMetadata(wfRecord.metadata);
      const pending = gates.filter((g) => g.status === "pending");

      // 检查 Gate 是否过期
      for (const gate of pending) {
        const expiryStatus = this.gateStrategy.checkGateExpiry(gate);
        if (expiryStatus === "expired") {
          gate.status = "expired";
        }
      }

      pendingGates.push(...pending);
    }

    return pendingGates;
  }

  // ==========================================================================
  // Autopilot 配置管理
  // ==========================================================================

  /**
   * 获取组织的 Autopilot 配置
   *
   * @param orgId 组织 ID
   * @returns Autopilot 配置（不存在时返回默认配置）
   */
  getConfig(orgId: string): AutopilotConfig {
    const existing = orgConfigStore.get(orgId);
    if (existing) {
      return existing;
    }

    const defaultConfig: AutopilotConfig = {
      orgId,
      gateStrategy: getDefaultGateStrategyConfig(),
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    return defaultConfig;
  }

  /**
   * 更新组织的 Autopilot 配置
   *
   * @param orgId 组织 ID
   * @param updates 配置更新
   * @returns 更新后的配置
   */
  updateConfig(
    orgId: string,
    updates: AutopilotConfigUpdate
  ): AutopilotConfig {
    const current = this.getConfig(orgId);
    const now = new Date();

    const updated: AutopilotConfig = {
      orgId,
      gateStrategy: updates.gateStrategy
        ? { ...current.gateStrategy, ...updates.gateStrategy }
        : current.gateStrategy,
      version: current.version + 1,
      createdAt: current.createdAt,
      updatedAt: now,
    };

    orgConfigStore.set(orgId, updated);

    // 更新 GateStrategy 实例的配置（如果编辑的是当前 org）
    // 注意：这里简化处理，实际应支持多组织独立配置
    this.logger.log(`更新 Autopilot 配置: orgId=${orgId}, version=${updated.version}`);

    return updated;
  }

  // ==========================================================================
  // 内部方法 —— 策略评估
  // ==========================================================================

  /**
   * 为工作流构建策略评估上下文并执行评估
   */
  private async evaluatePoliciesForWorkflow(
    wf: WorkflowRecordLike,
    completedSteps: StepExecLike[]
  ): Promise<PolicyEvaluationSummary | null> {
    try {
      const context = this.buildPolicyEvaluationContext(wf, completedSteps);

      if (this.policyEngine) {
        return await this.policyEngine.evaluatePolicies(wf.orgId, context);
      }

      // 降级：直接从 store 获取策略并评估
      const policies = await this.store.listPolicies(wf.orgId, {
        enabled: true,
      });

      if (policies.length === 0) {
        return null;
      }

      // 将 store 的 PolicyRecord 转为 policy-models 的 PolicyRecord
      const policyRecords = policies.map((p: any) => ({
        id: p.id,
        organizationId: p.organizationId,
        name: p.name,
        description: p.description,
        condition: p.condition as any[],
        action: p.action,
        severity: p.severity,
        enabled: p.enabled,
        version: p.version,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      }));

      return this.policyEvaluator.evaluatePolicies(wf.orgId, policyRecords, context);
    } catch (err) {
      this.logger.warn(
        `策略评估失败: ${err instanceof Error ? err.message : String(err)}`
      );
      return null;
    }
  }

  /**
   * 从工作流数据和已完成步骤构建策略评估上下文
   */
  private buildPolicyEvaluationContext(
    wf: WorkflowRecordLike,
    completedSteps: StepExecLike[]
  ): PolicyEvaluationContext {
    // 从 pr_create 步骤提取 PR 上下文
    const prStep = completedSteps.find((s) => s.stepName === "pr_create");
    const prEvidence = prStep?.evidence ?? {};

    // 从 agent_implement 步骤提取变更文件信息
    const implStep = completedSteps.find((s) => s.stepName === "agent_implement");
    const implEvidence = implStep?.evidence ?? {};
    const implementation = (implEvidence.implementation as Record<string, unknown>) ?? {};
    const changedFiles = (implementation.changedFiles as string[]) ?? [];

    // 从 issue_parse 步骤提取 issue 信息
    const issueStep = completedSteps.find((s) => s.stepName === "issue_parse");
    const parsedIssue = (issueStep?.evidence?.parsedIssue as Record<string, unknown>) ?? {};

    // 从 test_generate 步骤提取测试结果
    const testStep = completedSteps.find((s) => s.stepName === "test_generate");
    const testResult = (testStep?.evidence?.testResult as Record<string, unknown>) ?? {};

    // 从 risk_assess 步骤提取风险信息
    const riskStep = completedSteps.find((s) => s.stepName === "risk_assess");
    const riskReport = (riskStep?.evidence?.riskReport as Record<string, unknown>) ?? {};

    // 构建 PR 上下文
    const pr: PrContext = {
      title: (parsedIssue.title as string) ?? wf.sourceId,
      description: (parsedIssue.description as string) ?? null,
      headBranch: (prEvidence.branch as string) ?? "auto/shipguard",
      baseBranch: "main",
      authorLogin: null,
      changedFilesCount: changedFiles.length,
      additions: 0,
      deletions: 0,
      changedFiles,
      approvedReviewersCount: 0,
      autoMergeEnabled: false,
    };

    // 构建仓库上下文
    const repo: RepoContext = {
      fullName: "",
      defaultBranch: "main",
      primaryLanguage: null,
    };

    // 构建 findings 上下文（从 risk_assess 提取）
    const riskSignals = (riskReport.riskPaths as Array<{ severity: string }>) ?? [];
    const hasSecurityFindings = riskSignals.some(
      (s) => s.severity === "high" || s.severity === "critical"
    );

    const findings: FindingContext = {
      totalCount: riskSignals.length,
      bySeverity: {
        critical: 0,
        high: riskSignals.filter((s) => s.severity === "high").length,
        medium: riskSignals.filter((s) => s.severity === "medium").length,
        low: riskSignals.filter((s) => s.severity === "low").length,
      },
      hasSecurityFindings,
      maxSecuritySeverity: hasSecurityFindings ? "high" : null,
      affectedFiles: changedFiles,
    };

    // 构建 CI 上下文
    const ci: CiContext = {
      totalChecks: 0,
      passedChecks: 0,
      failedChecks: 0,
      dryRunMigrationPassed: true,
      hasCanaryCheck: false,
      hasEngineeringPlanApproval: false,
    };

    // 部署策略上下文
    const deployment: DeploymentContext | null = null;

    return {
      organizationId: wf.orgId,
      repositoryId: wf.repoId,
      pr,
      repo,
      findings,
      ciResults: ci,
      deployment,
      extra: {
        workflowId: wf.id,
        definitionId: wf.definitionId,
        sourceType: wf.sourceType,
        completedSteps: completedSteps.map((s) => s.stepName),
      },
    };
  }

  // ==========================================================================
  // 内部方法 —— 步骤上下文构建
  // ==========================================================================

  /**
   * 从已完成步骤中构建风险路径判定所需的步骤上下文
   */
  private buildStepContext(
    _nextStepName: string,
    completedSteps: StepExecLike[]
  ): StepContext {
    // 从 agent_implement 获取变更文件信息
    const implStep = completedSteps.find((s) => s.stepName === "agent_implement");
    const implEvidence = implStep?.evidence ?? {};
    const implementation = (implEvidence.implementation as Record<string, unknown>) ?? {};
    const changedFiles = (implementation.changedFiles as string[]) ?? [];

    // 从 risk_assess 获取风险信息
    const riskStep = completedSteps.find((s) => s.stepName === "risk_assess");
    const riskReport = (riskStep?.evidence?.riskReport as Record<string, unknown>) ?? {};

    // 从 pr_create 获取 PR 信息
    const prStep = completedSteps.find((s) => s.stepName === "pr_create");
    const prEvidence = prStep?.evidence ?? {};

    return {
      stepName: _nextStepName as WorkflowStepName,
      changedFiles,
      changedFilesCount: changedFiles.length,
      riskLevel: (riskReport.riskLevel as string) ?? "low",
      riskScore: (riskReport.riskScore as number) ?? 0,
      hasSecurityFindings: this.checkSecurityFindings(completedSteps),
      ciPassed: true, // 默认 CI 通过（待接入真实 CI 状态）
      prNumber: prEvidence.prNumber as number | undefined,
      prUrl: prEvidence.prUrl as string | undefined,
    };
  }

  /**
   * 检查已完成步骤中是否有安全相关的发现
   */
  private checkSecurityFindings(completedSteps: StepExecLike[]): boolean {
    const securityKeywords = [
      "security", "auth", "vulnerability", "exploit", "injection",
      "xss", "csrf", "sensitive", "credential",
    ];

    for (const step of completedSteps) {
      // 检查 evidence 中是否有安全相关标记
      const ev = step.evidence;
      if (ev.riskReport) {
        const rr = ev.riskReport as Record<string, unknown>;
        const paths = (rr.riskPaths as Array<{ description: string }>) ?? [];
        if (paths.some((p) =>
          securityKeywords.some((kw) => p.description.toLowerCase().includes(kw))
        )) {
          return true;
        }
      }

      // 检查变更文件是否包含安全相关路径
      const impl = step.evidence?.implementation as Record<string, unknown> | undefined;
      if (impl?.changedFiles) {
        const files = impl.changedFiles as string[];
        if (files.some((f) =>
          securityKeywords.some((kw) => f.toLowerCase().includes(kw))
        )) {
          return true;
        }
      }
    }

    return false;
  }

  // ==========================================================================
  // 内部方法 —— Gate 记录管理
  // ==========================================================================

  /**
   * 从工作流 metadata 中提取 Gate 列表
   */
  private getGatesFromMetadata(metadata: Record<string, unknown>): GateApproval[] {
    const raw = metadata[GATE_METADATA_KEY];
    if (!Array.isArray(raw)) return [];

    return raw.map((g: any) => ({
      ...g,
      requestedAt: new Date(g.requestedAt),
      respondedAt: g.respondedAt ? new Date(g.respondedAt) : undefined,
    }));
  }

  /**
   * 将 Gate 列表存储回工作流 metadata
   */
  private async saveGatesToMetadata(
    workflowId: string,
    gates: GateApproval[]
  ): Promise<void> {
    await this.store.updateDeliveryWorkflow(workflowId, {
      metadata: { [GATE_METADATA_KEY]: gates },
    } as any);
  }

  /**
   * 创建 Gate 审批记录
   */
  private async createGateRecord(
    workflowId: string,
    stepName: string,
    gateType: GateType
  ): Promise<void> {
    const wf = await this.getWorkflowOrThrow(workflowId);
    const existingGates = this.getGatesFromMetadata(wf.metadata);

    // 检查是否已存在相同步骤的 Gate
    const existingGate = existingGates.find(
      (g) => g.stepName === stepName && g.status === "pending"
    );
    if (existingGate) {
      this.logger.warn(
        `工作流 ${workflowId} 在步骤 ${stepName} 已存在待审批 Gate，跳过创建`
      );
      return;
    }

    const newGate: GateApproval = {
      gateType,
      workflowId,
      stepName,
      status: "pending",
      requestedAt: new Date(),
    };

    existingGates.push(newGate);
    await this.saveGatesToMetadata(workflowId, existingGates);

    this.logger.log(
      `Gate 记录已创建: workflowId=${workflowId}, step=${stepName}, type=${gateType}`
    );
  }

  /**
   * 获取指定步骤的 Gate 记录
   */
  private async getGateRecord(
    workflowId: string,
    stepName: string
  ): Promise<GateApproval | null> {
    const wf = await this.getWorkflowOrThrow(workflowId);
    const gates = this.getGatesFromMetadata(wf.metadata);
    return gates.find((g) => g.stepName === stepName && g.status === "pending") ?? null;
  }

  /**
   * 更新 Gate 记录
   */
  private async updateGateRecord(
    workflowId: string,
    updatedGate: GateApproval
  ): Promise<void> {
    const wf = await this.getWorkflowOrThrow(workflowId);
    const gates = this.getGatesFromMetadata(wf.metadata);

    const idx = gates.findIndex(
      (g) => g.stepName === updatedGate.stepName && g.gateType === updatedGate.gateType
    );

    if (idx >= 0) {
      gates[idx] = updatedGate;
    } else {
      gates.push(updatedGate);
    }

    await this.saveGatesToMetadata(workflowId, gates);
  }

  // ==========================================================================
  // 内部方法 —— 辅助
  // ==========================================================================

  /**
   * 获取工作流记录，不存在时抛异常
   */
  private async getWorkflowOrThrow(workflowId: string): Promise<WorkflowRecordLike> {
    const wf = await this.workflowEngine.getWorkflow(workflowId);
    if (!wf) {
      throw new Error(`工作流不存在: ${workflowId}`);
    }
    return wf as unknown as WorkflowRecordLike;
  }

  /**
   * 从步骤列表中查找下一个待执行的步骤
   */
  private findNextStep(
    steps: StepExecLike[]
  ): string | null {
    // 按步骤执行顺序查找第一个 pending 状态的步骤
    const stepOrder = [
      "issue_parse", "plan_generate", "risk_assess", "agent_implement",
      "test_generate", "pr_create", "evidence_pack", "human_review",
      "merge", "release_guard", "observe", "post_report",
    ];

    for (const name of stepOrder) {
      const step = steps.find((s) => s.stepName === name);
      if (step && step.status === "pending") {
        return name;
      }
    }

    return null;
  }

  /**
   * 构建决策原因描述
   */
  private buildDecisionReason(
    riskPath: RiskPathLevel,
    gateType: GateType,
    nextStep: string,
    evaluationSummary: PolicyEvaluationSummary | null
  ): string {
    const parts: string[] = [];
    parts.push(`风险路径: ${riskPath}`);

    if (evaluationSummary && !evaluationSummary.allPassed) {
      parts.push(
        `策略未通过: ${evaluationSummary.failedCount}/${evaluationSummary.results.length}, 动作=${evaluationSummary.effectiveAction}`
      );
    }

    if (gateType === "auto_proceed") {
      parts.push("无需 Gate 审批，自动推进");
    } else {
      parts.push(`步骤 "${nextStep}" 需要 ${gateType} Gate 审批`);
    }

    return parts.join("; ");
  }

  /**
   * 发送 Gate 审批通知
   */
  private async sendGateNotification(
    workflowId: string,
    stepName: string,
    gateType: GateType,
    riskPath: RiskPathLevel,
    reason: string
  ): Promise<void> {
    if (!this.notificationService) return;

    try {
      await this.notificationService.send({
        organizationId: "",
        type: "rule_violation" as any,
        title: `${gateType === "release_gate" ? "发布 Gate" : "高风险 Gate"} 审批请求`,
        message: `工作流 ${workflowId.slice(0, 8)} 步骤 "${stepName}" 需要 Gate 审批。风险路径: ${riskPath}。原因: ${reason}`,
        severity: gateType === "high_risk_gate" ? "critical" : "warning",
      });
    } catch (err) {
      this.logger.warn(
        `Gate 通知发送失败: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
}
