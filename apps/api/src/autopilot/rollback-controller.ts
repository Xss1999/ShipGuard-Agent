// ============================================================================
// F31 - Autopilot Auto-Rollback — 回滚控制器（内部服务，非 NestJS Controller）
// 管理部署后观察窗口、异常检测、自动回滚执行和事件报告生成。
// ============================================================================

import { Injectable, Inject, Optional, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import { SHIPGUARD_STORE, type ShipGuardStore } from "../persistence/shipguard-store.port";
import { ObservabilityService } from "../observability/observability.service";
import { NotificationService } from "../notifications/notification.service";
import { WorkflowEngineService } from "../delivery-workflow/workflow-engine.service";
import { AnomalyDetector } from "./anomaly-detector";
import type {
  ObservationWindow,
  RollbackDecision,
  RollbackResult,
  RollbackEvent,
  IncidentReport,
  IncidentTimelineEntry,
} from "./rollback-models";

/**
 * 回滚控制器 —— 核心职责：
 * 1. 启动部署后观察窗口（捕获基线、设置观察期）
 * 2. 定时检查窗口内是否出现异常（调用 AnomalyDetector）
 * 3. 自动执行回滚（取消 Workflow、发送通知、生成事件报告）
 * 4. 提供回滚事件查询
 *
 * 所有观察窗口数据当前存储在内存 Map 中（后续可迁移至持久化存储）。
 */
@Injectable()
export class RollbackController {
  private readonly logger = new Logger(RollbackController.name);

  /** 观察窗口存储（内存 Map） */
  private readonly observationWindows = new Map<string, ObservationWindow>();

  /** 回滚事件存储（内存 Map） */
  private readonly rollbackEvents = new Map<string, RollbackEvent>();

  /** 事件报告存储（内存 Map） */
  private readonly incidentReports = new Map<string, IncidentReport>();

  constructor(
    @Optional() private readonly observability: ObservabilityService | null,
    @Optional() private readonly notifications: NotificationService | null,
    @Optional() private readonly workflowEngine: WorkflowEngineService | null,
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore,
    private readonly anomalyDetector: AnomalyDetector,
  ) {}

  // ============================================================================
  // 观察窗口管理
  // ============================================================================

  /**
   * 启动部署后观察窗口。
   * 立即捕获当前指标基线，并在内存中注册观察窗口。
   *
   * @param workflowId 关联的工作流 ID
   * @param prId 关联的 PR ID
   * @param orgId 组织 ID
   */
  async startObservationWindow(
    workflowId: string,
    prId: string,
    orgId: string,
  ): Promise<void> {
    this.logger.log(`启动观察窗口: workflow=${workflowId}, pr=${prId}, org=${orgId}`);

    const baseline = await this.anomalyDetector.captureBaseline();
    const windowMinutes = this.anomalyDetector.getObservationWindowMinutes();

    const window: ObservationWindow = {
      workflowId,
      prId,
      orgId,
      baseline,
      startedAt: new Date(),
      observationDurationMs: windowMinutes * 60 * 1000,
      rollbackTriggered: false,
    };

    this.observationWindows.set(workflowId, window);

    this.logger.log(
      `观察窗口已注册: workflow=${workflowId}, 持续 ${windowMinutes} 分钟, 基线 errRate=${baseline.errorRate.toFixed(2)}%`,
    );
  }

  // ============================================================================
  // 定时异常检查（每 60 秒执行一次，由 NestJS @Interval 驱动）
  // ============================================================================

  /**
   * 定时任务：检查所有活跃观察窗口是否出现异常。
   * 若检测到异常，自动触发回滚流程。
   */
  @Interval(60_000)
  async checkForAnomalies(): Promise<RollbackDecision[]> {
    const decisions: RollbackDecision[] = [];
    const now = new Date();

    for (const [workflowId, window] of this.observationWindows.entries()) {
      // 跳过已触发回滚的窗口
      if (window.rollbackTriggered) continue;

      // 检查观察窗口是否已过时（超过窗口时长）
      const elapsed = now.getTime() - window.startedAt.getTime();
      const isExpired = elapsed > window.observationDurationMs;

      if (isExpired) {
        // 窗口过期，清理（部署无异常，观察期平安结束）
        this.observationWindows.delete(workflowId);
        this.logger.log(`观察窗口到期（无异常）: workflow=${workflowId}, 持续 ${Math.round(elapsed / 1000)}s`);
        continue;
      }

      // 执行异常检测
      try {
        const result = await this.anomalyDetector.detectAnomalies(window.baseline);

        if (result.shouldRollback) {
          const decision: RollbackDecision = {
            workflowId: window.workflowId,
            prId: window.prId,
            orgId: window.orgId,
            reason: result.anomalies.map((a) => a.message).join("; "),
            anomalies: result.anomalies,
            detectedAt: now,
            severity: result.severity,
          };

          this.logger.warn(
            `检测到异常，准备自动回滚: workflow=${workflowId}, 异常数=${result.anomalies.length}, 严重级别=${result.severity}`,
          );

          // 标记窗口已触发回滚
          window.rollbackTriggered = true;

          // 自动执行回滚
          await this.executeRollback(decision);

          decisions.push(decision);
        }
      } catch (err) {
        this.logger.error(
          `异常检查失败: workflow=${workflowId}, error=${(err as Error).message}`,
        );
        this.observability?.captureException(err as Error, { workflowId, context: "checkForAnomalies" });
      }
    }

    return decisions;
  }

  // ============================================================================
  // 回滚执行
  // ============================================================================

  /**
   * 执行自动回滚。
   * 流程：取消工作流 → 发送通知 → 生成事件报告 → 记录回滚事件。
   *
   * @param decision 回滚决策
   * @returns 回滚执行结果
   */
  async executeRollback(decision: RollbackDecision): Promise<RollbackResult> {
    const incidentReportId = stableId("incident", randomUUID());
    let success = false;
    const rolledBackAt = new Date();

    this.logger.warn(
      `执行自动回滚: workflow=${decision.workflowId}, pr=${decision.prId}, 原因="${decision.reason}"`,
    );

    // 1. 取消关联的工作流
    if (this.workflowEngine) {
      try {
        await this.workflowEngine.cancelWorkflow(
          decision.workflowId,
          `自动回滚: ${decision.reason}`,
        );
        this.logger.log(`工作流已取消: ${decision.workflowId}`);
        success = true;
      } catch (err) {
        this.logger.error(`取消工作流失败: ${decision.workflowId}, error=${(err as Error).message}`);
        this.observability?.captureException(err as Error, {
          workflowId: decision.workflowId,
          context: "executeRollback.cancelWorkflow",
        });
      }
    } else {
      this.logger.warn("WorkflowEngineService 不可用，跳过工作流取消");
      success = true; // 即使没有 workflow engine，也记录为「已回滚」
    }

    // 2. 发送通知
    await this.notifyRollback(decision);

    // 3. 创建回滚结果
    const result: RollbackResult = {
      success,
      incidentReportId,
      rolledBackAt,
    };

    // 4. 生成并存储事件报告
    const incidentReport = await this.generateIncidentReport(decision, result);
    this.incidentReports.set(incidentReport.id, incidentReport);

    // 5. 记录回滚事件
    const rollbackEvent: RollbackEvent = {
      id: stableId("rbevent", randomUUID()),
      workflowId: decision.workflowId,
      prId: decision.prId,
      reason: decision.reason,
      severity: decision.severity,
      result: success ? "success" : "failed",
      createdAt: rolledBackAt,
    };
    this.rollbackEvents.set(rollbackEvent.id, rollbackEvent);

    this.logger.log(
      `回滚完成: workflow=${decision.workflowId}, success=${success}, incidentReportId=${incidentReportId}`,
    );

    return result;
  }

  // ============================================================================
  // 事件报告
  // ============================================================================

  /**
   * 生成事件报告（Incident Report）。
   * 包含异常详情、回滚结果和完整时间线。
   *
   * @param decision 回滚决策
   * @param result 回滚执行结果
   * @returns 完整的事件报告
   */
  async generateIncidentReport(
    decision: RollbackDecision,
    result: RollbackResult,
  ): Promise<IncidentReport> {
    const now = new Date();

    const timeline: IncidentTimelineEntry[] = [
      {
        timestamp: decision.detectedAt,
        event: "anomaly_detected",
        details: `检测到 ${decision.anomalies.length} 个异常，严重级别: ${decision.severity}`,
      },
      ...decision.anomalies.map((a) => ({
        timestamp: decision.detectedAt,
        event: `anomaly_${a.type}`,
        details: a.message,
      })),
      {
        timestamp: result.rolledBackAt,
        event: "rollback_executed",
        details: result.success ? "回滚成功执行" : "回滚执行失败",
      },
    ];

    const report: IncidentReport = {
      id: result.incidentReportId,
      workflowId: decision.workflowId,
      prId: decision.prId,
      orgId: decision.orgId,
      anomalies: decision.anomalies,
      rollbackResult: result,
      timeline,
      generatedAt: now,
    };

    this.logger.log(`事件报告已生成: ${report.id}`);

    return report;
  }

  // ============================================================================
  // 查询方法
  // ============================================================================

  /**
   * 获取指定组织的最近回滚事件列表。
   *
   * @param orgId 组织 ID
   * @param limit 返回条数限制（默认 20）
   * @returns 回滚事件列表（按时间降序）
   */
  async getRecentRollbacks(orgId: string, limit: number = 20): Promise<RollbackEvent[]> {
    const events = Array.from(this.rollbackEvents.values())
      .filter((e) => {
        // 查找该工作流对应的观察窗口中的组织 ID
        const window = this.observationWindows.get(e.workflowId);
        return window?.orgId === orgId;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, Math.min(limit, 100));

    return events;
  }

  /**
   * 根据 ID 获取单个回滚事件详情（含事件报告）。
   *
   * @param eventId 回滚事件 ID
   * @returns 回滚事件和事件报告，未找到时返回 null
   */
  async getRollbackDetail(eventId: string): Promise<{
    event: RollbackEvent;
    report: IncidentReport | null;
  } | null> {
    const event = this.rollbackEvents.get(eventId);
    if (!event) return null;

    // 查找关联的事件报告
    let report: IncidentReport | null = null;
    for (const r of this.incidentReports.values()) {
      if (r.workflowId === event.workflowId) {
        report = r;
        break;
      }
    }

    return { event, report };
  }

  /**
   * 获取当前活跃的观察窗口数量（供监控使用）。
   */
  getActiveWindowCount(): number {
    return this.observationWindows.size;
  }

  // ============================================================================
  // 内部方法
  // ============================================================================

  /**
   * 发送回滚通知。
   * 当 NotificationService 不可用时，仅记录日志（优雅降级）。
   */
  private async notifyRollback(decision: RollbackDecision): Promise<void> {
    if (!this.notifications) {
      this.logger.warn("NotificationService 不可用，跳过回滚通知");
      return;
    }

    try {
      await this.notifications.send({
        organizationId: decision.orgId,
        type: "rule_violation", // 复用现有通知类型中最接近的
        title: `🚨 自动回滚已触发 — ${decision.severity.toUpperCase()}`,
        message: [
          `**工作流**: ${decision.workflowId}`,
          `**PR**: ${decision.prId}`,
          `**原因**: ${decision.reason}`,
          `**严重级别**: ${decision.severity}`,
          `**检测时间**: ${decision.detectedAt.toISOString()}`,
        ].join("\n"),
        severity: decision.severity === "critical" ? "critical" : "warning",
      });
      this.logger.log(`回滚通知已发送: workflow=${decision.workflowId}`);
    } catch (err) {
      this.logger.error(`发送回滚通知失败: ${(err as Error).message}`);
    }
  }
}
