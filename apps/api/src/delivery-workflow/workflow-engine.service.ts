// ============================================================================
// T25 - Autonomous Delivery Workflow — 核心编排引擎
// 负责工作流的启动、推进、暂停/恢复/取消、审批以及状态查询
// 持久化已接入 SHIPGUARD_STORE (Prisma)，支持服务重启后状态保持
// ============================================================================

import { Injectable, Inject, Optional, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import { SHIPGUARD_STORE, type ShipGuardStore } from "../persistence/shipguard-store.port";
import { AGENT_TASK_QUEUE, type AgentTaskQueue } from "../queues/agent-task-queue.port";
import { ANALYSIS_QUEUE, type AnalysisQueue } from "../queues/analysis-queue.port";
import { ReleaseGateService } from "../release-gate.service";
import { ObservabilityService } from "../observability/observability.service";
import { NotificationService } from "../notifications/notification.service";
import type {
  DeliveryWorkflowRecord,
  WorkflowStepExecutionRecord,
  WorkflowStatus,
  StepStatus,
  WorkflowStepName,
  StartWorkflowInput,
  StepHandlerContext,
  WorkflowFilters,
  WorkflowPagination,
  WorkflowListResult,
  AuditLogEntry,
} from "./workflow-models";
import {
  ALL_WORKFLOW_STEPS,
  isValidWorkflowTransition,
  isValidStepTransition,
  isValidStepName,
} from "./workflow-models";
import {
  getWorkflowDefinition,
  DEFAULT_DEFINITION_ID,
} from "./workflow-definition";
import { getStepHandler, type StepHandlerServices } from "./workflow-step-handlers";

@Injectable()
export class WorkflowEngineService {
  private readonly logger = new Logger(WorkflowEngineService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    @Optional() @Inject(AGENT_TASK_QUEUE) private readonly agentTaskQueue: AgentTaskQueue | null,
    @Optional() @Inject(ANALYSIS_QUEUE) private readonly analysisQueue: AnalysisQueue | null,
    @Optional() private readonly releaseGateService: ReleaseGateService | null,
    @Optional() private readonly observabilityService: ObservabilityService | null,
    @Optional() private readonly notificationService: NotificationService | null,
  ) {}

  // ==========================================================================
  // 工作流生命周期管理
  // ==========================================================================

  /**
   * 启动新工作流 —— 创建主记录并初始化第一个步骤
   *
   * @param input 启动参数（orgId, repoId, sourceType, sourceId, metadata 等）
   * @returns 创建的完整工作流记录（含步骤列表）
   */
  async startWorkflow(
    input: StartWorkflowInput
  ): Promise<DeliveryWorkflowRecord> {
    const definitionId = input.definitionId ?? DEFAULT_DEFINITION_ID;
    const definition = getWorkflowDefinition(definitionId);

    if (!definition) {
      throw new Error(`工作流定义不存在: ${definitionId}`);
    }

    if (definition.steps.length === 0) {
      throw new Error(`工作流定义 "${definitionId}" 没有步骤`);
    }

    // 生成工作流 ID
    const workflowId = stableId("dwf", randomUUID());
    const now = new Date();

    // 创建主记录
    const record: DeliveryWorkflowRecord = {
      id: workflowId,
      orgId: input.orgId,
      repoId: input.repoId ?? null,
      definitionId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      status: "pending",
      currentStep: null,
      metadata: input.metadata ?? {},
      createdAt: now,
      updatedAt: now,
    };

    // 持久化主记录
    await this.saveWorkflow(record);
    this.logger.log(
      `创建工作流 ${workflowId}: 定义=${definitionId}, 来源=${input.sourceType}, 来源ID=${input.sourceId}`
    );

    // 创建所有步骤的 pending 记录
    for (const stepDef of definition.steps) {
      await this.createStepRecord(workflowId, stepDef.name);
    }

    // 转为 running 并执行第一个步骤
    await this.transitionWorkflowStatus(workflowId, "running");
    await this.advanceWorkflow(workflowId);

    return this.getWorkflowOrThrow(workflowId);
  }

  /**
   * 推进工作流到下一步
   *
   * 检查当前步骤是否已完成，若是则自动进入下一个 pending 步骤并执行。
   * 若所有步骤已完成，将工作流标记为 completed。
   *
   * @param workflowId 工作流 ID
   */
  async advanceWorkflow(workflowId: string): Promise<DeliveryWorkflowRecord> {
    const wf = await this.getWorkflowOrThrow(workflowId);
    const definition = getWorkflowDefinition(wf.definitionId);

    if (!definition) {
      throw new Error(`工作流定义 ${wf.definitionId} 不存在`);
    }

    // 如果当前不是 running 状态，不允许推进
    if (wf.status !== "running") {
      this.logger.warn(
        `工作流 ${workflowId} 状态为 ${wf.status}，无法推进`
      );
      return wf;
    }

    const sortedSteps = definition.steps.sort((a, b) => a.order - b.order);

    // 找下一个待执行的步骤
    const nextStepDef = await this.findNextPendingStep(wf, sortedSteps);

    if (!nextStepDef) {
      // 所有步骤已完成 → 标记工作流完成
      await this.transitionWorkflowStatus(workflowId, "completed");
      this.logger.log(`工作流 ${workflowId} 所有步骤已完成`);
      return this.getWorkflowOrThrow(workflowId);
    }

    // 执行下一个步骤
    await this.executeStep(workflowId, nextStepDef.name);

    // 执行后重新检查是否需要继续推进（如果当前步骤自动完成）
    const updatedWf = await this.getWorkflowOrThrow(workflowId);
    const currentStepExecution = await this.getStepExecution(workflowId, nextStepDef.name);

    // 如果步骤已自动完成且不需要审批，继续推进
    if (
      currentStepExecution &&
      currentStepExecution.status === "completed" &&
      !nextStepDef.requiredApproval
    ) {
      return this.advanceWorkflow(workflowId);
    }

    // 如果步骤进入 waiting_approval 状态，暂停工作流
    if (
      currentStepExecution &&
      currentStepExecution.status === "waiting_approval"
    ) {
      await this.transitionWorkflowStatus(workflowId, "paused");
      this.logger.log(
        `工作流 ${workflowId} 在步骤 ${nextStepDef.name} 处等待审批`
      );
    }

    return updatedWf;
  }

  /**
   * 执行指定步骤
   *
   * 委托给对应步骤的 handler 函数，记录执行结果。
   *
   * @param workflowId 工作流 ID
   * @param stepName 步骤名称
   */
  async executeStep(
    workflowId: string,
    stepName: WorkflowStepName
  ): Promise<WorkflowStepExecutionRecord> {
    const wf = await this.getWorkflowOrThrow(workflowId);
    const stepExec = await this.getStepExecution(workflowId, stepName);

    if (!stepExec) {
      throw new Error(
        `步骤 ${stepName} 在工作流 ${workflowId} 中不存在`
      );
    }

    // 验证步骤状态可以从 pending 转到 running
    if (!isValidStepTransition(stepExec.status, "running")) {
      throw new Error(
        `步骤 ${stepName} 当前状态 ${stepExec.status}，无法转为 running`
      );
    }

    // 标记步骤为 running
    await this.updateStepExecution(workflowId, stepName, {
      status: "running",
      startedAt: new Date(),
    });

    // 更新工作流当前步骤
    await this.updateWorkflowRecord(workflowId, { currentStep: stepName });
    this.logger.log(`执行步骤 ${stepName}: 工作流 ${workflowId}`);

    // 获取 handler 并构建执行上下文
    const handler = getStepHandler(stepName);
    if (!handler) {
      return this.failStep(
        workflowId,
        stepName,
        `未找到步骤 ${stepName} 的处理器`
      );
    }

    const context: StepHandlerContext = {
      workflow: await this.getWorkflowOrThrow(workflowId),
      stepName,
      completedSteps: await this.getCompletedSteps(workflowId),
      orgId: wf.orgId,
      repoId: wf.repoId,
    };

    // 构建 StepHandlerServices 对象
    const services: StepHandlerServices = {
      store: this.store,
      agentTaskQueue: this.agentTaskQueue ?? null,
      analysisQueue: this.analysisQueue ?? null,
      releaseGateService: this.releaseGateService ?? null,
      observabilityService: this.observabilityService ?? null,
      notificationService: this.notificationService ?? null,
      githubToken: process.env.GITHUB_APP_TOKEN ?? null,
    };

    // 执行 handler
    let result;
    try {
      result = await handler(context, services);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      return this.failStep(workflowId, stepName, `执行异常: ${errorMsg}`);
    }

    // 根据 handler 返回决定步骤状态
    if (result.success) {
      this.logger.log(`步骤 ${stepName} 执行成功`);
      return this.completeStep(workflowId, stepName, result.evidence, result.confidence, result.auditLog);
    }

    // handler 返回 success = false，需判断是否为等待审批场景
    if (stepName === "human_review") {
      // human_review handler 返回 false 表示进入等待审批
      this.logger.log(`步骤 ${stepName} 等待人工审批`);
      return this.setStepWaitingApproval(workflowId, stepName, result.evidence, result.auditLog);
    }

    // 其他情况返回 false，即为失败
    this.logger.warn(`步骤 ${stepName} 执行失败: ${result.error ?? "未知错误"}`);
    return this.failStep(
      workflowId,
      stepName,
      result.error ?? "步骤执行失败",
      result.evidence,
      result.auditLog
    );
  }

  /**
   * 暂停工作流 —— 在当前步骤停止
   *
   * @param workflowId 工作流 ID
   */
  async pauseWorkflow(workflowId: string): Promise<DeliveryWorkflowRecord> {
    const wf = await this.getWorkflowOrThrow(workflowId);

    if (!isValidWorkflowTransition(wf.status, "paused")) {
      throw new Error(
        `工作流 ${workflowId} 当前状态 ${wf.status}，无法暂停`
      );
    }

    await this.transitionWorkflowStatus(workflowId, "paused");
    this.logger.log(`工作流 ${workflowId} 已暂停`);
    return this.getWorkflowOrThrow(workflowId);
  }

  /**
   * 恢复已暂停的工作流 —— 从当前步骤继续执行
   *
   * @param workflowId 工作流 ID
   */
  async resumeWorkflow(workflowId: string): Promise<DeliveryWorkflowRecord> {
    const wf = await this.getWorkflowOrThrow(workflowId);

    if (wf.status !== "paused") {
      throw new Error(
        `工作流 ${workflowId} 当前状态 ${wf.status}，无法恢复`
      );
    }

    await this.transitionWorkflowStatus(workflowId, "running");
    this.logger.log(`工作流 ${workflowId} 已恢复`);

    // 恢复后尝试推进
    return this.advanceWorkflow(workflowId);
  }

  /**
   * 取消工作流
   *
   * @param workflowId 工作流 ID
   * @param reason 取消原因（会记录在 metadata 中）
   */
  async cancelWorkflow(
    workflowId: string,
    reason?: string
  ): Promise<DeliveryWorkflowRecord> {
    const wf = await this.getWorkflowOrThrow(workflowId);

    if (!isValidWorkflowTransition(wf.status, "cancelled")) {
      throw new Error(
        `工作流 ${workflowId} 当前状态 ${wf.status}，无法取消（只有 pending、running、paused 状态可取消）`
      );
    }

    const cancelReason = reason ?? "用户手动取消";
    await this.updateWorkflowRecord(workflowId, {
      metadata: { ...(wf.metadata as Record<string, unknown>), cancel_reason: cancelReason },
    });

    await this.transitionWorkflowStatus(workflowId, "cancelled");
    this.logger.log(`工作流 ${workflowId} 已取消: ${cancelReason}`);
    return this.getWorkflowOrThrow(workflowId);
  }

  /**
   * 人工审批步骤 —— 用于 human_review 步骤的审批确认
   *
   * @param workflowId 工作流 ID
   * @param stepName 步骤名称（应为 "human_review"）
   * @param approverId 审批人 ID
   * @param approved 是否通过审批
   */
  async approveStep(
    workflowId: string,
    stepName: WorkflowStepName,
    approverId: string,
    approved: boolean
  ): Promise<WorkflowStepExecutionRecord> {
    const stepExec = await this.getStepExecution(workflowId, stepName);

    if (!stepExec) {
      throw new Error(
        `步骤 ${stepName} 在工作流 ${workflowId} 中不存在`
      );
    }

    if (stepExec.status !== "waiting_approval") {
      throw new Error(
        `步骤 ${stepName} 当前状态 ${stepExec.status}，不在等待审批状态`
      );
    }

    const now = new Date();

    if (approved) {
      // 审批通过 → 完成步骤
      const auditEntries: AuditLogEntry[] = [
        ...(stepExec.auditLog as AuditLogEntry[]),
        {
          timestamp: now.toISOString(),
          event: "human_approved",
          details: { approvedBy: approverId },
        },
      ];

      await this.updateStepExecution(workflowId, stepName, {
        status: "completed",
        completedAt: now,
        approvedBy: approverId,
        approvedAt: now,
        confidence: 100,
        auditLog: auditEntries,
      });

      this.logger.log(
        `步骤 ${stepName} 审批通过 (审批人: ${approverId})`
      );

      // 如果工作流被暂停，恢复执行
      const wf = await this.getWorkflowOrThrow(workflowId);
      if (wf.status === "paused") {
        await this.transitionWorkflowStatus(workflowId, "running");
      }

      // 自动推进到下一步
      await this.advanceWorkflow(workflowId);
    } else {
      // 审批拒绝 → 标记步骤失败
      const auditEntries: AuditLogEntry[] = [
        ...(stepExec.auditLog as AuditLogEntry[]),
        {
          timestamp: now.toISOString(),
          event: "human_rejected",
          details: { rejectedBy: approverId },
        },
      ];

      await this.updateStepExecution(workflowId, stepName, {
        status: "failed",
        completedAt: now,
        approvedBy: approverId,
        approvedAt: now,
        error: "人工审批未通过",
        auditLog: auditEntries,
      });

      // 步骤失败时，如果配置允许继续，则继续推进；否则标记工作流失败
      await this.transitionWorkflowStatus(workflowId, "failed");
      this.logger.warn(
        `步骤 ${stepName} 审批拒绝 (审批人: ${approverId})`
      );
    }

    return this.getStepExecutionOrThrow(workflowId, stepName);
  }

  // ==========================================================================
  // 查询方法
  // ==========================================================================

  /**
   * 获取工作流详情（含所有步骤执行记录）
   *
   * @param workflowId 工作流 ID
   */
  async getWorkflow(
    workflowId: string
  ): Promise<DeliveryWorkflowRecord | null> {
    const wf = await this.readWorkflow(workflowId);
    return wf ?? null;
  }

  /**
   * 列出组织的工作流（支持过滤和分页）
   *
   * @param orgId 组织 ID
   * @param filters 过滤条件
   * @param pagination 分页参数
   */
  async listWorkflows(
    orgId: string,
    filters?: WorkflowFilters,
    pagination?: WorkflowPagination
  ): Promise<WorkflowListResult> {
    const limit = Math.min(
      Math.max(pagination?.limit ?? 20, 1),
      100
    );

    // 获取组织下所有工作流（store 已按 updatedAt 降序排列，并支持 status/definitionId 过滤）
    const storeFilters: { status?: string; definitionId?: string } = {};
    if (filters?.status) storeFilters.status = filters.status;
    if (filters?.definitionId) storeFilters.definitionId = filters.definitionId;

    let allWfs = (await this.store.listDeliveryWorkflows(orgId, storeFilters)) as unknown as DeliveryWorkflowRecord[];

    // 应用客户端过滤器（sourceType, search）
    if (filters?.sourceType) {
      allWfs = allWfs.filter((w) => w.sourceType === filters.sourceType);
    }
    if (filters?.search) {
      const lower = filters.search.toLowerCase();
      allWfs = allWfs.filter(
        (w) =>
          w.sourceId.toLowerCase().includes(lower) ||
          JSON.stringify(w.metadata).toLowerCase().includes(lower)
      );
    }

    // store 已按 updatedAt 降序排列，无需再次排序

    // 游标分页
    let startIndex = 0;
    if (pagination?.cursor) {
      const cursorIdx = allWfs.findIndex((w) => w.id === pagination.cursor);
      if (cursorIdx >= 0) {
        startIndex = cursorIdx + 1;
      }
    }

    const items = allWfs.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < allWfs.length;
    const nextCursor = hasMore ? items[items.length - 1]?.id ?? null : null;

    return { items, next_cursor: nextCursor, has_more: hasMore };
  }

  /**
   * 获取工作流的所有步骤执行记录（按顺序）
   *
   * @param workflowId 工作流 ID
   */
  async getStepExecutions(
    workflowId: string
  ): Promise<WorkflowStepExecutionRecord[]> {
    const steps = await this.store.getWorkflowStepExecutions(workflowId);

    // 按步骤名称在 ALL_WORKFLOW_STEPS 中的顺序排序
    const sorted = (steps as unknown as WorkflowStepExecutionRecord[]).sort(
      (a, b) =>
        ALL_WORKFLOW_STEPS.indexOf(a.stepName as WorkflowStepName) -
        ALL_WORKFLOW_STEPS.indexOf(b.stepName as WorkflowStepName)
    );

    return sorted;
  }

  // ==========================================================================
  // 内部方法 —— 记录持久化（接入 SHIPGUARD_STORE）
  // ==========================================================================

  /**
   * 创建步骤的 pending 记录
   */
  private async createStepRecord(
    workflowId: string,
    stepName: WorkflowStepName
  ): Promise<WorkflowStepExecutionRecord> {
    const id = stableId("step", randomUUID());
    const record: WorkflowStepExecutionRecord = {
      id,
      workflowId,
      stepName,
      status: "pending",
      evidence: {},
      confidence: 0,
      auditLog: [],
      approvedBy: null,
      approvedAt: null,
      startedAt: null,
      completedAt: null,
      error: null,
    };

    await this.store.createWorkflowStepExecution(record as any);
    return record;
  }

  /**
   * 查找下一个待执行的步骤
   */
  private async findNextPendingStep(
    wf: DeliveryWorkflowRecord,
    sortedSteps: Array<{ name: WorkflowStepName; order: number; requiredApproval: boolean }>
  ): Promise<{ name: WorkflowStepName; order: number; requiredApproval: boolean } | null> {
    const stepExecutions = await this.getStepExecutions(wf.id);

    for (const stepDef of sortedSteps) {
      const exec = stepExecutions.find((s) => s.stepName === stepDef.name);
      if (!exec) continue;

      // 如果当前步骤已完成或跳过，继续到下一个
      if (exec.status === "completed" || exec.status === "skipped") {
        continue;
      }

      // 如果当前步骤 pending，返回它
      if (exec.status === "pending") {
        return stepDef;
      }

      // 如果当前步骤 failed，不再继续推进
      if (exec.status === "failed") {
        return null;
      }

      // waiting_approval 状态下不应返回（等待外部审批）
      if (exec.status === "waiting_approval") {
        return null;
      }

      // running 状态下不应返回（等待完成）
      if (exec.status === "running") {
        return null;
      }
    }

    return null;
  }

  /**
   * 完成步骤并更新记录
   */
  private async completeStep(
    workflowId: string,
    stepName: WorkflowStepName,
    evidence: Record<string, unknown>,
    confidence: number,
    auditLog: AuditLogEntry[]
  ): Promise<WorkflowStepExecutionRecord> {
    const now = new Date();
    this.logger.verbose(`步骤 ${stepName} 完成 (置信度: ${confidence})`);

    return this.updateStepExecution(workflowId, stepName, {
      status: "completed",
      completedAt: now,
      evidence,
      confidence,
      auditLog,
    });
  }

  /**
   * 将步骤设为等待审批状态
   */
  private async setStepWaitingApproval(
    workflowId: string,
    stepName: WorkflowStepName,
    evidence: Record<string, unknown>,
    auditLog: AuditLogEntry[]
  ): Promise<WorkflowStepExecutionRecord> {
    return this.updateStepExecution(workflowId, stepName, {
      status: "waiting_approval",
      evidence,
      auditLog,
    });
  }

  /**
   * 将步骤标记为失败
   */
  private async failStep(
    workflowId: string,
    stepName: WorkflowStepName,
    error: string,
    evidence: Record<string, unknown> = {},
    auditLog: AuditLogEntry[] = []
  ): Promise<WorkflowStepExecutionRecord> {
    const now = new Date();
    this.logger.error(`步骤 ${stepName} 失败: ${error}`);

    const updated = await this.updateStepExecution(workflowId, stepName, {
      status: "failed",
      completedAt: now,
      evidence,
      error,
      auditLog: [
        ...auditLog,
        { timestamp: now.toISOString(), event: "step_failed", details: { error } },
      ],
    });

    // 步骤失败时标记工作流为失败
    await this.transitionWorkflowStatus(workflowId, "failed");
    return updated;
  }

  /**
   * 转换工作流状态（含合法性校验）
   */
  private async transitionWorkflowStatus(
    workflowId: string,
    newStatus: WorkflowStatus
  ): Promise<void> {
    const wf = await this.getWorkflowOrThrow(workflowId);

    if (!isValidWorkflowTransition(wf.status, newStatus)) {
      this.logger.warn(
        `非法的工作流状态转换: ${wf.status} → ${newStatus}`
      );
      return;
    }

    await this.updateWorkflowRecord(workflowId, { status: newStatus });
    this.logger.verbose(`工作流 ${workflowId} 状态: ${wf.status} → ${newStatus}`);
  }

  /**
   * 获取已完成的步骤（按执行顺序）
   */
  private async getCompletedSteps(
    workflowId: string
  ): Promise<WorkflowStepExecutionRecord[]> {
    const executions = await this.getStepExecutions(workflowId);
    return executions.filter((s) => s.status === "completed");
  }

  // ==========================================================================
  // 存储读写封装（接入 SHIPGUARD_STORE 持久化）
  // ==========================================================================

  /**
   * 持久化工作流记录
   */
  private async saveWorkflow(record: DeliveryWorkflowRecord): Promise<void> {
    await this.store.createDeliveryWorkflow(record as any);
  }

  /**
   * 从存储读取工作流记录
   */
  private async readWorkflow(workflowId: string): Promise<DeliveryWorkflowRecord | undefined> {
    const record = await this.store.getDeliveryWorkflow(workflowId);
    return record as unknown as DeliveryWorkflowRecord | undefined;
  }

  /**
   * 获取工作流记录，不存在时抛异常
   */
  private async getWorkflowOrThrow(workflowId: string): Promise<DeliveryWorkflowRecord> {
    const wf = await this.readWorkflow(workflowId);
    if (!wf) {
      throw new Error(`工作流不存在: ${workflowId}`);
    }
    return wf;
  }

  /**
   * 更新工作流记录
   */
  private async updateWorkflowRecord(
    workflowId: string,
    updates: Partial<DeliveryWorkflowRecord>
  ): Promise<void> {
    await this.getWorkflowOrThrow(workflowId); // 确保工作流存在
    await this.store.updateDeliveryWorkflow(workflowId, updates as any);
  }

  /**
   * 从存储读取步骤执行记录
   */
  private async getStepExecution(
    workflowId: string,
    stepName: WorkflowStepName
  ): Promise<WorkflowStepExecutionRecord | undefined> {
    const executions = await this.store.getWorkflowStepExecutions(workflowId);
    const found = executions.find(
      (s) => s.stepName === stepName
    );
    return found as unknown as WorkflowStepExecutionRecord | undefined;
  }

  /**
   * 获取步骤执行记录，不存在时抛异常
   */
  private async getStepExecutionOrThrow(
    workflowId: string,
    stepName: WorkflowStepName
  ): Promise<WorkflowStepExecutionRecord> {
    const exec = await this.getStepExecution(workflowId, stepName);
    if (!exec) {
      throw new Error(
        `步骤 ${stepName} 在工作流 ${workflowId} 中不存在`
      );
    }
    return exec;
  }

  /**
   * 更新步骤执行记录
   */
  private async updateStepExecution(
    workflowId: string,
    stepName: WorkflowStepName,
    updates: Partial<WorkflowStepExecutionRecord>
  ): Promise<WorkflowStepExecutionRecord> {
    const existing = await this.getStepExecutionOrThrow(workflowId, stepName);
    const result = await this.store.updateWorkflowStepExecution(existing.id, updates as any);
    if (!result) {
      throw new Error(`步骤执行记录更新失败: ${existing.id}`);
    }
    return result as unknown as WorkflowStepExecutionRecord;
  }
}
