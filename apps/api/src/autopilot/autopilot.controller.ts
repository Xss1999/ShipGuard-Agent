// ============================================================================
// F30 - Autopilot Auto-Progression Engine — REST API 控制器
// 提供 Gate 审批管理、Autopilot 配置读写等接口
// ============================================================================

import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Body,
  Req,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import { AutoProgressionEngine } from "./auto-progression-engine";
import type {
  GateApproval,
  GateApprovalDto,
  AutopilotConfig,
  AutopilotConfigDto,
  AutopilotConfigUpdate,
} from "./autopilot-models";
import { getDefaultGateStrategyConfig } from "./autopilot-models";

// ============================================================================
// DTO 内联定义
// ============================================================================

/** Gate 审批请求体 */
interface ApproveGateBody {
  reason?: string;
}

/** Gate 拒绝请求体 */
interface RejectGateBody {
  reason: string;
}

/** Autopilot 配置更新请求体 */
interface UpdateAutopilotConfigBody {
  gate_strategy?: {
    release_gate_enabled?: boolean;
    release_gate_steps?: string[];
    high_risk_gate_enabled?: boolean;
    high_risk_keywords?: string[];
    gate_timeout_hours?: number;
    gate_expiry_hours?: number;
  };
}

@Controller()
export class AutopilotController {
  constructor(
    private readonly engine: AutoProgressionEngine
  ) {}

  // ========================================================================
  // Gate 审批管理
  // ========================================================================

  /**
   * 获取组织的待审批 Gate 列表
   * GET /api/v1/orgs/:orgId/autopilot/gates
   */
  @Get("/api/v1/orgs/:orgId/autopilot/gates")
  @RequirePermission("autopilot:read")
  async getPendingGates(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const gates = await this.engine.getPendingGates(orgId);
    const dtos = gates.map(toGateDto);
    return apiOk({ items: dtos, total: dtos.length }, request);
  }

  /**
   * 批准 Gate 审批
   * POST /api/v1/orgs/:orgId/autopilot/gates/approve
   */
  @Post("/api/v1/orgs/:orgId/autopilot/gates/approve")
  @RequirePermission("autopilot:manage")
  async approveGate(
    @Param("orgId") _orgId: string,
    @Body() body: { workflow_id: string; step_name: string } & ApproveGateBody,
    @Req() request: Request
  ): Promise<unknown> {
    if (!body.workflow_id || !body.step_name) {
      throw new BadRequestException("workflow_id 和 step_name 为必填字段");
    }

    // 从请求中提取审批人 ID（由认证守卫设置）
    const approvedBy = (request as any).user?.id ?? "system";

    await this.engine.approveGate(
      body.workflow_id,
      body.step_name,
      approvedBy,
      body.reason
    );

    return apiOk(
      {
        approved: true,
        workflow_id: body.workflow_id,
        step_name: body.step_name,
      },
      request
    );
  }

  /**
   * 拒绝 Gate 审批
   * POST /api/v1/orgs/:orgId/autopilot/gates/reject
   */
  @Post("/api/v1/orgs/:orgId/autopilot/gates/reject")
  @RequirePermission("autopilot:manage")
  async rejectGate(
    @Param("orgId") _orgId: string,
    @Body() body: { workflow_id: string; step_name: string } & RejectGateBody,
    @Req() request: Request
  ): Promise<unknown> {
    if (!body.workflow_id || !body.step_name) {
      throw new BadRequestException("workflow_id 和 step_name 为必填字段");
    }

    if (!body.reason || body.reason.trim().length === 0) {
      throw new BadRequestException("拒绝原因 reason 为必填字段");
    }

    const rejectedBy = (request as any).user?.id ?? "system";

    await this.engine.rejectGate(
      body.workflow_id,
      body.step_name,
      rejectedBy,
      body.reason
    );

    return apiOk(
      {
        rejected: true,
        workflow_id: body.workflow_id,
        step_name: body.step_name,
      },
      request
    );
  }

  // ========================================================================
  // Autopilot 配置管理
  // ========================================================================

  /**
   * 获取组织的 Autopilot 配置
   * GET /api/v1/orgs/:orgId/autopilot/config
   */
  @Get("/api/v1/orgs/:orgId/autopilot/config")
  @RequirePermission("autopilot:read")
  async getConfig(
    @Param("orgId") orgId: string,
    @Req() request: Request
  ): Promise<unknown> {
    const config = this.engine.getConfig(orgId);
    return apiOk(toConfigDto(config), request);
  }

