import { Injectable, Inject, Logger, Optional } from "@nestjs/common";
import { randomUUID } from "crypto";
import { SHIPGUARD_STORE, ShipGuardStore } from "../persistence/shipguard-store.port";
import {
  SentryIngestor,
  ParsedSentryError,
  ParsedStackFrame
} from "./sentry-ingestor";

// ============================================================
// 本地类型定义（TODO: 迁移到 @shipguard/shared 后再移入 store port）
// ============================================================

/**
 * BugFixRun 状态机
 *
 * discovered  → Sentry 错误已发现
 * analyzing   → BugAnalyzer 正在分析代码
 * fixing      → FixGenerator 正在生成修复
 * verifying   → 修复验证中（测试通过、沙箱检查）
 * pr_created  → 修复 PR 已创建
 * merged      → 修复 PR 已合并
 * closed      → BugFixRun 已关闭（手动关闭或自动过期）
 */
const BUG_FIX_RUN_STATUSES = [
  "discovered",
  "analyzing",
  "fixing",
  "verifying",
  "pr_created",
  "merged",
  "closed"
] as const;

export type BugFixRunStatus = (typeof BUG_FIX_RUN_STATUSES)[number];

/** BugFixRun 记录 — 本地接口 */
export interface BugFixRunRecord {
  id: string;
  organizationId: string;
  repositoryId: string;
  sentryEventId: string;
  status: BugFixRunStatus;
  errorMessage: string;
  errorType: string;
  severity: string;
  affectedUsers: number;
  frequency: number;
  /** 关联的 Agent Task ID */
  agentTaskId: string | null;
  /** 生成的 patch 引用 */
  patchRef: string | null;
  /** Draft PR URL */
  draftPrUrl: string | null;
  /** 验证结果 */
  verificationResult: unknown;
  /** 关联的 PR 编号 */
  relatedPrNumber: number | null;
  /** 堆栈帧汇总（JSON string） */
  stackFramesSummary: string | null;
  /** 目标仓库 full name */
  repositoryFullName: string;
  createdAt: Date;
  updatedAt: Date;
}

/** 创建 BugFixRun 的输入 */
export interface CreateBugFixRunInput {
  organizationId: string;
  repositoryId: string;
  repositoryFullName: string;
  sentryEventId: string;
  errorMessage: string;
  errorType: string;
  severity: string;
  affectedUsers: number;
  frequency: number;
  stackFramesSummary: string;
}

// TODO: 将 BugFixRunRecord 和 BugFixRunStatus 移动到 @shipguard/shared
// TODO: 在 ShipGuardStore port 中添加 BugFixRun 相关方法

/**
 * Bug-to-Fix 结果 DTO
 */
export interface BugFixResult {
  runId: string;
  status: BugFixRunStatus;
  message: string;
  draftPrUrl?: string;
  agentTaskId?: string;
}

// ============================================================
// BugToFixService — 编排服务
// ============================================================

/**
 * BugToFixService — Bug-to-Fix 编排服务
 *
 * 完整流水线：
 * 1. SentryIngestor 解析 webhook → 发现错误
 * 2. 检查去重（同一 event_id 不重复处理）
 * 3. 创建 BugFixRun 记录（状态: discovered）
 * 4. 触发 BugAnalyzer（通过 agent-runner 异步分析）
 * 5. 更新状态 → analyzing → fixing → verifying → pr_created → merged/closed
 * 6. 返回 BugFixResult
 */
@Injectable()
export class BugToFixService {
  private readonly logger = new Logger(BugToFixService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly sentryIngestor: SentryIngestor,
    @Optional()
    private readonly agentTaskDispatcher?: AgentTaskDispatcher
  ) {}

