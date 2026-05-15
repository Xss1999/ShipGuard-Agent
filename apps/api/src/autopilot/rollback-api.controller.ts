// ============================================================================
// F31 - Autopilot Auto-Rollback — REST API 控制器
// 提供回滚事件查询、详情查看和手动触发回滚的 RESTful 端点。
//
// 注意：此文件为独立控制器（因 Autopilot 主控制器 F30 并行开发中）。
// 当主控制器就绪后，可将这些端点合并过去。
// ============================================================================

import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  Req,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RollbackController } from "./rollback-controller";

/** 手动触发回滚请求体 */
interface ManualRollbackBody {
  /** 工作流 ID */
  workflowId: string;
  /** 回滚原因 */
  reason?: string;
}

/**
 * Autopilot 回滚 API 控制器。
 *
 * 端点：
 * - GET  /api/v1/orgs/:orgId/autopilot/rollbacks     — 回滚事件列表
 * - GET  /api/v1/orgs/:orgId/autopilot/rollbacks/:id — 回滚详情（含 Incident Report）
 * - POST /api/v1/orgs/:orgId/autopilot/rollbacks     — 手动触发回滚
 */
@Controller()
export class RollbackApiController {
  constructor(
    private readonly rollbackController: RollbackController,
  ) {}

  /**
   * 获取回滚事件列表
   * GET /api/v1/orgs/:orgId/autopilot/rollbacks
   *
   * @param orgId 组织 ID
   * @param limit 返回条数限制（默认 20，最大 100）
   */
  @Get("/api/v1/orgs/:orgId/autopilot/rollbacks")
  async listRollbacks(
    @Param("orgId") orgId: string,
    @Query("limit") limitRaw?: string,
    @Req() req?: Request,
  ) {
    const limit = this.parseLimit(limitRaw);
    const events = await this.rollbackController.getRecentRollbacks(orgId, limit);

    const items = events.map((e) => ({
      id: e.id,
      workflow_id: e.workflowId,
      pr_id: e.prId,
      reason: e.reason,
      severity: e.severity,
      result: e.result,
      created_at: e.createdAt.toISOString(),
    }));

    return apiOk({ items }, req!);
  }

  /**
   * 获取回滚详情（含事件报告）
   * GET /api/v1/orgs/:orgId/autopilot/rollbacks/:id
   *
   * @param orgId 组织 ID
   * @param id 回滚事件 ID
   */
  @Get("/api/v1/orgs/:orgId/autopilot/rollbacks/:id")
  async getRollbackDetail(
    @Param("orgId") orgId: string,
    @Param("id") id: string,
    @Req() req?: Request,
  ) {
    const detail = await this.rollbackController.getRollbackDetail(id);
    if (!detail) {
      throw new NotFoundException(`回滚事件不存在: ${id}`);
    }

    const { event, report } = detail;

    const response: Record<string, unknown> = {
      id: event.id,
      workflow_id: event.workflowId,
      pr_id: event.prId,
      reason: event.reason,
      severity: event.severity,
      result: event.result,
      created_at: event.createdAt.toISOString(),
    };

    if (report) {
      response.incident_report = {
        id: report.id,
        workflow_id: report.workflowId,
        pr_id: report.prId,
        org_id: report.orgId,
        anomalies: report.anomalies.map((a) => ({
          type: a.type,
          current_value: a.currentValue,
          baseline_value: a.baselineValue,
          threshold: a.threshold,
          message: a.message,
        })),
        rollback_result: {
          success: report.rollbackResult.success,
          revert_pr_url: report.rollbackResult.revertPrUrl ?? null,
          revert_commit_sha: report.rollbackResult.revertCommitSha ?? null,
          incident_report_id: report.rollbackResult.incidentReportId,
          rolled_back_at: report.rollbackResult.rolledBackAt.toISOString(),
        },
        timeline: report.timeline.map((t) => ({
          timestamp: t.timestamp.toISOString(),
          event: t.event,
          details: t.details,
        })),
        generated_at: report.generatedAt.toISOString(),
      };
    }

    return apiOk(response, req!);
  }

  /**
   * 手动触发回滚
   * POST /api/v1/orgs/:orgId/autopilot/rollbacks
   *
   * @param orgId 组织 ID
   * @param body.workflowId 要回滚的工作流 ID
   * @param body.reason 回滚原因（可选）
   */
  @Post("/api/v1/orgs/:orgId/autopilot/rollbacks")
  async manualRollback(
    @Param("orgId") orgId: string,
    @Body() body: ManualRollbackBody,
    @Req() req?: Request,
  ) {
    if (!body.workflowId?.trim()) {
      throw new BadRequestException("缺少必填字段: workflowId");
    }

    const decision = {
      workflowId: body.workflowId.trim(),
      prId: "",
      orgId,
      reason: body.reason?.trim() || "手动触发回滚",
      anomalies: [],
      detectedAt: new Date(),
      severity: "high" as const,
    };

    const result = await this.rollbackController.executeRollback(decision);

    // 生成关联的事件报告
    await this.rollbackController.generateIncidentReport(decision, result);

    return apiOk(
      {
        workflow_id: decision.workflowId,
        org_id: orgId,
        success: result.success,
        incident_report_id: result.incidentReportId,
        rolled_back_at: result.rolledBackAt.toISOString(),
      },
      req!,
    );
  }

  /**
   * 解析分页限制参数。
   */
  private parseLimit(raw?: string): number {
    if (!raw) return 20;
    const num = parseInt(raw, 10);
    if (!Number.isFinite(num) || num < 1) return 20;
    return Math.min(num, 100);
  }
}