  /**
   * 更新组织的 Autopilot 配置
   * PUT /api/v1/orgs/:orgId/autopilot/config
   */
  @Put("/api/v1/orgs/:orgId/autopilot/config")
  @RequirePermission("autopilot:manage")
  async updateConfig(
    @Param("orgId") orgId: string,
    @Body() body: UpdateAutopilotConfigBody,
    @Req() request: Request
  ): Promise<unknown> {
    // 至少提供一个更新字段
    if (!body.gate_strategy || Object.keys(body.gate_strategy).length === 0) {
      throw new BadRequestException("至少提供一个 gate_strategy 配置项");
    }

    const gs = body.gate_strategy;

    // 校验数值范围
    if (gs.gate_timeout_hours !== undefined) {
      if (typeof gs.gate_timeout_hours !== "number" || gs.gate_timeout_hours < 1 || gs.gate_timeout_hours > 720) {
        throw new BadRequestException("gate_timeout_hours 必须在 1 ~ 720 之间");
      }
    }

    if (gs.gate_expiry_hours !== undefined) {
      if (typeof gs.gate_expiry_hours !== "number" || gs.gate_expiry_hours < 1 || gs.gate_expiry_hours > 2160) {
        throw new BadRequestException("gate_expiry_hours 必须在 1 ~ 2160 之间");
      }
    }

    // 校验数组字段
    if (gs.release_gate_steps !== undefined) {
      if (!Array.isArray(gs.release_gate_steps) || gs.release_gate_steps.length === 0) {
        throw new BadRequestException("release_gate_steps 必须是非空字符串数组");
      }
    }

    if (gs.high_risk_keywords !== undefined) {
      if (!Array.isArray(gs.high_risk_keywords)) {
        throw new BadRequestException("high_risk_keywords 必须是字符串数组");
      }
    }

    // 构建更新输入
    const updates: AutopilotConfigUpdate = {};
    if (gs) {
      updates.gateStrategy = {};
      if (gs.release_gate_enabled !== undefined) updates.gateStrategy.releaseGateEnabled = gs.release_gate_enabled;
      if (gs.release_gate_steps !== undefined) updates.gateStrategy.releaseGateSteps = gs.release_gate_steps;
      if (gs.high_risk_gate_enabled !== undefined) updates.gateStrategy.highRiskGateEnabled = gs.high_risk_gate_enabled;
      if (gs.high_risk_keywords !== undefined) updates.gateStrategy.highRiskKeywords = gs.high_risk_keywords;
      if (gs.gate_timeout_hours !== undefined) updates.gateStrategy.gateTimeoutHours = gs.gate_timeout_hours;
      if (gs.gate_expiry_hours !== undefined) updates.gateStrategy.gateExpiryHours = gs.gate_expiry_hours;
    }

    const config = this.engine.updateConfig(orgId, updates);
    return apiOk(toConfigDto(config), request);
  }
}

// ============================================================================
// DTO 转换函数
// ============================================================================

/**
 * 将内部 GateApproval 转换为 API 响应 DTO（snake_case 风格）
 */
function toGateDto(gate: GateApproval): GateApprovalDto {
  return {
    gate_type: gate.gateType,
    workflow_id: gate.workflowId,
    step_name: gate.stepName,
    status: gate.status,
    requested_at: gate.requestedAt.toISOString(),
    responded_at: gate.respondedAt?.toISOString() ?? null,
    responded_by: gate.respondedBy ?? null,
    reason: gate.reason ?? null,
  };
}

/**
 * 将内部 AutopilotConfig 转换为 API 响应 DTO
 */
function toConfigDto(config: AutopilotConfig): AutopilotConfigDto {
  return {
    org_id: config.orgId,
    gate_strategy: {
      release_gate_enabled: config.gateStrategy.releaseGateEnabled,
      release_gate_steps: config.gateStrategy.releaseGateSteps,
      high_risk_gate_enabled: config.gateStrategy.highRiskGateEnabled,
      high_risk_keywords: config.gateStrategy.highRiskKeywords,
      gate_timeout_hours: config.gateStrategy.gateTimeoutHours,
      gate_expiry_hours: config.gateStrategy.gateExpiryHours,
    },
    version: config.version,
    created_at: config.createdAt.toISOString(),
    updated_at: config.updatedAt.toISOString(),
  };
}