  /**
   * 处理 Sentry webhook — 主入口
   *
   * @param rawBody - webhook 原始载荷
   * @param orgId - 组织 ID
   * @param repoId - 仓库 ID
   * @param repoFullName - 仓库完整名称（owner/name）
   */
  async handleSentryWebhook(
    rawBody: unknown,
    orgId: string,
    repoId: string,
    repoFullName: string
  ): Promise<BugFixResult | null> {
    // 1. 解析 webhook
    const parsed = this.sentryIngestor.parseWebhook(rawBody);
    if (!parsed) {
      this.logger.verbose("Sentry webhook 解析返回 null，跳过");
      return null;
    }

    // 2. 判断是否值得触发 Bug-to-Fix
    if (!this.sentryIngestor.shouldTriggerBugFix(parsed)) {
      this.logger.verbose(
        `错误 ${parsed.eventId} 不满足 Bug-to-Fix 触发条件（频率=${parsed.frequency}，inApp=${parsed.stackFrames.some((f) => f.inApp)}）`
      );
      return null;
    }

    // 3. 去重检查
    const existingRun = await this.findExistingRun(parsed.eventId);
    if (existingRun) {
      this.logger.warn(
        `BugFixRun 已存在: ${existingRun.id} (event_id: ${parsed.eventId})，跳过重复创建`
      );
      return {
        runId: existingRun.id,
        status: existingRun.status as BugFixRunStatus,
        message: "已存在的 BugFixRun，跳过重复创建",
        draftPrUrl: existingRun.draftPrUrl ?? undefined,
        agentTaskId: existingRun.agentTaskId ?? undefined
      };
    }

    // 4. 创建 BugFixRun
    const stackFramesSummary = this.serializeStackFrames(parsed.stackFrames);
    const run = await this.createBugFixRun({
      organizationId: orgId,
      repositoryId: repoId,
      repositoryFullName: repoFullName,
      sentryEventId: parsed.eventId,
      errorMessage: parsed.message,
      errorType: parsed.errorType,
      severity: parsed.level,
      affectedUsers: parsed.affectedUsers,
      frequency: parsed.frequency,
      stackFramesSummary
    });

    this.logger.log(
      `创建 BugFixRun: ${run.id} (sentry_event: ${parsed.eventId}, 类型: ${parsed.errorType})`
    );

    // 5. 异步触发 agent-runner（BugAnalyzer → FixGenerator）
    try {
      await this.dispatchAnalysis(run, parsed);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`调度 BugFixRun ${run.id} 失败: ${msg}`);
      // 不阻塞主流程 — 调度失败不影响 BugFixRun 创建
    }

    return {
      runId: run.id,
      status: "discovered",
      message: `BugFixRun 已创建，开始分析错误: ${parsed.errorType}`,
      agentTaskId: run.agentTaskId ?? undefined
    };
  }

  /**
   * 更新 BugFixRun 状态
   *
   * 状态机转换校验：
   * discovered → analyzing → fixing → verifying → pr_created → merged/closed
   */
  async updateStatus(
    runId: string,
    newStatus: BugFixRunStatus,
    updates?: Partial<{
      agentTaskId: string;
      patchRef: string;
      draftPrUrl: string;
      verificationResult: unknown;
      relatedPrNumber: number;
    }>
  ): Promise<BugFixRunRecord | null> {
    const run = await this.getBugFixRun(runId);
    if (!run) {
      this.logger.warn(`BugFixRun ${runId} 不存在`);
      return null;
    }

    // 状态机校验
    if (!this.isValidTransition(run.status as BugFixRunStatus, newStatus)) {
      this.logger.warn(
        `无效的状态转换: ${run.status} → ${newStatus} (run: ${runId})`
      );
      return run;
    }

    // 调用 store 更新
    // TODO: Add updateBugFixRun to ShipGuardStore port
    await this.updateBugFixRunInStore(runId, newStatus, updates);

    this.logger.log(
      `BugFixRun ${runId} 状态更新: ${run.status} → ${newStatus}`
    );

    return this.getBugFixRun(runId);
  }

  /**
   * 获取单个 BugFixRun
   */
  async getBugFixRun(runId: string): Promise<BugFixRunRecord | null> {
    // TODO: Add getBugFixRun to ShipGuardStore port
    return this.getBugFixRunFromStore(runId);
  }

  /**
   * 列出组织的 BugFixRun 列表
   */
  async listBugFixRuns(
    orgId: string,
    filters?: { status?: BugFixRunStatus; repositoryId?: string },
    pagination?: { cursor?: string; limit?: number }
  ): Promise<{ items: BugFixRunRecord[]; hasMore: boolean; nextCursor: string | null }> {
    // TODO: Add listBugFixRuns to ShipGuardStore port
    return this.listBugFixRunsFromStore(orgId, filters, pagination);
  }

  // ---- 内部方法 ----

  /** 检查是否已存在相同 event_id 的 BugFixRun */
  private async findExistingRun(
    sentryEventId: string
  ): Promise<BugFixRunRecord | null> {
    // TODO: Add findBugFixRunBySentryEventId to ShipGuardStore port
    return this.findBugFixRunByEventId(sentryEventId);
  }

  /** 创建 BugFixRun 记录 */
  private async createBugFixRun(
    input: CreateBugFixRunInput
  ): Promise<BugFixRunRecord> {
    const record: BugFixRunRecord = {
      id: `bfr_${randomUUID().replace(/-/g, "").slice(0, 24)}`,
      organizationId: input.organizationId,
      repositoryId: input.repositoryId,
      sentryEventId: input.sentryEventId,
      status: "discovered",
      errorMessage: input.errorMessage,
      errorType: input.errorType,
      severity: input.severity,
      affectedUsers: input.affectedUsers,
      frequency: input.frequency,
      agentTaskId: null,
      patchRef: null,
      draftPrUrl: null,
      verificationResult: null,
      relatedPrNumber: null,
      stackFramesSummary: input.stackFramesSummary,
      repositoryFullName: input.repositoryFullName,
      createdAt: new Date(),
      updatedAt: new Date()
    };

    // TODO: Add createBugFixRun to ShipGuardStore port
    await this.saveBugFixRunToStore(record);
    return record;
  }

  /** 调度 agent-runner 执行分析 */
  private async dispatchAnalysis(
    run: BugFixRunRecord,
    _parsed: ParsedSentryError
  ): Promise<void> {
    if (!this.agentTaskDispatcher) {
      this.logger.warn("未配置 AgentTaskDispatcher，跳过 agent 调度");
      return;
    }

    try {
      const taskId = await this.agentTaskDispatcher.dispatch({
        taskType: "bug_to_fix",
        organizationId: run.organizationId,
        repositoryId: run.repositoryId,
        repositoryFullName: run.repositoryFullName,
        source: {
          bugFixRunId: run.id,
          sentryEventId: run.sentryEventId,
          errorMessage: run.errorMessage,
          errorType: run.errorType,
          stackFramesSummary: run.stackFramesSummary
        },
        instructions: this.buildAnalysisInstructions(run)
      });

      // 关联 agent task
      await this.updateStatus(run.id, "analyzing", {
        agentTaskId: taskId
      });

      this.logger.log(`调度 agent 任务: ${taskId} (BugFixRun: ${run.id})`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`dispatch agent task 失败: ${msg}`);
      throw new Error(`Agent dispatch failed: ${msg}`);
    }
  }

  /** 构建分析指令 */
  private buildAnalysisInstructions(run: BugFixRunRecord): string {
    const parts: string[] = [];
    parts.push(`## Bug-to-Fix 分析任务`);
    parts.push("");
    parts.push(`**错误类型**: ${run.errorType}`);
    parts.push(`**错误消息**: ${run.errorMessage}`);
    parts.push(`**严重级别**: ${run.severity}`);
    parts.push(`**受影响用户**: ${run.affectedUsers}`);
    parts.push(`**频率(24h)**: ${run.frequency}`);
    parts.push(`**仓库**: ${run.repositoryFullName}`);
    parts.push("");
    parts.push("## 堆栈帧（摘要）");
    parts.push(run.stackFramesSummary ?? "无堆栈信息");
    parts.push("");
    parts.push("## 任务步骤");
    parts.push("1. 分析堆栈帧，定位错误发生的源文件");
    parts.push("2. 理解错误的 root cause");
    parts.push("3. 生成修复 patch");
    parts.push("4. 生成回归测试");
    parts.push("5. 验证修复正确性");
    parts.push("6. 创建 Draft PR");
    return parts.join("\n");
  }

  /** 序列化堆栈帧为摘要字符串 */
  private serializeStackFrames(frames: ParsedStackFrame[]): string {
    return frames
      .map(
        (f) =>
          `${f.inApp ? "[app]" : "[dep]"} ${f.filePath}:${f.line}:${f.column} (${f.functionName})`
      )
      .join("\n");
  }

  /** 状态转换合法性校验 */
  private isValidTransition(
    current: BugFixRunStatus,
    next: BugFixRunStatus
  ): boolean {
    const validTransitions: Record<BugFixRunStatus, BugFixRunStatus[]> = {
      discovered: ["analyzing", "closed"],
      analyzing: ["fixing", "closed"],
      fixing: ["verifying", "closed"],
      verifying: ["pr_created", "closed"],
      pr_created: ["merged", "closed"],
      merged: [],
      closed: []
    };

    return validTransitions[current]?.includes(next) ?? false;
  }

  // ---- Store 桥接方法（TODO: 迁移到 store port 实现后移除） ----

  // TODO: 当 ShipGuardStore port 添加了 BugFixRun 方法后，
  // 以下方法体替换为对 this.store 的直接调用

  /** 内存存储作为临时方案 */
  private bugFixRunStore: Map<string, BugFixRunRecord> = new Map();

  private async saveBugFixRunToStore(record: BugFixRunRecord): Promise<void> {
    this.bugFixRunStore.set(record.id, { ...record });
  }

  private async getBugFixRunFromStore(
    runId: string
  ): Promise<BugFixRunRecord | null> {
    const record = this.bugFixRunStore.get(runId);
    return record ? { ...record } : null;
  }

  private async updateBugFixRunInStore(
    runId: string,
    status: BugFixRunStatus,
    updates?: Partial<{
      agentTaskId: string;
      patchRef: string;
      draftPrUrl: string;
      verificationResult: unknown;
      relatedPrNumber: number;
    }>
  ): Promise<void> {
    const existing = this.bugFixRunStore.get(runId);
    if (!existing) return;

    const updated: BugFixRunRecord = {
      ...existing,
      status,
      updatedAt: new Date(),
      ...(updates?.agentTaskId !== undefined && {
        agentTaskId: updates.agentTaskId
      }),
      ...(updates?.patchRef !== undefined && { patchRef: updates.patchRef }),
      ...(updates?.draftPrUrl !== undefined && {
        draftPrUrl: updates.draftPrUrl
      }),
      ...(updates?.verificationResult !== undefined && {
        verificationResult: updates.verificationResult
      }),
      ...(updates?.relatedPrNumber !== undefined && {
        relatedPrNumber: updates.relatedPrNumber
      })
    };

    this.bugFixRunStore.set(runId, updated);
  }

  private async findBugFixRunByEventId(
    sentryEventId: string
  ): Promise<BugFixRunRecord | null> {
    for (const record of this.bugFixRunStore.values()) {
      if (record.sentryEventId === sentryEventId) {
        return { ...record };
      }
    }
    return null;
  }

  private async listBugFixRunsFromStore(
    orgId: string,
    _filters?: { status?: BugFixRunStatus; repositoryId?: string },
    _pagination?: { cursor?: string; limit?: number }
  ): Promise<{
    items: BugFixRunRecord[];
    hasMore: boolean;
    nextCursor: string | null;
  }> {
    const items: BugFixRunRecord[] = [];
    for (const record of this.bugFixRunStore.values()) {
      if (record.organizationId === orgId) {
        items.push({ ...record });
      }
    }
    // 按 createdAt 降序排列
    items.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );

    return {
      items,
      hasMore: false,
      nextCursor: null
    };
  }
}

// ============================================================
// AgentTaskDispatcher — Agent 任务分派器接口
// ============================================================

/** Agent 任务分派输入 */
export interface AgentTaskDispatchInput {
  taskType: string;
  organizationId: string;
  repositoryId: string;
  repositoryFullName: string;
  source: Record<string, unknown>;
  instructions: string;
}

/**
 * AgentTaskDispatcher — 将任务分派到 agent-runner 队列的接口
 *
 * 实现类应负责：
 * 1. 创建 AgentTaskRecord（通过 store）
 * 2. 入队到 BullMQ agent task 队列
 * 3. 返回 task ID
 */
export interface AgentTaskDispatcher {
  dispatch(input: AgentTaskDispatchInput): Promise<string>;
}
